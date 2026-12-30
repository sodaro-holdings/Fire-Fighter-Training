/*
 * Fireground 3D, stage 0: build a house from the engine's building grid.
 *
 * The engine is the source of truth. This file only READS the game state and never changes it,
 * so the seeds, the benchmark and the 1,000 recorded baseline games stay exactly the same.
 *
 * Drawing sizes are game art, not survey data: one grid square is 1.6 m, one storey 2.7 m.
 * Smoke colour, speed and amount come from the engine's numbers (smoke or fire in a room,
 * rollover, burn time), so the picture always matches what the game is doing. Colour is a hint,
 * not a diagnosis.
 */
import * as THREE from './vendor/three-r188/three.module.js';

export const CELL = 1.6;
export const STOREY = 2.7;
const T = 0.14, DOOR_W = 0.92, DOOR_H = 2.05, WIN_W = 1.0, SILL = 0.85, HEAD = 2.1;

// World direction an outside wall faces -> side letter. A is the street side (top of the map),
// B is the right edge of the map (on your left as you face the front), C the rear, D the left edge.
const SIDE_OF = { '0,-1': 'A', '1,0': 'B', '0,1': 'C', '-1,0': 'D' };

const LOOK = {
  ranch:    { siding: 0xcdbfa6, trim: 0xf1ece2, roof: 0x4b4641, pitch: 0.30, door: 0x7a3b22, found: 0x8f8a80 },
  mobile:   { siding: 0xdfe3e6, trim: 0xffffff, roof: 0x8d9296, pitch: 0.10, door: 0x5b6b7a, found: 0x9a9384 },
  twostory: { siding: 0xb7c0c7, trim: 0xf4f4f4, roof: 0x3d3a38, pitch: 0.36, door: 0x1f3d5a, found: 0x8f8a80 },
};
const CLEAR_GLASS = new THREE.Color(0x87a3b6), SMOKED = new THREE.Color(0x262321), SOOT = new THREE.Color(0x0d0b0a);
const CHAR = new THREE.Color(0x1b1410), ROOF_BURNT = new THREE.Color(0x15110f);

export function floorIndex(L, x) {
  const f = L.floors.findIndex(fl => x >= fl.x && x < fl.x + fl.w);
  return f < 0 ? 0 : f;
}
export function localX(L, x) { return x - L.floors[floorIndex(L, x)].x; }
export function baseOf(layout) { return layout === 'mobile' ? 0.75 : 0.3; }

// Middle of a grid square in world units. Upper floors sit side by side in the map, so they are
// shifted back over the first floor. Outside squares are at ground level.
export function cellPos(L, layout, x, y, inside) {
  const f = floorIndex(L, x);
  return new THREE.Vector3((localX(L, x) + 0.5) * CELL, inside ? baseOf(layout) + f * STOREY : 0, (y + 0.5) * CELL);
}

function footprints(L) {
  const fp = L.floors.map(() => ({ x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, n: 0 }));
  for (const [x, y] of L.interior) {
    const b = fp[floorIndex(L, x)], lx = localX(L, x);
    b.x0 = Math.min(b.x0, lx); b.x1 = Math.max(b.x1, lx + 1);
    b.z0 = Math.min(b.z0, y); b.z1 = Math.max(b.z1, y + 1); b.n++;
  }
  return fp.map(b => ({ x0: b.x0 * CELL, x1: b.x1 * CELL, z0: b.z0 * CELL, z1: b.z1 * CELL }));
}

// Read-only summary of each room: how much of it has smoke or fire, rollover, how long it has burned.
export function roomInfo(E, s) {
  const L = E.layoutOf(s), info = {};
  for (const code of Object.keys(L.rooms)) info[code] = { cells: 0, smoke: 0, fire: 0, burn: 0, wet: 0, roll: false, flashed: false };
  for (const [x, y] of L.interior) {
    const r = info[E.room(s, x, y)];
    if (!r) continue;
    r.cells++;
    const h = s.hazard[y][x];
    if (h === 1) r.smoke++;
    if (h === 2) r.fire++;
    r.burn = Math.max(r.burn, s.burn[y][x]);
    if (s.wet[y][x]) r.wet++;
  }
  for (const code of Object.keys(info)) {
    const st = s.rooms[code] || {};
    info[code].roll = !!st.rollover; info[code].flashed = !!st.flashed;
  }
  return info;
}

