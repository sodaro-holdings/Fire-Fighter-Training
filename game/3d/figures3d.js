/*
 * Fireground 3D, stage 3: firefighters, occupants, pets, apparatus and the attack line.
 *
 * Everything is built in code from simple shapes (no model files, nothing to license), one draw call
 * per figure. Real gear and proportions (turnout coat with reflective trim, SCBA, helmet, irons,
 * nozzle, RIC bag, thermal camera), simplified faces, and nothing graphic: no injuries, burns or blood.
 *
 * Reads the game state only. Shown from the engine:
 *  - crews where the engine has them: standing outside, low (kneeling) in smoke or fire, lying if down
 *    (with a MAYDAY tag), dragging the occupant they're carrying;
 *  - occupants only once a crew has found them (never hidden ones, never lost ones);
 *  - rescued occupants sitting in the yard under a blanket;
 *  - Engine 1's hoseline from the pump panel to the door it went in and on to the nozzle.
 * Scenery only (not in the game rules): the two trucks and a family pet with the rescued occupants.
 */
import * as THREE from './vendor/three-r188/three.module.js';
import { cellPos } from './house3d.js?v=20261230g';

const M4 = THREE.Matrix4, PI = Math.PI;
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  sph: new THREE.SphereGeometry(0.5, 10, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 8),
};
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
const HOSE_MAT = new THREE.MeshStandardMaterial({ color: 0xd8b31a, roughness: 0.85 });
const CREW_HELMET = { E1: 0xc8102e, L1: 0xf2c200, E2: 0xff7a00, E3: 0x1f5fbf };
const CREW_TOOL = { E1: 'nozzle', L1: 'irons', E2: 'ric', E3: 'ric' };
const CREW_COLOR = { E1: '#d7263d', L1: '#f4c430', E2: '#ff7f11', E3: '#3a86ff' };
const SKIN = [0xf1c9a5, 0xe0ac7e, 0xc68a5b, 0x9c6b43, 0x70482c, 0x4f3220];
const SHIRT = [0x3d6fa8, 0x7a3b5c, 0x4c7a3f, 0x8a8f96, 0xb5542f, 0x2f4a66, 0xd1b45a];
const PANTS = [0x2c3e5c, 0x3a3a3a, 0x5b4a3a, 0x6f7a86];
const HAIR = [0x2a1d14, 0x4a3122, 0x111111, 0x7a5a32, 0xb48a4a];

