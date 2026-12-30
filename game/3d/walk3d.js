/*
 * Fireground 3D, stage 2: walk through the building in first person.
 *
 * Reads the game state only. Walls, closed doors and windows block you exactly where the engine's
 * map does, so the view never shows a way through that the game doesn't have.
 *
 * Smoke layer heights, colours and the thermal camera's temperatures are game art driven by the
 * engine's numbers (smoke or fire in an area, rollover, burn time, water). They are not a fire model.
 * The thermal camera shows relative SURFACE temperature only, like a real one: it can't read air or gas.
 * Hidden occupants are never drawn, so the 3D view can't give away the search.
 */
import * as THREE from './vendor/three-r188/three.module.js';
import { buildHouse, cellPos, baseOf, floorIndex, localX, CELL, STOREY, roomInfo } from './house3d.js?v=20261230g';
import { Particles, emitAll } from './particles3d.js?v=20261230b';
import { People } from './figures3d.js?v=20261230g';

const YARD = 6, EYE_UP = 1.6, EYE_LOW = 0.55, R = 0.28, WALK = 1.4, CRAWL = 0.5;
// Smoke layer bottom, metres above the floor (game assumptions).
const LAYER = { smoke: 1.2, fire: 0.6, roll: 0.35 };
const VOL = { smoke: [0x8c8b86, 0.42], fire: [0x2c2a27, 0.62], roll: [0x0b0908, 0.8] };
const FOG = { smoke: [0x8c8b86, 0.42], fire: [0x24221f, 1.0], roll: [0x0b0908, 1.8] };
// How much the smoke hides the view (0 to 1): standing in the layer vs. low, under it. Game assumptions.
const VEIL_IN = { smoke: 0.55, fire: 0.78, roll: 0.9 }, VEIL_UNDER = { smoke: 0.08, fire: 0.2, roll: 0.35 };
const SKY = 0x9db6c9, TIC_BG = 0x050505;
const CREW_COLOR = { E1: '#d7263d', L1: '#f4c430', E2: '#ff7f11', E3: '#3a86ff' };
// Thermal colourisation: grayscale white-hot, then yellow, orange and red (NFPA 1801-2021 allows only
// these three colours). The thresholds are one maker's example, not set by NFPA.
const TIC_YELLOW = 500, TIC_ORANGE = 800, TIC_RED = 1000, TIC_MAX = 1500;