// Merge the fixed boxes under one top-level group into one mesh per material and floor (fewer draw calls).
function mergeStatic(top) {
  top.updateMatrixWorld(true);
  const buckets = new Map(), done = [];
  top.traverse(o => {
    if (!o.isMesh || !o.userData.static) return;
    let f = o.userData.floor, p = o.parent;
    while (f === undefined && p && p !== top) { f = p.userData.floor; p = p.parent; }
    f = f || 0;
    const key = o.material.uuid + '|' + f;
    let b = buckets.get(key);
    if (!b) { b = { mat: o.material, f, list: [] }; buckets.set(key, b); }
    b.list.push(o); done.push(o);
  });
  const inv = new THREE.Matrix4().copy(top.matrixWorld).invert();
  const mtx = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const b of buckets.values()) {
    let nv = 0, ni = 0;
    for (const m of b.list) { nv += m.geometry.attributes.position.count; ni += m.geometry.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let vo = 0, io = 0;
    for (const m of b.list) {
      mtx.multiplyMatrices(inv, m.matrixWorld); nm.getNormalMatrix(mtx);
      const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, I = m.geometry.index;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mtx); pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      }
      for (let i = 0; i < I.count; i++) idx[io + i] = I.getX(i) + vo;
      vo += P.count; io += I.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, b.mat);
    mesh.userData.floor = b.f; mesh.userData.merged = true;
    top.add(mesh);
  }
  done.forEach(m => m.parent.remove(m));
}

