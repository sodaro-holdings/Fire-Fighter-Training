/*
 * Fireground 3D: cheap smoke and fire for phones.
 * One THREE.Points draw call per kind (smoke: normal blending, fire: additive), a fixed pool,
 * and a point-size cap so a plume next to the camera can't fill the screen.
 * Randomness here is for looks only. The game engine never sees it, so seeds still replay exactly.
 */
import * as THREE from './vendor/three-r188/three.module.js';

const VS = `
attribute vec3 aColor;
attribute float aAlpha;
attribute float aSize;
uniform float uScale;
uniform float uMax;
varying vec3 vC;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), uMax);
  vC = aColor;
  vA = aAlpha;
}`;

const FS_SMOKE = `
varying vec3 vC;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = vA * (1.0 - smoothstep(0.25, 1.0, d));
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC, a);
}`;

const FS_FIRE = `
varying vec3 vC;
varying float vA;
void main() {
  float d = clamp(length(gl_PointCoord - 0.5) * 2.0, 0.0, 1.0);
  float a = vA * pow(1.0 - d, 2.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC * a, a);
}`;

export class Particles {
  constructor(max, kind) {
    this.max = max;
    this.kind = kind;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.buoy = new Float32Array(max);
    this.next = 0;
    this.live = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e4);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: kind === 'fire' ? FS_FIRE : FS_SMOKE,
      uniforms: { uScale: { value: 300 }, uMax: { value: 96 } },
      transparent: true,
      depthWrite: false,
      blending: kind === 'fire' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = kind === 'fire' ? 3 : 2;
  }

  // Screen-size factor: call after a resize. Cap in pixels keeps fill rate down on phones.
  setScale(heightPx, fovDeg, capPx) {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    this.material.uniforms.uMax.value = capPx;
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, a, size, life, grow, buoy) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.a0[i] = a; this.alpha[i] = 0; this.size[i] = size;
    this.life[i] = 0; this.span[i] = life; this.grow[i] = grow; this.buoy[i] = buoy;
  }

  clear() {
    this.alpha.fill(0); this.span.fill(0); this.live = 0;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }

  step(dt, windX, windZ) {
    const drag = Math.pow(0.55, dt);
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      const span = this.span[i];
      if (span <= 0) continue;
      const t = (this.life[i] += dt);
      if (t >= span) { this.span[i] = 0; this.alpha[i] = 0; continue; }
      live++;
      const i3 = i * 3;
      this.vel[i3] = this.vel[i3] * drag + windX * (1 - drag);
      this.vel[i3 + 1] = this.vel[i3 + 1] * drag + this.buoy[i] * dt;
      this.vel[i3 + 2] = this.vel[i3 + 2] * drag + windZ * (1 - drag);
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const u = t / span;
      const fade = u < 0.15 ? u / 0.15 : u > 0.6 ? Math.max(0, 1 - (u - 0.6) / 0.4) : 1;
      this.alpha[i] = this.a0[i] * fade;
    }
    this.live = live;
    const at = this.geometry.attributes;
    at.position.needsUpdate = true; at.aAlpha.needsUpdate = true; at.aSize.needsUpdate = true; at.aColor.needsUpdate = true;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}

// Emitters are plain objects made from the game state by house3d.js:
// { kind: 'smoke'|'fire'|'steam', pos: Vector3, normal: Vector3, width, rate, grey, speed, alpha, size }
export function emitAll(smoke, fire, emitters, dt, quality) {
  for (const em of emitters) {
    em.acc = (em.acc || 0) + em.rate * quality * dt;
    let n = Math.floor(em.acc);
    em.acc -= n;
    while (n-- > 0) {
      const j = (Math.random() - 0.5) * em.width;
      // Spread across the opening, along the wall (the normal turned 90 degrees).
      const tx = -em.normal.z, tz = em.normal.x;
      const x = em.pos.x + tx * j, y = em.pos.y + (Math.random() - 0.5) * 0.25, z = em.pos.z + tz * j;
      const sp = em.speed * (0.65 + Math.random() * 0.7);
      if (em.kind === 'fire') {
        const heat = 0.75 + Math.random() * 0.25;
        fire.spawn(x, y, z,
          em.normal.x * sp * 0.6 + (Math.random() - 0.5) * 0.3, 0.6 + Math.random() * 0.8, em.normal.z * sp * 0.6 + (Math.random() - 0.5) * 0.3,
          1.0 * heat, 0.42 * heat + Math.random() * 0.12, 0.08, em.alpha, em.size * (0.7 + Math.random() * 0.6), 0.45 + Math.random() * 0.4, -0.4, 2.2);
      } else {
        const g = Math.max(0, Math.min(1, em.grey + (Math.random() - 0.5) * 0.06));
        const warm = em.kind === 'steam' ? 0.02 : 0;
        smoke.spawn(x, y, z,
          em.normal.x * sp + (Math.random() - 0.5) * 0.25, 0.2 + Math.random() * 0.3 * sp, em.normal.z * sp + (Math.random() - 0.5) * 0.25,
          g + warm, g, g - warm, em.alpha, em.size * (0.8 + Math.random() * 0.5), em.kind === 'steam' ? 1.2 : 3.2 + Math.random() * 2.2,
          em.kind === 'steam' ? 0.5 : 0.9 + em.speed * 0.35, em.kind === 'steam' ? 0.6 : 0.35 + em.speed * 0.25);
      }
    }
  }
}
