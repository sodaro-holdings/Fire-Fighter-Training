/*
 * Fireground 3D, stage 1: exterior size-up view.
 * Walk around the outside (sides A to D), read smoke and fire from the openings, see the crews.
 * The view reads the game state and never changes it.
 */
import * as THREE from './vendor/three-r188/three.module.js';
import { buildHouse, cellPos } from './house3d.js?v=20261230g';
import { Particles, emitAll } from './particles3d.js?v=20261230b';
import { People } from './figures3d.js?v=20261230g';

const SIDE_AZ = { A: 0, B: Math.PI / 2, C: Math.PI, D: -Math.PI / 2 };
const CREW_COLOR = { E1: '#d7263d', L1: '#f4c430', E2: '#ff7f11', E3: '#3a86ff' };

export function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch (e) { return false; }
}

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
  sp.scale.set(1.3, 0.65, 1);
  sp.renderOrder = 5;
  return sp;
}

export class SizeUp {
  constructor(canvas, E, opts) {
    opts = opts || {};
    this.E = E;
    this.canvas = canvas;
    this.still = !!opts.still;
    this.quality = opts.quality || 1;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // Phones: cap the pixel ratio at 1.5 to save fill rate and battery.
    const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9db6c9);
    this.scene.fog = new THREE.Fog(0x9db6c9, 45, 110);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
    this.scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x4d5a33, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 1.7);
    sun.position.set(14, 24, -12);
    this.scene.add(sun);

    // Yard and street (street on side A)
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: 0x5d7a3a, roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.position.y = -0.01;
    this.scene.add(grass);
    this.street = new THREE.Mesh(new THREE.PlaneGeometry(140, 6.5), new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 1 }));
    this.street.rotation.x = -Math.PI / 2;
    this.scene.add(this.street);

    this.smoke = new Particles(opts.smokeMax || 2600, 'smoke');
    this.fire = new Particles(opts.fireMax || 900, 'fire');
    this.scene.add(this.smoke.points, this.fire.points);

    this.people = new People(this.scene, E, opts.people);
    this.lastS = null;
    this.house = null;
    this.emitters = [];
    this.wind = { x: 0.35, z: 0.1 };
    this.orbit = { az: 0.35, el: 0.38, r: 26, tAz: 0.35, tEl: 0.38, tR: 26 };
    this.target = new THREE.Vector3();
    this.cut = { cutaway: false, floor: 'all' };
    this.t = 0; this.fps = 60; this.last = 0; this.running = false;
    this._loop = this._loop.bind(this);
    this._bindInput();
    this.resize();
    window.addEventListener('resize', () => { this.resize(); this.renderOnce(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); else if (!this.still) this.start(); });
  }

  _bindInput() {
    const c = this.canvas, o = this.orbit, pts = new Map();
    let pinch = 0;
    const clampEl = v => Math.max(0.06, Math.min(1.35, v));
    c.addEventListener('pointerdown', ev => { c.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); });
    c.addEventListener('pointermove', ev => {
      const p = pts.get(ev.pointerId);
      if (!p) return;
      if (pts.size === 1) {
        o.tAz -= (ev.clientX - p.x) * 0.008;
        o.tEl = clampEl(o.tEl + (ev.clientY - p.y) * 0.006);
      }
      p.x = ev.clientX; p.y = ev.clientY;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) o.tR = Math.max(9, Math.min(70, o.tR * pinch / d));
        pinch = d;
      }
      this._kick();
    });
    const up = ev => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = 0; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', ev => { ev.preventDefault(); o.tR = Math.max(9, Math.min(70, o.tR * (1 + ev.deltaY * 0.001))); this._kick(); }, { passive: false });
    c.addEventListener('keydown', ev => {
      const k = ev.key;
      if (k === 'ArrowLeft') o.tAz += 0.2; else if (k === 'ArrowRight') o.tAz -= 0.2;
      else if (k === 'ArrowUp') o.tEl = clampEl(o.tEl + 0.1); else if (k === 'ArrowDown') o.tEl = clampEl(o.tEl - 0.1);
      else if (k === '+' || k === '=') o.tR = Math.max(9, o.tR * 0.9); else if (k === '-') o.tR = Math.min(70, o.tR * 1.1);
      else return;
      ev.preventDefault(); this._kick();
    });
  }

  // With reduced motion there is no running loop: snap the camera and draw once.
  _kick() {
    if (!this.still) return;
    const o = this.orbit; o.az = o.tAz; o.el = o.tEl; o.r = o.tR;
    this.renderOnce();
  }

  resize() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const px = h * this.renderer.getPixelRatio();
    const cap = Math.max(48, Math.min(128, px * 0.12));
    this.smoke.setScale(px, this.camera.fov, cap);
    this.fire.setScale(px, this.camera.fov, cap * 0.8);
  }

  setSide(sd) {
    const o = this.orbit, goal = SIDE_AZ[sd];
    if (goal === undefined) return;
    // Turn the short way round
    let d = goal - o.tAz;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    o.tAz += d; o.tEl = 0.22; o.tR = Math.max(16, Math.min(30, this.house ? this.house.size * 1.8 : 24));
    this._kick();
  }

  setView(opts) {
    Object.assign(this.cut, opts);
    if (this.house) this.house.setView(this.cut);
    this.crewVis();
    this.renderOnce();
  }

  setQuality(q) { this.quality = q; }

  // Show this game state. Reads only.
  show(s) {
    if (!this.house || this.house.layout !== s.layout) {
      if (this.house) { this.scene.remove(this.house.root); this.house.dispose(); }
      this.house = buildHouse(this.E, s);
      this.scene.add(this.house.root);
      this.house.setView(this.cut);
      this.target.copy(this.house.center);
      this.street.position.set(this.house.center.x, 0, -6.5);
      this.smoke.clear(); this.fire.clear();
      this.orbit.tR = this.orbit.r = this.house.size * 2.1;
    }
    this.emitters = this.house.update(s);
    this.showCrews(s);
    if (this.still) {
      // No animation: let the smoke settle into a fixed picture, then draw once.
      this.smoke.clear(); this.fire.clear();
      for (let i = 0; i < 120; i++) this.step(1 / 30);
      this.renderOnce();
    }
    return this.house.cues(s);
  }

  showCrews(s) {
    this.lastS = s;
    const cut = this.cut;
    this.people.update(s, (kind, o) => !o.inside || (cut.cutaway && (cut.floor === 'all' || o.floor <= +cut.floor)), this.house.center);
  }

  crewVis() { if (this.lastS && this.house) this.showCrews(this.lastS); }

  setPeople(m) { this.people.setMode(m); if (this.lastS) this.show(this.lastS); }

  step(dt) {
    this.t += dt;
    emitAll(this.smoke, this.fire, this.emitters, dt, this.quality);
    this.smoke.step(dt, this.wind.x, this.wind.z);
    this.fire.step(dt, this.wind.x * 0.5, this.wind.z * 0.5);
    if (this.house && !this.still) this.house.animate(this.t);
  }

  _camera(dt) {
    const o = this.orbit, k = this.still ? 1 : Math.min(1, dt * 6);
    o.az += (o.tAz - o.az) * k; o.el += (o.tEl - o.el) * k; o.r += (o.tR - o.r) * k;
    const ce = Math.cos(o.el);
    this.camera.position.set(this.target.x + Math.sin(o.az) * ce * o.r, this.target.y + Math.sin(o.el) * o.r, this.target.z - Math.cos(o.az) * ce * o.r);
    if (this.camera.position.y < 1.2) this.camera.position.y = 1.2;
    this.camera.lookAt(this.target);
  }

  renderOnce() { this._camera(0); this.renderer.render(this.scene, this.camera); }

  start() { if (this.running || this.still) return; this.running = true; this.last = performance.now(); requestAnimationFrame(this._loop); }
  stop() { this.running = false; }

  _loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    this.step(dt);
    this._camera(dt);
    this.renderer.render(this.scene, this.camera);
  }

  stats() {
    const r = this.renderer.info.render;
    return { fps: Math.round(this.fps), drawCalls: r.calls, triangles: r.triangles, smoke: this.smoke.live, fire: this.fire.live,
      webgl2: this.renderer.capabilities.isWebGL2, pixelRatio: this.renderer.getPixelRatio() };
  }
}