const TIC_VS = `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const TIC_FS = `
uniform sampler2D uTemp;
uniform vec2 uGrid;
uniform vec2 uFloorX;
uniform float uBase, uStorey, uCell, uFloors;
varying vec3 vW;
vec3 tic(float t) {
  float g = 0.1 + 0.85 * clamp((t - 60.0) / 440.0, 0.0, 1.0);
  vec3 c = vec3(g);
  if (t >= ${TIC_RED.toFixed(1)}) c = vec3(0.95, 0.12, 0.08);
  else if (t >= ${TIC_ORANGE.toFixed(1)}) c = vec3(1.0, 0.5, 0.06);
  else if (t >= ${TIC_YELLOW.toFixed(1)}) c = vec3(1.0, 0.9, 0.2);
  return c;
}
void main() {
  float f = clamp(floor((vW.y - uBase) / uStorey), 0.0, uFloors - 1.0);
  float off = f < 0.5 ? uFloorX.x : uFloorX.y;
  vec2 g = vec2(off + floor(vW.x / uCell), floor(vW.z / uCell));
  vec4 tt = texture2D(uTemp, (g + 0.5) / uGrid);
  float hf = clamp((vW.y - uBase - f * uStorey) / uStorey, 0.0, 1.0);
  float t = mix(tt.g, tt.r, hf) * ${TIC_MAX.toFixed(1)};
  gl_FragColor = vec4(tic(t), 1.0);
}`;

function label(text, color) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,12,18,0.82)';
  g.beginPath(); if (g.roundRect) g.roundRect(4, 8, 120, 48, 12); else g.rect(4, 8, 120, 48); g.fill();
  g.strokeStyle = color; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#ffffff'; g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(0.9, 0.45, 1);
  sp.renderOrder = 5;
  return sp;
}

// Surface temperature (°F, game art) for one area: [near the ceiling, near the floor].
function cellTemps(s, info, code, x, y) {
  const h = s.hazard[y][x], burn = s.burn[y][x], r = info[code] || {};
  let hi = 70, lo = 70;
  if (h === 2) { hi = Math.min(1400, 650 + 60 * burn); lo = hi * 0.55; }
  else if (h === 1) {
    if (r.roll || r.flashed) { hi = 900; lo = 300; }
    else if (r.fire) { hi = 320; lo = 140; }
    else { hi = 180; lo = 100; }
  }
  if (s.wet[y][x]) { hi = Math.max(70, hi * 0.6); lo = Math.max(70, lo * 0.6); }
  return [hi, lo];
}

export class WalkView {
  constructor(canvas, E, opts) {
    opts = opts || {};
    this.E = E;
    this.canvas = canvas;
    this.still = !!opts.still;
    this.quality = opts.quality || 1;
    this.onInfo = opts.onInfo || null;
    const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.fog = new THREE.FogExp2(SKY, 0.006);
    this.scene.fog = this.fog;
    this.camera = new THREE.PerspectiveCamera(opts.fov || 75, 1, 0.05, 220);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x4d5a33, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(14, 24, -12);
    this.scene.add(sun);
    // Helmet light, so dark rooms still read. It moves with you.
    this.lamp = new THREE.SpotLight(0xfff4e0, 5, 14, 0.6, 0.5, 1);
    this.lamp.position.set(0.15, -0.1, 0);
    this.camera.add(this.lamp);
    this.lamp.target.position.set(0, -0.2, -1);
    this.camera.add(this.lamp.target);
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 8, 1.5);
    this.scene.add(this.fireLight);

    const grass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: 0x5d7a3a, roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.position.y = -0.01;
    this.street = new THREE.Mesh(new THREE.PlaneGeometry(140, 6.5), new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 1 }));
    this.street.rotation.x = -Math.PI / 2;
    this.ground = [grass, this.street];
    this.scene.add(grass, this.street);

    this.smoke = new Particles(opts.smokeMax || 1800, 'smoke');
    this.fire = new Particles(opts.fireMax || 900, 'fire');
    this.scene.add(this.smoke.points, this.fire.points);

    const box = new THREE.BoxGeometry(1, 1, 1);
    this.vols = {};
    for (const k of Object.keys(VOL)) {
      const m = new THREE.MeshBasicMaterial({ color: VOL[k][0], transparent: true, opacity: VOL[k][1], depthWrite: false, side: THREE.DoubleSide });
      const im = new THREE.InstancedMesh(box, m, 400);
      im.count = 0; im.renderOrder = 1; im.frustumCulled = false;
      this.vols[k] = im;
      this.scene.add(im);
    }
    this.rollBase = new THREE.Color(VOL.roll[0]);
    this.rollHot = new THREE.Color(0x5a1e08);
    this.ticGround = new THREE.MeshBasicMaterial({ color: 0x1c1c1c });
    this.ticBody = new THREE.MeshBasicMaterial({ color: 0xc8c8c8 });

    this.people = new People(this.scene, E, opts.people);
    this.markers = this.people.group;
    this.house = null; this.s = null; this.L = null;
    this.emitters = []; this.fires = []; this.layer = {};
    this.pose = { x: 0, z: 0, f: 0, yaw: Math.PI, pitch: -0.05, low: false };
    this.eyeY = EYE_UP;
    this.keys = new Set();
    this.joy = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
    this.tic = false; this.follow = null; this.reading = null;
    this.dirty = true; this.t = 0; this.fps = 60; this.running = false; this.last = 0;
    this.lastKey = ''; this.readT = 0; this.fireAcc = {};
    this._fogColor = new THREE.Color(SKY);
    this._loop = this._loop.bind(this);
    this._overlay();
    this._bindInput();
    this.resize();
    window.addEventListener('resize', () => { this.resize(); this.dirty = true; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); });
  }

  // ------------------------------------------------------------ overlays (crosshair, joystick, thermal bar)
  _overlay() {
    const host = this.canvas.parentElement;
    if (!host) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const mk = css => { const d = document.createElement('div'); d.style.cssText = css; host.appendChild(d); return d; };
    // Smoke veil over the view: how much you can see, from the engine's smoke layer and your eye height.
    this.veil = mk('position:absolute;inset:0;pointer-events:none;background:#000;opacity:0' + (this.still ? '' : ';transition:opacity .5s,background-color .5s'));
    this.cross = mk('position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5);pointer-events:none');
    this.ring = mk('position:absolute;width:104px;height:104px;margin:-52px 0 0 -52px;border-radius:50%;border:2px solid rgba(255,255,255,.6);background:rgba(0,0,0,.2);pointer-events:none;display:none');
    this.knob = document.createElement('div');
    this.knob.style.cssText = 'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.55)';
    this.ring.appendChild(this.knob);
    this.ticBox = mk('position:absolute;right:8px;top:8px;bottom:8px;width:70px;display:none;pointer-events:none;font:12px/1.25 system-ui,sans-serif;color:#fff;text-align:center;text-shadow:0 1px 2px #000');
    const cap = document.createElement('div');
    cap.textContent = 'Thermal';
    cap.style.cssText = 'font-weight:700;margin-bottom:4px';
    this.ticBar = document.createElement('div');
    const p = v => (100 * v / TIC_MAX).toFixed(1) + '%';
    this.ticBar.style.cssText = 'position:relative;margin:0 auto;width:18px;height:calc(100% - 92px);border:1px solid rgba(255,255,255,.7);' +
      'background:linear-gradient(to top,#1a1a1a 0%,#f2f2f2 ' + p(TIC_YELLOW) + ',#ffe633 ' + p(TIC_YELLOW) + ',#ffe633 ' + p(TIC_ORANGE) +
      ',#ff8010 ' + p(TIC_ORANGE) + ',#ff8010 ' + p(TIC_RED) + ',#f01e14 ' + p(TIC_RED) + ',#f01e14 100%)';
    this.ticMark = document.createElement('div');
    this.ticMark.style.cssText = 'position:absolute;left:-6px;right:-6px;height:3px;background:#00e5ff;bottom:0';
    this.ticBar.appendChild(this.ticMark);
    this.ticRead = document.createElement('div');
    this.ticRead.style.cssText = 'margin-top:6px;font-weight:700;font-size:14px';
    const note = document.createElement('div');
    note.textContent = 'surface, relative';
    note.style.cssText = 'opacity:.85;margin-top:2px';
    this.ticBox.append(cap, this.ticBar, this.ticRead, note);
  }

  // ------------------------------------------------------------ input
  _bindInput() {
    const c = this.canvas, looks = new Map();
    c.addEventListener('pointerdown', ev => {
      c.focus({ preventScroll: true });
      try { c.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      const r = c.getBoundingClientRect();
      if (ev.pointerType === 'touch' && ev.clientX - r.left < r.width / 2 && this.joy.id === null) {
        this.joy = { id: ev.pointerId, ox: ev.clientX, oy: ev.clientY, x: 0, y: 0 };
        this.ring.style.left = (ev.clientX - r.left) + 'px'; this.ring.style.top = (ev.clientY - r.top) + 'px';
        this.ring.style.display = 'block'; this.knob.style.transform = '';
        return;
      }
      looks.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    });
    c.addEventListener('pointermove', ev => {
      if (ev.pointerId === this.joy.id) {
        let dx = ev.clientX - this.joy.ox, dy = ev.clientY - this.joy.oy;
        const d = Math.hypot(dx, dy), m = 44;
        if (d > m) { dx *= m / d; dy *= m / d; }
        this.joy.x = dx / m; this.joy.y = dy / m;
        this.knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
        return;
      }
      const p = looks.get(ev.pointerId);
      if (!p) return;
      this.look((ev.clientX - p.x) * -0.006, (ev.clientY - p.y) * -0.005);
      p.x = ev.clientX; p.y = ev.clientY;
    });
    const up = ev => {
      if (ev.pointerId === this.joy.id) { this.joy = { id: null, x: 0, y: 0, ox: 0, oy: 0 }; this.ring.style.display = 'none'; }
      looks.delete(ev.pointerId);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    const MOVE = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r' };
    c.addEventListener('keydown', ev => {
      const k = ev.code;
      if (MOVE[k]) this.keys.add(MOVE[k]);
      else if (k === 'ArrowLeft' || k === 'KeyQ') { if (!ev.repeat) this.turn(Math.PI / 6); }
      else if (k === 'ArrowRight' || k === 'KeyE') { if (!ev.repeat) this.turn(-Math.PI / 6); }
      else if (k === 'KeyC') { if (!ev.repeat) this.setLow(!this.pose.low); }
      else if (k === 'KeyT') { if (!ev.repeat) this.setThermal(!this.tic); }
      else if (k === 'KeyF') { if (!ev.repeat) this.useStairs(); }
      else return;
      // Keep these keys away from the game's own shortcuts while you're walking.
      ev.preventDefault(); ev.stopPropagation();
    });
    c.addEventListener('keyup', ev => {
      const k = MOVE[ev.code];
      if (k) { this.keys.delete(k); ev.stopPropagation(); }
    });
    c.addEventListener('blur', () => this.keys.clear());
  }

  look(dYaw, dPitch) {
    this.pose.yaw += dYaw;
    this.pose.pitch = Math.max(-1.2, Math.min(1.2, this.pose.pitch + dPitch));
    this.dirty = true;
  }
  turn(a) { this.pose.yaw += a; this.dirty = true; }
  setLow(on) { this.pose.low = !!on; this.dirty = true; this._info(true); }
  setFov(v) { this.camera.fov = v; this.resize(); this.dirty = true; }
  setQuality(q) { this.quality = q; }

  // ------------------------------------------------------------ grid helpers (engine coordinates)
  _cell(x, z, f) {
    const L = this.L;
    if (!L) return null;
    const fl = L.floors[f], lx = Math.floor(x / CELL), ly = Math.floor(z / CELL);
    if (!fl) return null;
    if (lx < 0 || lx >= fl.w || ly < 0 || ly >= L.H) {
      // Open yard past the edge of the map (ground floor only), so you can step back and look.
      if (f !== 0 || lx < -YARD || lx >= fl.w + YARD || ly < -YARD || ly >= L.H + YARD) return null;
      return { gx: -1, gy: -1, lx, ly, out: true };
    }
    return { gx: fl.x + lx, gy: ly, lx, ly };
  }
  _here() { return this._cell(this.pose.x, this.pose.z, this.pose.f); }
  _open(a, b) {
    if (!a || !b || !this.s) return false;
    if (a.out || b.out) return (a.out || !this.E.interior(this.s, a.gx, a.gy)) && (b.out || !this.E.interior(this.s, b.gx, b.gy));
    const e = this.E.edgeAt(this.s, a.gx, a.gy, b.gx, b.gy);
    if (!e || e.stairs) return false;
    if (e.kind === 'open') return true;
    if (e.kind === 'door') return !!(e.open || e.burned);
    return false;   // walls and windows
  }
  _axis(axis, d) {
    const p = this.pose, cur = this._here();
    if (!cur) return;
    const i = axis === 'x' ? cur.lx : cur.ly, lo = i * CELL, hi = (i + 1) * CELL;
    const nb = k => axis === 'x' ? this._cell((cur.lx + k + 0.5) * CELL, p.z, p.f) : this._cell(p.x, (cur.ly + k + 0.5) * CELL, p.f);
    let v = (axis === 'x' ? p.x : p.z) + d;
    if (v > hi - R && !this._open(cur, nb(1))) v = Math.min(v, hi - R);
    if (v < lo + R && !this._open(cur, nb(-1))) v = Math.max(v, lo + R);
    v = Math.max(lo - CELL * 0.5, Math.min(hi + CELL * 0.5, v));
    if (axis === 'x') p.x = v; else p.z = v;
  }
  _floorY() {
    const c = this._here();
    if (!c || c.out || !this.E.interior(this.s, c.gx, c.gy)) return 0;
    return baseOf(this.s.layout) + this.pose.f * STOREY;
  }
  _stairsTo() {
    const c = this._here();
    if (!c || c.out || !this.L) return null;
    for (const q of this.L.stairs) {
      if (q[0] === c.gx && q[1] === c.gy) return [q[2], q[3]];
      if (q[2] === c.gx && q[3] === c.gy) return [q[0], q[1]];
    }
    return null;
  }
  useStairs() {
    const t = this._stairsTo();
    if (!t) return false;
    const L = this.L, f = floorIndex(L, t[0]), fl = L.floors[f];
    const fx = this.pose.x - Math.floor(this.pose.x / CELL) * CELL, fz = this.pose.z - Math.floor(this.pose.z / CELL) * CELL;
    this.pose.f = f; this.pose.x = (t[0] - fl.x) * CELL + fx; this.pose.z = t[1] * CELL + fz;
    this.follow = null; this.dirty = true; this._info(true);
    return true;
  }
  goToCell(x, y) {
    const L = this.L, f = floorIndex(L, x);
    this.pose.f = f; this.pose.x = (localX(L, x) + 0.5) * CELL; this.pose.z = (y + 0.5) * CELL;
    this.dirty = true; this._info(true);
  }
  goToRoom(code) {
    const cells = this.L && this.L.roomCells[code];
    if (!cells || !cells.length) return;
    const c = cells[Math.floor(cells.length / 2)];
    this.follow = null;
    this.goToCell(c[0], c[1]);
  }
  rideWith(id) {
    this.follow = id || null;
    if (this.follow && this.s) this._followCrew();
    this._info(true);
  }
  _followCrew() {
    const c = this.s.crews.find(k => k.id === this.follow);
    if (c) this.goToCell(c.x, c.y);
  }

  // ------------------------------------------------------------ build and update from the game state
  _rebuild(s) {
    if (this.house) {
      const was = this.tic; this.tic = false; this._applyTic(); this.tic = was;
      this.scene.remove(this.house.root); this.house.dispose();
      if (this.tempTex) this.tempTex.dispose();
      if (this.ticMat) this.ticMat.dispose();
    }
    const E = this.E, L = this.L = E.layoutOf(s);
    this.house = buildHouse(E, s);
    this.house.setView({ cutaway: true, floor: 'all' });   // inside walls on, dark lining off
    this.house.groups.roofPivot.visible = true;            // keep the roof for the yard view
    // Ceilings, so each storey reads as a closed room from inside.
    const BASE = baseOf(s.layout), mat = new THREE.MeshStandardMaterial({ color: 0xd9d3c7, roughness: 1, side: THREE.DoubleSide });
    L.floors.forEach((fl, f) => {
      const pos = [];
      for (const [x, y] of L.interior) {
        if (floorIndex(L, x) !== f) continue;
        if (f === 0 && L.stairs.some(q => q[0] === x && q[1] === y)) continue;   // open stairwell
        const x0 = localX(L, x) * CELL, x1 = x0 + CELL, z0 = y * CELL, z1 = z0 + CELL, yy = BASE + f * STOREY + STOREY - 0.03;
        pos.push(x0, yy, z0, x1, yy, z0, x1, yy, z1, x0, yy, z0, x1, yy, z1, x0, yy, z1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      this.house.root.add(new THREE.Mesh(g, f === 0 ? mat : mat.clone()));
    });
    this.scene.add(this.house.root);
    this.street.position.set(this.house.center.x, 0, -6.5);
    // Thermal camera: one temperature per grid square (ceiling and floor), read by the shader.
    this.tempData = new Uint8Array(L.W * L.H * 4);
    this.tempTex = new THREE.DataTexture(this.tempData, L.W, L.H, THREE.RGBAFormat);
    this.tempTex.magFilter = this.tempTex.minFilter = THREE.NearestFilter;
    this.ticMat = new THREE.ShaderMaterial({
      vertexShader: TIC_VS, fragmentShader: TIC_FS, side: THREE.DoubleSide,
      uniforms: {
        uTemp: { value: this.tempTex }, uGrid: { value: new THREE.Vector2(L.W, L.H) },
        uFloorX: { value: new THREE.Vector2(L.floors[0].x, L.floors[1] ? L.floors[1].x : 0) },
        uBase: { value: BASE }, uStorey: { value: STOREY }, uCell: { value: CELL }, uFloors: { value: L.floors.length },
      },
    });
    this.people.reset();
    this.smoke.clear(); this.fire.clear(); this.fireAcc = {};
    // Start at Engine 1's staging spot, facing the front of the building.
    const st = L.staging.E1;
    this.pose.yaw = Math.PI; this.pose.pitch = -0.05; this.pose.low = false; this.follow = null;
    this.goToCell(st[0], st[1]);
    this.pose.z -= 3.2;   // a few steps back from the staging spot, so the whole front is in view
    this.eyeY = EYE_UP;
  }

  // Show this game state. Reads only.
  show(s) {
    if (!this.house || this.house.layout !== s.layout) { this.s = s; this._rebuild(s); }
    this.s = s;
    const E = this.E, L = this.L, info = roomInfo(E, s), BASE = baseOf(s.layout);
    this.emitters = this.house.update(s);
    // Smoke layer and fire, per grid square.
    const n = { smoke: 0, fire: 0, roll: 0 }, mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    this.layer = {}; this.fires = [];
    const temps = this.tempData;
    for (let i = 0; i < temps.length; i += 4) { temps[i] = temps[i + 1] = Math.round(70 / TIC_MAX * 255); temps[i + 2] = 0; temps[i + 3] = 255; }
    for (const [x, y] of L.interior) {
      const code = E.room(s, x, y), [hiT, loT] = cellTemps(s, info, code, x, y), ti = (y * L.W + x) * 4;
      temps[ti] = Math.min(255, Math.round(hiT / TIC_MAX * 255)); temps[ti + 1] = Math.min(255, Math.round(loT / TIC_MAX * 255));
      const h = s.hazard[y][x];
      if (!h) continue;
      const r = info[code] || {};
      const kind = (r.roll || r.flashed) ? 'roll' : h === 2 ? 'fire' : 'smoke';
      const floorY = BASE + floorIndex(L, x) * STOREY, bottomY = floorY + LAYER[kind], top = floorY + STOREY - 0.04;
      const cx = (localX(L, x) + 0.5) * CELL, cz = (y + 0.5) * CELL;
      this.layer[x + ',' + y] = { kind, floorY, bottomY };
      if (n[kind] < 400) {
        mtx.compose(ps.set(cx, (bottomY + top) / 2, cz), q, sc.set(CELL * 0.995, top - bottomY, CELL * 0.995));
        this.vols[kind].setMatrixAt(n[kind]++, mtx);
      }
      if (h === 2) this.fires.push({ key: x + ',' + y, x: cx, y: floorY, z: cz });
    }
    for (const k of Object.keys(n)) { this.vols[k].count = n[k]; this.vols[k].instanceMatrix.needsUpdate = true; }
    this.tempTex.needsUpdate = true;
    this._markers(s);
    if (this.follow) this._followCrew();
    if (this.tic) this._applyTic();
    if (this.still) {
      this.smoke.clear(); this.fire.clear();
      for (let i = 0; i < 90; i++) this._particles(1 / 30);
    }
    this.dirty = true;
    this._info(true);
  }

  _markers(s) {
    // Everything except the crew you're riding with (you're standing where it is).
    this.people.update(s, (kind, o) => !(kind === 'crew' && o.id === this.follow), this.house.center);
  }

  setPeople(m) { this.people.setMode(m); if (this.s) this.show(this.s); }

  // ------------------------------------------------------------ thermal camera
  setThermal(on) {
    this.tic = !!on;
    this._applyTic();
    this.ticBox.style.display = this.tic ? 'block' : 'none';
    this.dirty = true;
    this._info(true);
  }
  _applyTic() {
    if (!this.house) return;
    const on = this.tic;
    const swap = (o, mat) => {
      if (on) { if (!o.userData.mat0) o.userData.mat0 = o.material; o.material = mat; }
      else if (o.userData.mat0) { o.material = o.userData.mat0; delete o.userData.mat0; }
    };
    this.house.root.traverse(o => { if (o.isMesh) swap(o, this.ticMat); });
    this.ground.forEach(g => swap(g, this.ticGround));
    this.markers.traverse(o => { if (o.isMesh) swap(o, this.ticBody); });
    for (const k of Object.keys(this.vols)) this.vols[k].visible = !on;
    this.smoke.points.visible = !on;
  }
  _tempAt(pt) {
    const L = this.L, s = this.s, BASE = baseOf(s.layout);
    const f = Math.max(0, Math.min(L.floors.length - 1, Math.floor((pt.y - BASE) / STOREY)));
    const gx = L.floors[f].x + Math.floor(pt.x / CELL), gy = Math.floor(pt.z / CELL);
    if (gx < 0 || gx >= L.W || gy < 0 || gy >= L.H || !this.E.interior(s, gx, gy)) return 70;
    const [hi, lo] = cellTemps(s, roomInfo(this.E, s), this.E.room(s, gx, gy), gx, gy);
    const hf = Math.max(0, Math.min(1, (pt.y - BASE - f * STOREY) / STOREY));
    return lo + (hi - lo) * hf;
  }
  _readTic() {
    if (!this.house) return;
    if (!this.ray) this.ray = new THREE.Raycaster();
    this.ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.ray.far = 25;
    const hit = this.ray.intersectObject(this.house.root, true).find(h => h.object.isMesh);
    const t = hit ? this._tempAt(hit.point) : 70;
    this.reading = Math.round(t / 10) * 10;
    this.ticRead.textContent = '≈ ' + this.reading + '°F';
    this.ticMark.style.bottom = Math.min(100, 100 * t / TIC_MAX).toFixed(1) + '%';
  }

  // ------------------------------------------------------------ words for the panel and screen readers
  _info(force) {
    if (!this.onInfo || !this.s) return;
    const c = this._here(), key = (c ? c.gx + ',' + c.gy : '-') + '|' + this.pose.f + '|' + this.pose.low + '|' + this.tic + '|' + this.follow;
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    this.onInfo(this.describe(), { stairs: !!this._stairsTo(), low: this.pose.low, tic: this.tic, follow: this.follow });
  }
  describe() {
    const s = this.s, E = this.E, L = this.L, c = this._here();
    if (!c || c.out) return 'You are outside, in the yard. Walk to an open door to go in, or pick a room under Go to.';
    const code = E.room(s, c.gx, c.gy), parts = [];
    const lname = t => t.charAt(0).toLowerCase() + t.slice(1);
    const the = n => /\d/.test(n) ? n : 'the ' + lname(n);
    if (code) parts.push('You are in ' + the(L.rooms[code]) + (L.floors.length > 1 ? ', ' + lname(L.floors[this.pose.f].name) : '') + '.');
    else parts.push('You are outside, in the yard.');
    if (this.follow) { const cr = s.crews.find(k => k.id === this.follow); if (cr) parts.push('Riding with ' + cr.name + '.'); }
    const ly = this.layer[c.gx + ',' + c.gy];
    if (ly) {
      const m = (ly.bottomY - ly.floorY).toFixed(1);
      if (ly.kind === 'roll') parts.push('Rollover: fire rolling through black smoke down to about ' + m + ' m. Flashover danger: cool it or get out.');
      else if (ly.kind === 'fire') parts.push('Fire in this area. Dark smoke down to about ' + m + ' m.');
      else parts.push('Grey smoke banked down to about ' + m + ' m.');
      const eye = ly.floorY + (this.pose.low ? EYE_LOW : EYE_UP);
      parts.push(eye > ly.bottomY ? (this.pose.low ? 'Even low, you are in the smoke.' : 'Standing, your head is in the smoke and you can barely see. Get low.')
        : 'You are low, under the smoke.');
    } else if (code) parts.push('No smoke here.');
    const ways = [], seen = {};
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nx = c.gx + dx, ny = c.gy + dy;
      if (nx < 0 || ny < 0 || nx >= L.W || ny >= L.H) continue;
      const e = E.edgeAt(s, c.gx, c.gy, nx, ny);
      if (!e || e.yard) continue;
      const other = E.room(s, nx, ny);
      if (e.kind === 'door') {
        const st = e.burned ? 'burned through' : e.open ? 'open' : (e.locked ? 'closed, locked' : 'closed');
        const nm = lname(e.name || 'door');
        if (!seen[nm]) { seen[nm] = true; ways.push(nm + ' (' + st + ')'); }
      } else if (e.kind === 'open' && other && other !== code && !seen[other]) {
        seen[other] = true; ways.push('open to ' + the(L.rooms[other]));
      }
    }
    if (ways.length) parts.push('Nearby: ' + ways.join('; ') + '.');
    if (this._stairsTo()) parts.push('Stairs here: press F or use the Stairs button.');
    if (this.tic) parts.push('Thermal camera on. It shows surface heat, not air temperature.' + (this.reading ? ' Where you are looking: about ' + this.reading + '°F.' : ''));
    return parts.join(' ');
  }

  // ------------------------------------------------------------ frame loop
  resize() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const px = h * this.renderer.getPixelRatio(), cap = Math.max(48, Math.min(128, px * 0.12));
    this.smoke.setScale(px, this.camera.fov, cap);
    this.fire.setScale(px, this.camera.fov, cap * 0.8);
  }

  _move(dt) {
    let fw = 0, st = 0;
    if (this.keys.has('f')) fw += 1;
    if (this.keys.has('b')) fw -= 1;
    if (this.keys.has('l')) st -= 1;
    if (this.keys.has('r')) st += 1;
    fw -= this.joy.y; st += this.joy.x;
    const len = Math.hypot(fw, st);
    if (len < 0.08) return false;
    if (len > 1) { fw /= len; st /= len; }
    const sp = (this.pose.low ? CRAWL : WALK) * dt, yaw = this.pose.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this._axis('x', (fw * fx + st * rx) * sp);
    this._axis('z', (fw * fz + st * rz) * sp);
    if (this.follow) { this.follow = null; this._info(true); }
    return true;
  }

  _particles(dt) {
    emitAll(this.smoke, this.fire, this.emitters, dt, this.quality);
    // Flames on the floor of each burning square near you (closest 16 only).
    const cam = this.camera.position;
    const near = this.fires.map(f => ({ f, d: Math.hypot(f.x - cam.x, f.z - cam.z) + Math.abs(f.y - cam.y) * 2 }))
      .filter(o => o.d < 16).sort((a, b) => a.d - b.d).slice(0, 16);
    for (const { f } of near) {
      let acc = (this.fireAcc[f.key] || 0) + 16 * this.quality * dt, k = Math.floor(acc);
      this.fireAcc[f.key] = acc - k;
      while (k-- > 0) {
        const heat = 0.75 + Math.random() * 0.25;
        this.fire.spawn(f.x + (Math.random() - 0.5) * CELL * 0.8, f.y + 0.05 + Math.random() * 0.2, f.z + (Math.random() - 0.5) * CELL * 0.8,
          (Math.random() - 0.5) * 0.25, 0.8 + Math.random() * 0.9, (Math.random() - 0.5) * 0.25,
          heat, 0.42 * heat + Math.random() * 0.12, 0.08, 0.8, 0.7 + Math.random() * 0.5, 0.55 + Math.random() * 0.45, -0.35, 1.8);
      }
    }
    this.smoke.step(dt, 0.35, 0.1);
    this.fire.step(dt, 0.1, 0.03);
    // Light from the nearest fire.
    const nf = near[0];
    if (nf && nf.d < 10) {
      this.fireLight.position.set(nf.f.x, nf.f.y + 1.1, nf.f.z);
      this.fireLight.intensity = 7 * (this.still ? 1 : 0.88 + 0.12 * Math.sin(this.t * 2.3));
    } else this.fireLight.intensity = 0;
  }

  _atmos(dt) {
    const c = this._here(), inside = !!(c && !c.out && this.E.interior(this.s, c.gx, c.gy));
    this.lamp.intensity = inside ? 2.5 : 0;
    if (this.tic) {
      this.scene.fog = null;
      this.scene.background.setHex(TIC_BG);
      if (this.veil) this.veil.style.opacity = '0';
      return;
    }
    this.scene.fog = this.fog;
    let col = SKY, den = 0.006, veil = 0;
    if (inside) {
      const ly = this.layer[c.gx + ',' + c.gy];
      if (!ly) { col = 0x3a3632; den = 0.02; }
      else if (this.camera.position.y > ly.bottomY) { col = FOG[ly.kind][0]; den = FOG[ly.kind][1]; veil = VEIL_IN[ly.kind]; }
      else { col = VOL[ly.kind][0]; den = ly.kind === 'roll' ? 0.2 : 0.08; veil = VEIL_UNDER[ly.kind]; }
    }
    if (this.veil) {
      this.veil.style.backgroundColor = '#' + new THREE.Color(col).getHexString();
      this.veil.style.opacity = String(veil);
    }
    const k = this.still ? 1 : Math.min(1, dt * 4);
    this._fogColor.setHex(col);
    this.fog.color.lerp(this._fogColor, k);
    this.fog.density += (den - this.fog.density) * k;
    this.scene.background.copy(inside ? this.fog.color : this._fogColor.setHex(SKY));
    if (!this.still) {
      // Rollover glows faintly orange, once every 3 seconds: far under the 3-flashes-a-second limit.
      this.vols.roll.material.color.copy(this.rollBase).lerp(this.rollHot, 0.5 + 0.5 * Math.sin(this.t * 2.1));
    }
  }

  _camera(dt) {
    const target = this._floorY() + (this.pose.low ? EYE_LOW : EYE_UP);
    const k = this.still ? 1 : Math.min(1, dt * 7);
    this.eyeY += (target - this.eyeY) * k;
    if (Math.abs(target - this.eyeY) > 0.01) this.dirty = true;
    this.camera.position.set(this.pose.x, this.eyeY, this.pose.z);
    this.camera.rotation.set(this.pose.pitch, this.pose.yaw, 0);
  }

  renderOnce() {
    if (!this.s) return;
    this._camera(1); this._atmos(1);
    this.renderer.render(this.scene, this.camera);
  }

  start() { if (this.running) return; this.running = true; this.last = performance.now(); this.dirty = true; requestAnimationFrame(this._loop); }
  stop() { this.running = false; this.keys.clear(); }

  _loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    if (!this.s) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    this.t += dt;
    this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    const moved = this._move(dt);
    if (!this.still) this._particles(dt);
    this._camera(dt);
    this._atmos(dt);
    if (moved || this.dirty || !this.still) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    if (this.tic && now - this.readT > 250) { this.readT = now; this._readTic(); }
    this._info(false);
  }

  stats() {
    const r = this.renderer.info.render;
    return { fps: Math.round(this.fps), drawCalls: r.calls, triangles: r.triangles, fire: this.fire.live, smoke: this.smoke.live,
      webgl2: this.renderer.capabilities.isWebGL2, pixelRatio: this.renderer.getPixelRatio() };
  }
}

// Buttons and words under the walk view. Used by the game panel.
export function walkControls(view) {
  const el = (tag, attrs, text) => {
    const n = document.createElement(tag);
    if (attrs) for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  };
  const root = el('div', { class: 'fg3dw' });
  const bar = el('div', { class: 'fg3dw-bar', role: 'group', 'aria-label': 'Walk controls' });
  const low = el('button', { type: 'button', 'aria-pressed': 'false' }, 'Get low (C)');
  const tic = el('button', { type: 'button', 'aria-pressed': 'false' }, 'Thermal camera (T)');
  const stairs = el('button', { type: 'button', disabled: '' }, 'Stairs (F)');
  const tl = el('button', { type: 'button', 'aria-label': 'Turn left' }, '⟲ Turn');
  const tr = el('button', { type: 'button', 'aria-label': 'Turn right' }, 'Turn ⟳');
  bar.append(low, tic, stairs, tl, tr);
  const bar2 = el('div', { class: 'fg3dw-bar' });
  const roomL = el('label', null, 'Go to ');
  const room = el('select');
  roomL.appendChild(room);
  const crewL = el('label', null, 'Ride with ');
  const crew = el('select');
  crewL.appendChild(crew);
  const fovL = el('label', null, 'View width ');
  const fov = el('input', { type: 'range', min: '55', max: '100', step: '5', value: String(Math.round(view.camera.fov)) });
  fovL.appendChild(fov);
  bar2.append(roomL, crewL, fovL);
  const info = el('p', { class: 'fg3dw-info', 'aria-live': 'polite' });
  const help = el('p', { class: 'fg3dw-help' }, 'Keyboard (click the view first): W A S D or the up and down arrows to move, drag to look, Q and E or the left and right arrows to turn. Phone: left thumb moves, right thumb looks. No head bob or camera shake.');
  root.append(bar, bar2, info, help);
  low.addEventListener('click', () => view.setLow(!view.pose.low));
  tic.addEventListener('click', () => view.setThermal(!view.tic));
  stairs.addEventListener('click', () => view.useStairs());
  tl.addEventListener('click', () => view.turn(Math.PI / 6));
  tr.addEventListener('click', () => view.turn(-Math.PI / 6));
  room.addEventListener('change', () => { if (room.value) view.goToRoom(room.value); room.value = ''; });
  crew.addEventListener('change', () => view.rideWith(crew.value));
  fov.addEventListener('input', () => view.setFov(+fov.value));
  view.onInfo = (text, d) => {
    info.textContent = text;
    stairs.disabled = !d.stairs;
    low.setAttribute('aria-pressed', String(d.low));
    tic.setAttribute('aria-pressed', String(d.tic));
    crew.value = d.follow || '';
  };
  let layout = null, crewIds = '';
  return {
    el: root,
    update(s) {
      const L = view.E.layoutOf(s);
      if (layout !== s.layout) {
        layout = s.layout;
        room.textContent = '';
        room.appendChild(el('option', { value: '' }, 'a room…'));
        for (const code of Object.keys(L.rooms)) room.appendChild(el('option', { value: code }, L.rooms[code]));
      }
      const ids = s.crews.map(c => c.id).join(',');
      if (ids !== crewIds) {
        crewIds = ids;
        crew.textContent = '';
        crew.appendChild(el('option', { value: '' }, 'nobody (walk free)'));
        for (const c of s.crews) crew.appendChild(el('option', { value: c.id }, c.name));
        crew.value = view.follow || '';
      }
    },
  };
}