export function buildHouse(E, s) {
  const L = E.layoutOf(s), id = s.layout, look = LOOK[id] || LOOK.ranch, BASE = baseOf(id);
  const R = L.allRules || {};
  const root = new THREE.Group(), shell = new THREE.Group(), inside = new THREE.Group();
  const liner = new THREE.Group(), roofPivot = new THREE.Group();
  root.name = 'house'; root.add(shell, inside, liner, roofPivot);

  const M = {
    siding: new THREE.MeshStandardMaterial({ color: look.siding, roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.7 }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.95 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x8a7458, roughness: 0.9 }),
    found: new THREE.MeshStandardMaterial({ color: look.found, roughness: 1 }),
    roof: new THREE.MeshStandardMaterial({ color: look.roof, roughness: 0.95, side: THREE.DoubleSide }),
    stair: new THREE.MeshStandardMaterial({ color: 0x9b7b57, roughness: 0.85 }),
    dark: new THREE.MeshBasicMaterial({ color: 0x0b0a09, side: THREE.BackSide }),
  };
  const roofBase = M.roof.color.clone();
  const geos = new Map();
  const boxGeo = (w, h, d) => {
    const k = w.toFixed(3) + '|' + h.toFixed(3) + '|' + d.toFixed(3);
    let g = geos.get(k);
    if (!g) { g = new THREE.BoxGeometry(w, h, d); geos.set(k, g); }
    return g;
  };
  const add = (parent, w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(boxGeo(w, h, d), mat);
    m.position.set(x, y, z); m.userData.static = true; parent.add(m); return m;
  };
  const tag = (obj, f) => { obj.userData.floor = f; return obj; };

  const fps = footprints(L), nF = L.floors.length, H = STOREY;

  // Foundation (skirting on the mobile home), floor slabs and the dark lining that makes the
  // inside read as dark through open doors and broken windows.
  fps.forEach((b, f) => {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    if (f === 0) add(shell, w + T, BASE, d + T, M.found, cx, BASE / 2, cz);
    if (f === 0) tag(add(inside, w, 0.12, d, M.floor, cx, BASE - 0.06, cz), 0);
    else {
      // Upper floors: one slab per area, with an opening over the stairs (a landing kept at the top step).
      const stairTop = {};
      for (const q of L.stairs) for (const [sx, sy] of [[q[0], q[1]], [q[2], q[3]]]) if (floorIndex(L, sx) === f) stairTop[localX(L, sx) + ',' + sy] = true;
      for (const [x, y] of L.interior) {
        if (floorIndex(L, x) !== f) continue;
        const lx = localX(L, x), yy = BASE + f * H - 0.06;
        if (stairTop[lx + ',' + y] || L.stairs.some(q => localX(L, q[0]) === lx && q[1] === y && floorIndex(L, q[0]) === 0)) {
          tag(add(inside, CELL * 0.45, 0.12, CELL, M.floor, (lx + 0.775) * CELL, yy, (y + 0.5) * CELL), f);
        } else tag(add(inside, CELL, 0.12, CELL, M.floor, (lx + 0.5) * CELL, yy, (y + 0.5) * CELL), f);
      }
    }
    tag(add(liner, w - T * 2, H - 0.04, d - T * 2, M.dark, cx, BASE + f * H + H / 2, cz), f);
  });

  const openings = [], eaves = [];
  for (const k of Object.keys(s.edges)) {
    const e = s.edges[k];
    if (e.yard || e.stairs || e.kind === 'open') continue;
    const [a, b] = E.parseKey(k);
    const ia = E.interior(s, a[0], a[1]), ib = E.interior(s, b[0], b[1]);
    if (!ia && !ib) continue;
    const c = ia ? a : b, o = ia ? b : a;
    const f = floorIndex(L, c[0]);
    const g = new THREE.Group();
    let nx = 0, nz = 0;
    if (a[1] === b[1]) {
      nx = Math.sign(localX(L, o[0]) - localX(L, c[0])) || 1;
      g.position.set(Math.max(localX(L, a[0]), localX(L, b[0])) * CELL, BASE + f * H, (a[1] + 0.5) * CELL);
      g.rotation.y = nx > 0 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      nz = Math.sign(o[1] - c[1]) || 1;
      g.position.set((localX(L, a[0]) + 0.5) * CELL, BASE + f * H, Math.max(a[1], b[1]) * CELL);
      g.rotation.y = nz > 0 ? 0 : Math.PI;
    }
    const ext = !!e.exterior, mat = ext ? M.siding : M.plaster;
    // A wall piece; outside walls get a thin plaster lining on the room side.
    const wp = (w, hh, x, y) => { add(g, w, hh, T, mat, x, y, 0); if (ext) add(g, w, hh, 0.02, M.plaster, x, y, -T / 2 - 0.012); };
    tag(g, f);
    (ext ? shell : inside).add(g);
    const side = ext ? (e.side || SIDE_OF[nx + ',' + nz]) : null;
    const jamb = (wGap) => {
      const sw = (CELL - wGap) / 2 + T / 2;
      wp(sw, H, -(wGap / 2 + sw / 2), H / 2);
      wp(sw, H, wGap / 2 + sw / 2, H / 2);
    };
    const rec = { key: k, kind: e.kind, ext, cell: c, room: E.room(s, c[0], c[1]), floor: f, side, name: e.name || '', group: g };

    if (e.kind === 'wall') {
      wp(CELL + T, H, 0, H / 2);
    } else if (e.kind === 'door') {
      jamb(DOOR_W);
      wp(DOOR_W, H - DOOR_H, 0, DOOR_H + (H - DOOR_H) / 2);
      const pivot = new THREE.Group();
      pivot.position.set(-DOOR_W / 2, 0, 0);
      const baseColor = new THREE.Color(ext ? look.door : 0xcbb79a);
      const panelMat = new THREE.MeshStandardMaterial({ color: baseColor.clone(), roughness: 0.6 });
      const panel = new THREE.Mesh(boxGeo(DOOR_W - 0.02, DOOR_H - 0.02, 0.05), panelMat);
      panel.position.set(DOOR_W / 2, DOOR_H / 2, 0);
      pivot.add(panel); g.add(pivot);
      Object.assign(rec, { pivot, panelMat, baseColor, w: DOOR_W, y0: 0, y1: DOOR_H });
    } else if (e.kind === 'window') {
      jamb(WIN_W);
      wp(WIN_W, SILL, 0, SILL / 2);
      wp(WIN_W, H - HEAD, 0, HEAD + (H - HEAD) / 2);
      add(g, WIN_W + 0.14, 0.05, T + 0.08, M.trim, 0, SILL, 0);
      const glassMat = new THREE.MeshStandardMaterial({ color: CLEAR_GLASS.clone(), roughness: 0.12, metalness: 0.35, emissive: 0x000000, side: THREE.DoubleSide });
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, HEAD - SILL), glassMat);
      glass.position.set(0, (SILL + HEAD) / 2, 0);
      g.add(glass);
      Object.assign(rec, { glass, glassMat, w: WIN_W, y0: SILL, y1: HEAD });
    }
    if (ext && (e.kind === 'door' || e.kind === 'window')) {
      // Fire seen through the opening: a glow just inside it, from the engine's fire value.
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(rec.w * 0.95, (rec.y1 - rec.y0) * 0.95), glowMat);
      glow.position.set(0, (rec.y0 + rec.y1) / 2, -0.18);
      g.add(glow);
      rec.glowMat = glowMat; rec.phase = Math.random() * 6.28;
    }
    if (e.kind === 'door' || e.kind === 'window') openings.push(rec);
    if (ext && f === nF - 1) eaves.push({ group: g, cell: c, room: rec.room, side });
  }

  // Stairs: a flight inside the lower square of each stair link (drawn shorter than real life).
  for (const p of L.stairs) {
    const lowFirst = floorIndex(L, p[0]) <= floorIndex(L, p[2]);
    const lx = localX(L, lowFirst ? p[0] : p[2]), ly = lowFirst ? p[1] : p[3];
    const n = 9, step = CELL / n;
    for (let i = 0; i < n; i++) {
      const h = (i + 1) * H / n;
      tag(add(inside, step, h, CELL * 0.8, M.stair, lx * CELL + (i + 0.5) * step, BASE + h / 2, (ly + 0.5) * CELL), 0);
    }
  }

  // Gable roof over the top floor, ridge along the long side. The pivot sits at the eaves so the
  // roof can sag from the middle when the engine's structure damage is high.
  const top = fps[nF - 1], topY = BASE + nF * H, ov = 0.45;
  roofPivot.position.set(0, topY, 0);
  const x0 = top.x0 - ov, x1 = top.x1 + ov, z0 = top.z0 - ov, z1 = top.z1 + ov;
  const alongX = (x1 - x0) >= (z1 - z0);
  const span = alongX ? z1 - z0 : x1 - x0, rise = Math.max(0.35, look.pitch * span);
  const zm = (z0 + z1) / 2, xm = (x0 + x1) / 2;
  const roofTris = [], gableTris = [];
  const quad = (arr, p, q, r, t) => arr.push(...p, ...q, ...r, ...p, ...r, ...t);
  if (alongX) {
    quad(roofTris, [x0, 0, z0], [x1, 0, z0], [x1, rise, zm], [x0, rise, zm]);
    quad(roofTris, [x1, 0, z1], [x0, 0, z1], [x0, rise, zm], [x1, rise, zm]);
    gableTris.push(top.x0, 0, z0 + ov, top.x0, 0, z1 - ov, top.x0, rise * 0.94, zm);
    gableTris.push(top.x1, 0, z1 - ov, top.x1, 0, z0 + ov, top.x1, rise * 0.94, zm);
  } else {
    quad(roofTris, [x0, 0, z1], [x0, 0, z0], [xm, rise, z0], [xm, rise, z1]);
    quad(roofTris, [x1, 0, z0], [x1, 0, z1], [xm, rise, z1], [xm, rise, z0]);
    gableTris.push(x0 + ov, 0, top.z0, x1 - ov, 0, top.z0, xm, rise * 0.94, top.z0);
    gableTris.push(x1 - ov, 0, top.z1, x0 + ov, 0, top.z1, xm, rise * 0.94, top.z1);
  }
  const mkGeo = arr => { const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); gg.computeVertexNormals(); return gg; };
  roofPivot.add(new THREE.Mesh(mkGeo(roofTris), M.roof));
  const gableMat = M.siding.clone(); gableMat.side = THREE.DoubleSide;
  roofPivot.add(new THREE.Mesh(mkGeo(gableTris), gableMat));

  // Phones: every fixed box (walls, frames, floors, stairs) is merged into one mesh per material and floor.
  root.updateMatrixWorld(true);
  [shell, inside, liner].forEach(mergeStatic);

  // World positions for smoke: the top of each outside opening, and the eaves above each outside wall.
  root.updateMatrixWorld(true);
  const q = new THREE.Quaternion();
  for (const op of openings) {
    if (!op.ext) continue;
    op.group.getWorldQuaternion(q);
    op.normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    op.top = op.group.localToWorld(new THREE.Vector3(0, op.y1 - 0.15, 0.12));
    op.mid = op.group.localToWorld(new THREE.Vector3(0, (op.y0 + op.y1) / 2 + 0.1, 0.1));
  }
  for (const ev of eaves) {
    ev.group.getWorldQuaternion(q);
    ev.normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    ev.pos = ev.group.localToWorld(new THREE.Vector3(0, H - 0.05, 0.35));
  }

  const center = new THREE.Vector3((fps[0].x0 + fps[0].x1) / 2, (BASE + topY) / 2, (fps[0].z0 + fps[0].z1) / 2);
  const size = Math.max(fps[0].x1 - fps[0].x0, fps[0].z1 - fps[0].z0);
  let cutaway = false, showFloor = 'all';

  function applyView() {
    const vis = o => !cutaway || showFloor === 'all' || (o.userData.floor !== undefined && o.userData.floor <= +showFloor);
    liner.visible = !cutaway;
    inside.visible = cutaway;
    roofPivot.visible = !cutaway;
    for (const grp of [shell, inside, liner]) grp.children.forEach(ch => { ch.visible = vis(ch); });
  }
  applyView();

  // Set every door, window and the roof from the current game state. Returns the smoke and fire
  // emitters for this minute. Reads only.
  function update(st) {
    const info = roomInfo(E, st);
    const emit = [];
    for (const op of openings) {
      const e = st.edges[op.key];
      if (!e) continue;
      const r = info[op.room] || { cells: 1, smoke: 0, fire: 0, burn: 0 };
      const frac = (r.smoke + r.fire) / Math.max(1, r.cells), ffrac = r.fire / Math.max(1, r.cells);
      let open = false;
      if (op.kind === 'door') {
        op.pivot.visible = !e.burned;
        op.pivot.rotation.y = (e.open && !e.burned) ? 1.35 : 0;
        if (op.ext) {
          const heat = Math.min(1, (e.fireTurns || 0) / Math.max(1, R.doorBurnThrough || 5));
          op.panelMat.color.copy(op.baseColor).lerp(CHAR, heat * 0.85);
        }
        open = !!(e.open || e.burned);
      } else {
        op.glass.visible = !e.broken;
        const gm = op.glassMat;
        gm.color.copy(CLEAR_GLASS);
        if (r.fire > 0) { gm.color.lerp(SMOKED, 0.7); gm.emissive.setHex(0xff5a14); gm.emissiveIntensity = 0.25 + 0.55 * ffrac; }
        else { gm.emissive.setHex(0x000000); gm.emissiveIntensity = 0; if (r.smoke > 0) gm.color.lerp(SMOKED, 0.55 + 0.4 * frac); }
        if (r.burn > 0) gm.color.lerp(SOOT, Math.min(0.8, r.burn * 0.08));
        open = !!e.broken;
      }
      if (!op.ext) continue;
      op.glowMat.userData.base = (r.fire > 0 && open) ? 0.35 + 0.5 * ffrac : (r.fire > 0 && op.kind === 'window') ? 0.12 + 0.2 * ffrac : 0;
      op.glowMat.opacity = op.glowMat.userData.base;
      if (frac > 0) {
        const dark = (r.roll || r.flashed) ? 0.1 : r.fire > 0 ? 0.3 : 0.62;
        const speed = r.roll ? 2.6 : r.fire > 0 ? 1.6 : 0.6;
        emit.push({ kind: 'smoke', pos: open ? op.top : op.top, normal: op.normal, width: op.w * (open ? 0.9 : 0.6),
          rate: open ? 10 + 30 * frac : 3 * frac, grey: dark + (r.fire > 0 ? 0 : (1 - frac) * 0.08), speed: open ? speed : speed * 0.3,
          alpha: r.fire > 0 ? 0.55 : 0.4, size: open ? 1.1 : 0.6, room: op.room });
        if (open && r.fire > 0) emit.push({ kind: 'fire', pos: op.mid, normal: op.normal, width: op.w * 0.8, rate: 18 + 40 * ffrac, speed: 1.1 + (r.roll ? 0.8 : 0), alpha: 0.85, size: 0.9, room: op.room });
      }
      if (op.kind === 'door' && !open && (e.fireTurns || 0) > 0) {
        emit.push({ kind: 'steam', pos: op.mid, normal: op.normal, width: op.w * 0.8, rate: 2 + 2 * Math.min(1, e.fireTurns / 3), grey: 0.86, speed: 0.35, alpha: 0.22, size: 0.45, room: op.room });
      }
    }
    for (const ev of eaves) {
      const r = info[ev.room];
      if (!r || (r.smoke + r.fire) === 0) continue;
      const frac = (r.smoke + r.fire) / Math.max(1, r.cells);
      emit.push({ kind: 'smoke', pos: ev.pos, normal: ev.normal, width: CELL, rate: 1.2 + 4 * frac, grey: r.fire > 0 ? 0.36 : 0.66, speed: 0.4 + (r.fire > 0 ? 0.4 : 0), alpha: 0.28, size: 0.9, room: ev.room });
    }
    const dmg = Math.min(1, (st.damage || 0) / Math.max(1, R.collapseAt || 150));
    M.roof.color.copy(roofBase).lerp(ROOF_BURNT, Math.min(0.9, dmg * 1.1));
    roofPivot.scale.y = dmg >= 0.7 ? 1 - 0.45 * (dmg - 0.7) / 0.3 : 1;
    return emit;
  }

  // Slow, small changes only: the glow drifts about once every 3 seconds, far under the 3-flashes-a-second limit.
  function animate(t) {
    for (const op of openings) {
      if (!op.glowMat || !op.glowMat.userData.base) continue;
      op.glowMat.opacity = op.glowMat.userData.base * (0.86 + 0.14 * Math.sin(t * 2.0 + op.phase));
    }
  }

  // Plain-language cues per side, for the panel and screen readers. Built from the same numbers.
  function cues(st) {
    const info = roomInfo(E, st), out = { A: [], B: [], C: [], D: [], roof: [] };
    const lname = n => n.charAt(0).toLowerCase() + n.slice(1);
    for (const op of openings) {
      if (!op.ext || !out[op.side]) continue;
      const e = st.edges[op.key], r = info[op.room] || { cells: 1, smoke: 0, fire: 0, burn: 0 };
      const open = op.kind === 'door' ? !!(e.open || e.burned) : !!e.broken;
      const nm = lname(op.name), frac = (r.smoke + r.fire) / Math.max(1, r.cells);
      const amount = frac > 0.66 ? 'heavy' : frac > 0.33 ? 'moderate' : 'light';
      const tone = (r.roll || r.flashed) ? 'black, turbulent' : r.fire > 0 ? 'dark grey, pushing' : 'light grey, lazy';
      if (op.kind === 'door' && e.burned) out[op.side].push('The ' + nm + ' has burned through' + (r.fire > 0 ? '. Fire is showing.' : '.'));
      else if (open && r.fire > 0) out[op.side].push('Fire venting from the ' + nm + ' (' + (op.kind === 'door' ? 'open' : 'broken') + '), with ' + amount + ' ' + tone + ' smoke.');
      else if (open && frac > 0) out[op.side].push(amount.charAt(0).toUpperCase() + amount.slice(1) + ' ' + tone + ' smoke from the ' + nm + ' (' + (op.kind === 'door' ? 'open' : 'broken') + ').');
      else if (op.kind === 'window' && r.fire > 0) out[op.side].push('The ' + nm + ' is glowing orange behind dark glass.');
      else if (op.kind === 'window' && frac > 0) out[op.side].push('The ' + nm + ' is smoke-stained' + (r.burn > 0 ? ' and blackened.' : '.'));
      else if (op.kind === 'door' && (e.fireTurns || 0) > 0) out[op.side].push('The ' + nm + ' is closed and hot: paint blistering, heat wisps at the frame.');
      if (op.kind === 'door' && !open && e.locked && !e.burned && st.turn === 0) out[op.side].push('The ' + nm + ' is locked.');
    }
    const sidesEave = {};
    for (const ev of eaves) {
      const r = info[ev.room];
      if (r && (r.smoke + r.fire) > 0 && ev.side) sidesEave[ev.side] = true;
    }
    Object.keys(sidesEave).forEach(sd => out[sd].push('Smoke from the eaves.'));
    const dmg = Math.min(1, (st.damage || 0) / Math.max(1, R.collapseAt || 150));
    if (dmg >= 0.7) out.roof.push('The roof line is sagging. Collapse risk: think about going defensive.');
    else if (dmg >= 0.4) out.roof.push('Heavy heat and smoke damage to the roof.');
    return out;
  }

  function setView(opts) {
    if (opts.cutaway !== undefined) cutaway = !!opts.cutaway;
    if (opts.floor !== undefined) showFloor = opts.floor;
    applyView();
  }

  function dispose() {
    root.traverse(o => {
      if (o.geometry && !geos.has(o.geometry)) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    geos.forEach(g => g.dispose());
    Object.values(M).forEach(m => m.dispose());
  }

  return { root, update, animate, cues, setView, dispose, center, size, BASE, topY, floors: nF, layout: id, groups: { shell, inside, liner, roofPivot } };
}