// Small seeded hash for looks only. It never touches the engine's random numbers.
function hash(a, b) {
  let h = (Math.imul(a >>> 0, 2654435761) ^ Math.imul((b >>> 0) + 0x9e3779b9, 1597334677)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
  return h >>> 0;
}
const pick = (list, h) => list[h % list.length];

class Kit {
  constructor() { this.parts = []; this.stack = [new M4()]; }
  base(m, fn) { this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m)); fn(); this.stack.pop(); }
  add(g, color, p, s, r) {
    const local = new M4().compose(new THREE.Vector3(p[0], p[1], p[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0)),
      new THREE.Vector3(s[0], s[1], s[2]));
    this.parts.push({ g, c: new THREE.Color(color), m: this.stack[this.stack.length - 1].clone().multiply(local) });
  }
  geometry() {
    let nv = 0, ni = 0;
    for (const p of this.parts) { nv += p.g.attributes.position.count; ni += p.g.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const nm = new THREE.Matrix3(), v = new THREE.Vector3();
    let vo = 0, io = 0;
    for (const p of this.parts) {
      nm.getNormalMatrix(p.m);
      const P = p.g.attributes.position, N = p.g.attributes.normal, I = p.g.index;
      for (let i = 0; i < P.count; i++) {
        const k = (vo + i) * 3;
        v.fromBufferAttribute(P, i).applyMatrix4(p.m); pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[k] = v.x; nor[k + 1] = v.y; nor[k + 2] = v.z;
        col[k] = p.c.r; col[k + 1] = p.c.g; col[k + 2] = p.c.b;
      }
      for (let i = 0; i < I.count; i++) idx[io + i] = I.getX(i) + vo;
      vo += P.count; io += I.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }
  mesh() { return new THREE.Mesh(this.geometry(), MAT); }
}

// ------------------------------------------------------------------ firefighter
// Origin at the feet, facing +z. pose: 'stand' | 'kneel' | 'down'.
function firefighter(kit, helmet, tool, pose) {
  const tan = 0xa8905a, tanD = 0x8c784b, lime = 0xc9dc3a, silver = 0xd9dde0, black = 0x1b1b1b,
    glass = 0x1d2a36, steel = 0x6d737a, glove = 0x3b3024;
  const legs = () => {
    if (pose === 'kneel') {
      kit.add(G.cyl, tan, [-0.1, 0.5, 0.2], [0.17, 0.42, 0.17], [PI / 2, 0, 0]);
      kit.add(G.cyl, tan, [-0.1, 0.27, 0.41], [0.16, 0.46, 0.16]);
      kit.add(G.cyl, lime, [-0.1, 0.2, 0.41], [0.175, 0.05, 0.175]);
      kit.add(G.box, black, [-0.1, 0.06, 0.46], [0.14, 0.12, 0.28]);
      kit.add(G.cyl, tan, [0.1, 0.3, -0.04], [0.17, 0.48, 0.17], [-0.35, 0, 0]);
      kit.add(G.cyl, tan, [0.1, 0.09, -0.3], [0.16, 0.46, 0.16], [PI / 2, 0, 0]);
      kit.add(G.box, black, [0.1, 0.07, -0.56], [0.13, 0.1, 0.2]);
    } else {
      for (const sx of [-0.1, 0.1]) {
        kit.add(G.cyl, tan, [sx, 0.53, 0], [0.17, 0.74, 0.17]);
        kit.add(G.cyl, lime, [sx, 0.3, 0], [0.18, 0.05, 0.18]);
        kit.add(G.cyl, silver, [sx, 0.3, 0], [0.182, 0.018, 0.182]);
        kit.add(G.box, black, [sx, 0.07, 0.03], [0.14, 0.14, 0.28]);
      }
    }
  };
  const upper = () => {
    kit.add(G.box, tan, [0, 1.2, 0], [0.46, 0.62, 0.28]);                 // turnout coat
    kit.add(G.box, tanD, [0, 0.88, 0], [0.5, 0.12, 0.31]);
    for (const y of [0.96, 1.3]) {                                       // reflective trim
      kit.add(G.box, lime, [0, y, 0], [0.47, 0.055, 0.29]);
      kit.add(G.box, silver, [0, y, 0], [0.472, 0.02, 0.292]);
    }
    kit.add(G.box, tanD, [0, 1.53, 0], [0.3, 0.08, 0.24]);                // collar
    kit.add(G.box, black, [0, 1.2, -0.17], [0.3, 0.56, 0.05]);            // SCBA backplate
    kit.add(G.cyl, silver, [0, 1.22, -0.27], [0.19, 0.56, 0.19]);         // SCBA cylinder
    kit.add(G.cyl, black, [0, 1.52, -0.27], [0.1, 0.06, 0.1]);            // valve
    for (const sx of [-0.13, 0.13]) kit.add(G.box, black, [sx, 1.3, 0.145], [0.06, 0.4, 0.02]); // straps
    for (const sx of [-1, 1]) {
      kit.add(G.cyl, tan, [sx * 0.3, 1.16, 0.04], [0.15, 0.58, 0.15], [-0.25, 0, sx * 0.12]);
      kit.add(G.cyl, lime, [sx * 0.32, 0.98, 0.09], [0.16, 0.045, 0.16], [-0.25, 0, sx * 0.12]);
      kit.add(G.sph, glove, [sx * 0.33, 0.86, 0.12], [0.13, 0.14, 0.13]);
    }
    kit.add(G.sph, 0x2a2a2a, [0, 1.66, 0], [0.23, 0.26, 0.24]);           // hood
    kit.add(G.sph, glass, [0, 1.65, 0.08], [0.19, 0.22, 0.12]);           // facepiece
    kit.add(G.cyl, black, [0, 1.55, 0.15], [0.08, 0.08, 0.08], [PI / 2, 0, 0]); // regulator
    kit.add(G.sph, helmet, [0, 1.8, -0.01], [0.33, 0.22, 0.36]);          // helmet
    kit.add(G.cyl, helmet, [0, 1.74, -0.05], [0.44, 0.025, 0.56]);        // long back brim
    kit.add(G.box, 0xf2efe6, [0, 1.8, 0.17], [0.12, 0.11, 0.02]);         // front shield
    if (tool === 'nozzle') {
      kit.add(G.cyl, black, [0.05, 0.9, 0.3], [0.09, 0.3, 0.09], [PI / 2, 0, 0]);
      kit.add(G.cyl, silver, [0.05, 0.9, 0.48], [0.07, 0.08, 0.07], [PI / 2, 0, 0]);
      kit.add(G.box, silver, [0.05, 0.97, 0.33], [0.03, 0.12, 0.12]);    // bail
    } else if (tool === 'irons') {
      kit.add(G.cyl, steel, [0.36, 0.95, 0.15], [0.035, 0.8, 0.035], [0, 0, 0.2]);   // halligan
      kit.add(G.box, steel, [0.44, 1.33, 0.15], [0.03, 0.04, 0.16]);
      kit.add(G.box, steel, [0.28, 0.57, 0.15], [0.06, 0.03, 0.12]);
      kit.add(G.cyl, 0xd8b31a, [-0.36, 0.8, 0.15], [0.04, 0.8, 0.04]);      // flathead axe
      kit.add(G.box, steel, [-0.36, 1.18, 0.2], [0.05, 0.12, 0.2]);
    } else if (tool === 'ric') {
      kit.add(G.box, 0xb3121b, [-0.38, 0.72, 0.12], [0.2, 0.3, 0.32]);      // RIC bag
      kit.add(G.box, 0xf2c200, [0.33, 0.93, 0.22], [0.1, 0.12, 0.14]);      // thermal camera
      kit.add(G.box, glass, [0.33, 0.95, 0.29], [0.07, 0.07, 0.01]);
    }
  };
  const body = () => {
    legs();
    const hipY = pose === 'kneel' ? 0.55 : 0.9, lean = pose === 'kneel' ? 0.4 : 0;
    kit.base(new M4().makeTranslation(0, hipY, 0).multiply(new M4().makeRotationX(lean)).multiply(new M4().makeTranslation(0, -0.9, 0)), upper);
  };
  if (pose === 'down') kit.base(new M4().makeTranslation(0, 0.18, 0.9).multiply(new M4().makeRotationX(-PI / 2)), body);
  else body();
}

// ------------------------------------------------------------------ occupant
// pose: 'lying' (found, on the floor, no injuries shown) | 'seated' (rescued, blanket) | 'dragged'
function occupant(kit, look, pose) {
  const k = look.size;
  const standing = () => {
    for (const sx of [-0.09, 0.09]) {
      kit.add(G.cyl, look.pants, [sx, 0.42, 0], [0.15, 0.8, 0.15]);
      kit.add(G.box, 0x2b2b2b, [sx, 0.04, 0.03], [0.12, 0.08, 0.24]);
    }
    kit.add(G.box, look.shirt, [0, 1.05, 0], [0.4, 0.55, 0.22]);
    for (const sx of [-1, 1]) {
      kit.add(G.cyl, look.shirt, [sx * 0.26, 1.03, 0], [0.11, 0.55, 0.11]);
      kit.add(G.sph, look.skin, [sx * 0.27, 0.73, 0], [0.09, 0.1, 0.09]);
    }
    kit.add(G.cyl, look.skin, [0, 1.36, 0], [0.1, 0.1, 0.1]);
    kit.add(G.sph, look.skin, [0, 1.5, 0], [0.22, 0.26, 0.24]);
    kit.add(G.sph, look.hair, [0, 1.56, -0.02], [0.24, 0.2, 0.25]);
  };
  const scale = new M4().makeScale(k, k, k);
  if (pose === 'seated') {
    kit.base(scale, () => {
      for (const sx of [-0.09, 0.09]) {
        kit.add(G.cyl, look.pants, [sx, 0.1, 0.25], [0.15, 0.5, 0.15], [PI / 2, 0, 0]);
        kit.add(G.box, 0x2b2b2b, [sx, 0.08, 0.52], [0.12, 0.16, 0.08]);
      }
      kit.add(G.box, look.shirt, [0, 0.42, 0], [0.38, 0.5, 0.22]);
      kit.add(G.box, 0x5a6f8a, [0, 0.46, -0.01], [0.52, 0.62, 0.34]);    // blanket over the shoulders
      kit.add(G.sph, look.skin, [0, 0.92, 0], [0.22, 0.26, 0.24]);
      kit.add(G.sph, look.hair, [0, 0.98, -0.02], [0.24, 0.2, 0.25]);
    });
  } else {
    // On their side on the floor, head toward -x.
    kit.base(new M4().makeTranslation(0.8 * k, 0.14 * k, 0).multiply(new M4().makeRotationZ(PI / 2)).multiply(scale), standing);
  }
}

function lookFor(seed, id) {
  const h = hash(seed, parseInt(String(id).replace(/\D/g, ''), 10) || 1);
  const kind = h % 10;                     // 0-1 child, 2-3 older adult, else adult
  return {
    size: kind < 2 ? 0.62 : 1, skin: pick(SKIN, h >>> 3), shirt: pick(SHIRT, h >>> 7), pants: pick(PANTS, h >>> 11),
    hair: kind >= 2 && kind <= 3 ? 0xc9c6c0 : pick(HAIR, h >>> 15),
  };
}

// ------------------------------------------------------------------ pets (scenery only)
function dog(kit, col) {
  const dark = new THREE.Color(col).multiplyScalar(0.6).getHex();
  kit.add(G.sph, col, [0, 0.42, 0], [0.3, 0.28, 0.62]);
  kit.add(G.sph, col, [0, 0.45, 0.22], [0.28, 0.3, 0.3]);
  for (const sx of [-0.09, 0.09]) for (const sz of [-0.2, 0.2]) kit.add(G.cyl, col, [sx, 0.2, sz], [0.07, 0.4, 0.07]);
  kit.add(G.sph, col, [0, 0.64, 0.4], [0.2, 0.2, 0.24]);
  kit.add(G.box, dark, [0, 0.6, 0.53], [0.1, 0.09, 0.14]);
  kit.add(G.sph, 0x111111, [0, 0.62, 0.6], [0.04, 0.04, 0.04]);
  for (const sx of [-1, 1]) kit.add(G.box, dark, [sx * 0.08, 0.72, 0.37], [0.05, 0.13, 0.08], [0, 0, sx * 0.35]);
  kit.add(G.cyl, col, [0, 0.52, -0.36], [0.045, 0.32, 0.045], [-0.8, 0, 0]);
  kit.add(G.cyl, 0xb3121b, [0, 0.55, 0.32], [0.17, 0.04, 0.17], [0.5, 0, 0]);   // collar
}
function cat(kit, col) {
  kit.add(G.sph, col, [0, 0.16, 0], [0.24, 0.3, 0.28]);
  kit.add(G.sph, col, [0, 0.36, 0.05], [0.16, 0.15, 0.15]);
  for (const sx of [-1, 1]) kit.add(G.cone, col, [sx * 0.045, 0.45, 0.05], [0.05, 0.07, 0.04]);
  kit.add(G.cyl, col, [0.12, 0.03, -0.08], [0.04, 0.3, 0.04], [0, 0.6, PI / 2]);
}
function petFor(seed) {
  const h = hash(seed, 77) % 10;
  return h < 4 ? { kind: 'dog', col: pick([0x8a5a2b, 0xc9a25a, 0x222222, 0x6b4a33], hash(seed, 78)) }
    : h < 6 ? { kind: 'cat', col: pick([0x8d8d8d, 0xd08a3c, 0x1c1c1c, 0xeeeeee], hash(seed, 79)) } : null;
}

// ------------------------------------------------------------------ apparatus (no maker logos)
function truck(kit, ladder) {
  const red = 0xb3121b, chrome = 0xcfd3d6, black = 0x151515, glass = 0x1d2a36, white = 0xf2f2f2;
  const len = ladder ? 9.6 : 8.4, bodyX = ladder ? 1.5 : 0.9;
  kit.add(G.box, red, [-3.2, 1.6, 0], [2.0, 2.2, 2.5]);
  kit.add(G.box, glass, [-4.21, 1.95, 0], [0.02, 0.8, 2.2]);
  for (const sz of [-1, 1]) kit.add(G.box, glass, [-3.4, 2.0, sz * 1.26], [1.2, 0.6, 0.02]);
  kit.add(G.box, red, [bodyX, 1.5, 0], [len - 2.2, 2.0, 2.5]);
  kit.add(G.box, chrome, [-4.3, 0.55, 0], [0.3, 0.3, 2.5]);
  for (const sz of [-1, 1]) {
    kit.add(G.box, white, [bodyX - 1.1, 1.0, sz * 1.255], [len - 0.4, 0.12, 0.02]);
    for (let i = 0; i < 5; i++) kit.add(G.box, chrome, [-1.7 + i * 1.3, 1.5, sz * 1.255], [0.05, 1.4, 0.02]);
  }
  kit.add(G.box, 0xff3b30, [-3.2, 2.76, 0.55], [0.3, 0.12, 0.9]);         // light bar (steady, never flashes)
  kit.add(G.box, 0xffffff, [-3.2, 2.76, -0.45], [0.3, 0.12, 0.9]);
  const wheels = ladder ? [-3.0, 2.0, 3.4] : [-3.0, 1.2, 2.5];
  for (const wx of wheels) for (const sz of [-1.15, 1.15]) {
    kit.add(G.cyl, black, [wx, 0.55, sz], [1.1, 0.35, 1.1], [PI / 2, 0, 0]);
    kit.add(G.cyl, chrome, [wx, 0.55, sz * 1.02], [0.5, 0.36, 0.5], [PI / 2, 0, 0]);
  }
  if (!ladder) {
    kit.add(G.box, 0xd8b31a, [1.6, 2.55, 0], [4.5, 0.1, 2.0]);              // hose bed
    kit.add(G.box, chrome, [-1.6, 1.5, 1.27], [0.9, 1.0, 0.03]);            // pump panel (house side)
  } else {
    kit.add(G.cyl, chrome, [3.6, 2.65, 0], [1.4, 0.3, 1.4]);                // turntable
    for (const sz of [-0.45, 0.45]) kit.add(G.box, chrome, [0.0, 3.0, sz], [8.6, 0.12, 0.08]);
    for (let i = 0; i < 18; i++) kit.add(G.box, chrome, [-4.1 + i * 0.48, 3.0, 0], [0.04, 0.04, 0.9]);
  }
}

// ------------------------------------------------------------------ labels
function label(text, color) {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,12,18,0.82)';
  g.beginPath(); if (g.roundRect) g.roundRect(4, 8, 152, 48, 12); else g.rect(4, 8, 152, 48); g.fill();
  g.strokeStyle = color; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#ffffff'; g.font = 'bold 28px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 80, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(1.0, 0.4, 1);
  sp.renderOrder = 5;
  return sp;
}

function markerCrew(color) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.3, 12), mat); body.position.y = 0.65;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), mat); head.position.y = 1.5;
  g.add(body, head);
  return g;
}
function markerPerson() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.95, 4, 10), new THREE.MeshStandardMaterial({ color: 0x8fa3b8, roughness: 0.8 }));
  body.rotation.z = PI / 2; body.position.y = 0.2;
  g.add(body);
  return g;
}

function disposeObj(o) {
  o.traverse(n => {
    if (n.geometry && !Object.values(G).includes(n.geometry)) n.geometry.dispose();
    if (n.material && n.material !== MAT && n.material !== HOSE_MAT) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); }
  });
}

// ------------------------------------------------------------------ people manager used by both views
export class People {
  constructor(scene, E, mode) {
    this.E = E;
    this.mode = mode === 'markers' ? 'markers' : 'detailed';
    this.group = new THREE.Group();
    this.group.name = 'people';
    scene.add(this.group);
    this.objs = new Map();
    this.layout = null;
    this.trucks = null;
    this.hose = null;
    this.hoseKey = '';
  }

  setMode(m) {
    const mode = m === 'markers' ? 'markers' : 'detailed';
    if (mode === this.mode) return;
    this.mode = mode;
    this._clearFigures();
  }

  _clearFigures() {
    for (const [, o] of this.objs) { this.group.remove(o.obj); disposeObj(o.obj); }
    this.objs.clear();
  }

  reset() {
    this._clearFigures();
    if (this.trucks) { this.group.remove(this.trucks); disposeObj(this.trucks); this.trucks = null; }
    if (this.hose) { this.group.remove(this.hose); this.hose.geometry.dispose(); this.hose = null; }
    this.hoseKey = ''; this.layout = null;
  }

  _get(key, sig, build) {
    let o = this.objs.get(key);
    if (o && o.sig === sig) return o.obj;
    if (o) { this.group.remove(o.obj); disposeObj(o.obj); }
    const obj = build();
    this.group.add(obj);
    this.objs.set(key, { sig, obj });
    return obj;
  }

  _trucks(center) {
    const g = new THREE.Group();
    const ke = new Kit(); truck(ke, false);
    const eng = ke.mesh(); eng.position.set(center.x - 5.5, 0, -5.0);
    const kl = new Kit(); truck(kl, true);
    const lad = kl.mesh(); lad.position.set(center.x + 6.0, 0, -5.0);
    g.add(eng, lad);
    g.userData.pump = new THREE.Vector3(center.x - 5.5 - 1.6, 1.2, -5.0 + 1.3);
    this.trucks = g;
    this.group.add(g);
  }

  // Engine 1's line: pump panel, down to the yard, to the door it went in, then along the way the
  // crew can walk (shortest path through open doors and openings) to where the nozzle is now.
  _hoseline(s, L) {
    const E = this.E, c = s.crews.find(k => k.role === 'attack' && k.lineFrom && !k.out);
    const key = c ? [c.lineFrom.x, c.lineFrom.y, c.x, c.y].join(',') : '';
    if (key === this.hoseKey) return;
    this.hoseKey = key;
    if (this.hose) { this.group.remove(this.hose); this.hose.geometry.dispose(); this.hose = null; }
    if (!c || !this.trucks) return;
    const start = c.lineFrom, goal = c.x + ',' + c.y, prev = { [start.x + ',' + start.y]: null }, q = [[start.x, start.y]];
    while (q.length) {
      const [x, y] = q.shift();
      if (x + ',' + y === goal) break;
      for (const n of E.near(s, x, y)) {
        const k = n.x + ',' + n.y;
        if (k in prev || !E.canPass(s.edges[n.key])) continue;
        prev[k] = x + ',' + y; q.push([n.x, n.y]);
      }
    }
    const cells = [];
    let k = Object.prototype.hasOwnProperty.call(prev, goal) ? goal : null;
    while (k) { cells.unshift(k.split(',').map(Number)); k = prev[k]; }
    if (!cells.length) cells.push([start.x, start.y], [c.x, c.y]);
    const pump = this.trucks.userData.pump;
    const pts = [pump.clone(), new THREE.Vector3(pump.x + 0.4, 0.06, pump.z + 0.8)];
    for (const [x, y] of cells) {
      const p = cellPos(L, s.layout, x, y, E.interior(s, x, y));
      p.y += 0.06;
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const geo = new THREE.TubeGeometry(curve, Math.min(300, pts.length * 8), 0.04, 6, false);
    this.hose = new THREE.Mesh(geo, HOSE_MAT);
    this.group.add(this.hose);
  }

  // vis(kind, info) decides what each view shows: kind 'crew' | 'occupant' | 'rescued' | 'pet'.
  update(s, vis, center) {
    const E = this.E, L = E.layoutOf(s), det = this.mode === 'detailed';
    if (this.layout !== s.layout) { this.reset(); this.layout = s.layout; this._trucks(center); }
    this._hoseline(s, L);
    const seen = new Set();
    const place = (key, obj, pos, info, kind) => {
      obj.position.copy(pos);
      obj.visible = vis ? vis(kind, info) : true;
      seen.add(key);
    };

    // Crews
    s.crews.forEach((c, i) => {
      if (c.out) return;
      const inside = E.interior(s, c.x, c.y);
      const pose = c.down ? 'down' : inside && s.hazard[c.y][c.x] > 0 ? 'kneel' : 'stand';
      const obj = this._get('crew:' + c.id, this.mode + pose, () => {
        const g = new THREE.Group();
        if (det) { const k = new Kit(); firefighter(k, CREW_HELMET[c.id] || 0x888888, CREW_TOOL[c.id] || 'ric', pose); g.add(k.mesh()); }
        else { const m = markerCrew(CREW_COLOR[c.id] || '#cccccc'); if (pose === 'down') { m.rotation.x = -PI / 2; m.position.set(0, 0.25, 0.65); } g.add(m); }
        const tag = label(c.down ? 'MAYDAY' : c.id, c.down ? '#ff3b30' : (CREW_COLOR[c.id] || '#cccccc'));
        tag.position.y = pose === 'down' ? 0.8 : pose === 'kneel' ? 1.75 : 2.2;
        g.add(tag);
        return g;
      });
      const p = cellPos(L, s.layout, c.x, c.y, inside);
      if (!inside) { p.x += ((i % 2) - 0.5) * 0.6; p.z += (Math.floor(i / 2) - 0.5) * 0.6 - 0.9; }
      else { p.x += ((i % 2) - 0.5) * 0.35; p.z += (Math.floor(i / 2) - 0.5) * 0.35; }
      // Face the way the crew last moved; outside, face the building.
      let yaw = 0;
      if (c.prev && typeof c.prev.x === 'number' && (c.prev.x !== c.x || c.prev.y !== c.y)) {
        const a = cellPos(L, s.layout, c.prev.x, c.prev.y, E.interior(s, c.prev.x, c.prev.y));
        const b = cellPos(L, s.layout, c.x, c.y, inside);
        if (Math.hypot(b.x - a.x, b.z - a.z) > 0.01) yaw = Math.atan2(b.x - a.x, b.z - a.z);
      }
      obj.rotation.y = yaw;
      place('crew:' + c.id, obj, p, { id: c.id, inside, floor: inside ? E.floorOf(s, c.x) : -1 }, 'crew');
    });

    // Occupants: found ones where they lie, carried ones with their crew, rescued ones in the yard.
    // Hidden and lost occupants are never drawn.
    let rescued = 0;
    s.victims.forEach(v => {
      if (v.state !== 'found' && v.state !== 'carried' && v.state !== 'rescued') return;
      const look = lookFor(s.seed, v.id);
      if (v.state === 'rescued') {
        const obj = this._get('occ:' + v.id, this.mode + 'seated', () => {
          if (!det) { const m = markerPerson(); m.rotation.y = PI / 2; return m; }
          const k = new Kit(); occupant(k, look, 'seated'); return k.mesh();
        });
        const p = new THREE.Vector3(center.x - 1.2 + rescued * 0.9, 0, -2.4);
        obj.rotation.y = 0;
        place('occ:' + v.id, obj, p, { inside: false, floor: -1 }, 'rescued');
        rescued++;
        return;
      }
      const carrier = v.state === 'carried' ? s.crews.find(k => k.carrying === v.id) : null;
      const at = carrier || v, inside = E.interior(s, at.x, at.y);
      const obj = this._get('occ:' + v.id, this.mode + 'lying', () => {
        if (!det) return markerPerson();
        const k = new Kit(); occupant(k, look, 'lying'); return k.mesh();
      });
      const p = cellPos(L, s.layout, at.x, at.y, inside);
      if (carrier) { p.x += 0.35; p.z -= 0.5; }
      place('occ:' + v.id, obj, p, { inside, floor: inside ? E.floorOf(s, at.x) : -1 }, 'occupant');
    });

    // Scenery: a family pet waiting with the rescued occupants (not part of the game rules).
    const pet = det && rescued > 0 ? petFor(s.seed) : null;
    if (pet) {
      const obj = this._get('pet', pet.kind + pet.col, () => { const k = new Kit(); (pet.kind === 'dog' ? dog : cat)(k, pet.col); return k.mesh(); });
      obj.rotation.y = 0.4;
      place('pet', obj, new THREE.Vector3(center.x - 1.2 + rescued * 0.9 + 0.1, 0, -2.2), { inside: false, floor: -1 }, 'pet');
    }

    for (const [key, o] of this.objs) if (!seen.has(key)) { this.group.remove(o.obj); disposeObj(o.obj); this.objs.delete(key); }
  }
}
