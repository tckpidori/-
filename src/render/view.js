// Сцена, камера «три четверти», свет, синхронизация с симуляцией.
import * as T from '../../vendor/three.module.min.js';
import { WaveUniforms, WAVE_GLSL } from './glsl.js';
import { Water } from './water.js';
import { Terrain } from './terrain.js';
import { FX } from './fx.js';
import { createShipView } from './ship-models.js';
import { clamp, clamp01, damp, lerp, lerpAngle, smoothstep } from '../core/math.js';

const PITCH = (50 * Math.PI) / 180;
const SINP = Math.sin(PITCH), COSP = Math.cos(PITCH);

export class View {
  constructor(canvas, game, { quality = 1 } = {}) {
    this.g = game; this.quality = quality; this.canvas = canvas;
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: quality > 0, powerPreference: 'high-performance' }));
    r.setClearColor('#0f4a5c');
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(30, 1, 10, 1400);
    this.zoom = 1; this.zoomAuto = 1; this.target = new T.Vector3(); this.shakeK = 0; this.time = 0; this.snap = true;
    this.hemi = new T.HemisphereLight('#cfe9ff', '#8d8a66', 1.5); this.sun = new T.DirectionalLight('#fff2d6', 2.1);
    if (quality > 1) { r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); const c = this.sun.shadow.camera; c.left = c.bottom = -130; c.right = c.top = 130; c.far = 500; this.sun.shadow.bias = -0.0012; this.sun.shadow.normalBias = 0.6; }
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.waveU = new WaveUniforms(game.world);
    this.water = new Water(this.waveU, quality); this.scene.add(this.water.mesh);
    this.terrain = new Terrain(game.world, this.scene);
    this.fx = new FX(this.scene, this.waveU, quality);
    this.views = new Map(); this.#shadows();
    this.dpr = Math.min(window.devicePixelRatio || 1, quality > 0 ? 2 : 1.35); this.scaleK = 1; this.slow = 0;
    this._v = new T.Vector3(); this._ray = new T.Raycaster(); this._plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    this.resize();
    const on = (e, f) => game.on(e, f);
    on('muzzle', (x, y, z, o) => this.fx.muzzle(x, y, z, o));
    on('splash', (x, y, z, k) => this.fx.splash(x, y, z, k));
    on('hit', (x, y, z, o) => { this.fx.hit(x, y, z, o); if (o.s === game.player) this.shake(Math.min(0.55, 0.1 + o.dmg * 0.006)); });
    on('dust', (x, y, z) => this.fx.dust(x, y, z));
    on('explosion', (x, y, z, r0) => { this.fx.explosion(x, y, z, r0); this.shake(1.1 * clamp01(1 - this.target.distanceTo(this._v.set(x, 0, z)) / 190)); });
    on('broadside', (s, side, n) => { if (s === game.player) this.shake(0.2 + n * 0.022); });
    on('crash', (x, z, v, a, b) => { if (a.squad || b.squad) this.shake(Math.min(1, v * 0.09)); this.fx.dust(x, 1.5, z); });
    on('ground', (s, v) => { if (s === game.player) this.shake(Math.min(0.9, v * 0.07)); });
    on('pickup', (f) => this.fx.pickup(f.x, f.y, f.z));
    on('despawn', (s) => this.#drop(s));
    on('start', () => { for (const s of [...this.views.keys()]) this.#drop(s); this.snap = true; });
    on('defeat', () => { this.snap = true; }); on('battleStart', () => { this.snap = true; this.zoom = 1; this.shakeK = 0; });
  }
  #drop(s) { const v = this.views.get(s); if (v) { this.scene.remove(v.root); v.dispose(); this.views.delete(s); this.fx.forget(s); } }
  // Мягкие тени-пятна под корпусами: дёшево и хорошо «сажает» корабль на воду
  #shadows() {
    const g = new T.InstancedBufferGeometry(), p = [], ix = [], X = 4, Z = 10, max = 32;
    for (let j = 0; j <= Z; j++) for (let i = 0; i <= X; i++) p.push((i / X) * 2 - 1, 0, (j / Z) * 2 - 1);
    for (let j = 0; j < Z; j++) for (let i = 0; i < X; i++) { const a = j * (X + 1) + i; ix.push(a, a + X + 1, a + 1, a + 1, a + X + 1, a + X + 2); }
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.shA = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.shB = new T.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    g.setAttribute('iA', this.shA); g.setAttribute('iB', this.shB); g.instanceCount = 0;
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.waveU.u, vertexShader: `attribute vec4 iA; attribute vec2 iB; varying vec2 q; varying float a; ${WAVE_GLSL}
      void main() { q = position.xz; a = iA.w; vec2 l = position.xz * iB; float c = cos(iA.z), s = sin(iA.z); vec2 w = iA.xy + vec2(l.x * c + l.y * s, -l.x * s + l.y * c), d; float h = waveAt(w - uFocus, d) * shoalOf(groundAt(w)); gl_Position = projectionMatrix * viewMatrix * vec4(w.x, h + 0.08, w.y, 1.0); }`,
      fragmentShader: 'varying vec2 q; varying float a; void main() { float r = length(q * q); gl_FragColor = vec4(0.01, 0.1, 0.15, a * smoothstep(1.0, 0.3, r)); }' });
    this.sh = new T.Mesh(g, m); this.sh.frustumCulled = false; this.sh.renderOrder = 0; this.scene.add(this.sh);
  }
  shake(k) { if (!this.noShake) this.shakeK = Math.min(1.4, this.shakeK + k); }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h; this.r.setPixelRatio(this.dpr * this.scaleK); this.r.setSize(w, h, false);
    const a = w / h; this.cam.aspect = a; this.cam.fov = a < 1 ? 36 : 29; this.cam.updateProjectionMatrix();
    const tv = Math.tan((this.cam.fov * Math.PI) / 360), th = tv * a;
    this.baseDist = Math.max(78 / (2 * tv), (a < 1 ? 80 : 132) / (2 * th));
    // Доля высоты кадра, свободная от плашек сверху и кнопок снизу: корабли держим в ней. На низком экране камере разрешено отъехать дальше
    this.zoomMax = h < 520 ? 2.4 : 2.1; this.setTop(this.topPx);
  }
  // Высота, занятая верхними плашками (её сообщает HUD): корабли держим ниже
  setTop(px) {
    const narrow = this.w < 620; this.topPx = px || 0;
    this.safeT = clamp(1 - (2 * Math.max(this.topPx, narrow ? 190 : 106)) / this.h, 0.3, 0.8); this.safeB = clamp(1 - (2 * (narrow ? 200 : 60)) / this.h, 0.3, 0.8);
  }
  // Держим кадр: если устройство не тянет, снижаем разрешение
  adapt(dt) {
    if (dt > 0.2) return;
    this.slow = this.slow * 0.97 + (dt > 0.03 ? 1 : 0) * 0.03;
    this.fastT = dt < 0.0185 ? (this.fastT || 0) + dt : 0;
    if (this.slow > 0.6 && this.scaleK > 0.55) { this.scaleK = Math.max(0.55, this.scaleK - 0.15); this.slow = 0; this.resize(); }
    else if (this.fastT > 14 && this.scaleK < 1) { this.scaleK = Math.min(1, this.scaleK + 0.1); this.fastT = 0; this.resize(); }
  }
  project(x, y, z, out) {
    const v = this._v.set(x, y, z).project(this.cam);
    out.x = (v.x * 0.5 + 0.5) * this.w; out.y = (-v.y * 0.5 + 0.5) * this.h; out.behind = v.z > 1; return out;
  }
  // Точка воды под пальцем
  pick(px, py) {
    this._ray.setFromCamera({ x: (px / this.w) * 2 - 1, y: -(py / this.h) * 2 + 1 }, this.cam);
    const p = this._ray.ray.intersectPlane(this._plane, new T.Vector3()); return p;
  }
  render(dt, alpha, simDt) {
    const g = this.g, pl = g.player;
    if (!pl) return;
    this.time += simDt;
    const ip = (s, o) => { o.x = lerp(s.px, s.x, alpha); o.y = lerp(s.py, s.y, alpha); o.z = lerp(s.pz, s.z, alpha); return o; };
    // — Камера —
    const P = ip(pl, this._pp || (this._pp = {})), T0 = this.target, t = g.target;
    let tx = P.x + pl.vx * 0.9, tz = P.z + pl.vz * 0.9, zA = 1 + clamp((pl.cls.L - 18) / 75, 0, 0.55);
    // Сдавшийся тоже остаётся в кадре: к нему ещё идти за призом
    if (t && (t.state === 'surrendered' || ((t.state === 'ok' || t.hp > 0) && (g.inCombat || t.role === 'dummy')))) {
      // Держим в кадре оба корабля. Ближняя к камере половина кадра вмещает меньше моря, чем дальняя,
      // поэтому центр кадра сдвигаем к тому из двоих, кто южнее: иначе цель «под нами» уходит за нижний край
      const dx = t.x - P.x, dz = t.z - P.z, az = Math.abs(dz), d = Math.hypot(dx, dz), near = clamp01(1 - (d - 150) / 60), tv = Math.tan((this.cam.fov * Math.PI) / 360), pad = pl.cls.L * 0.5 + 9;
      const aB = SINP / (this.safeB * tv) + COSP, aT = SINP / (this.safeT * tv) - COSP; // метров отъезда камеры на метр моря к югу и к северу от центра кадра
      const kS = clamp((az * aB + pad * (aB - aT)) / (Math.max(1, az) * (aB + aT)), 0.3, 0.7), kz = (dz > 0 ? kS : 1 - kS) * near, kx = 0.5 * near;
      const south = (dz > 0 ? 1 - kz : kz) * az, north = az - south;
      const need = Math.max((south + pad) * aB, (north + pad) * aT, (Math.abs(dx) * (1 - kx) + pad) / (0.9 * tv * this.cam.aspect) + south * COSP) / (this.baseDist * this.zoom);
      tx += dx * kx; tz += dz * kz; zA = Math.max(zA, lerp(zA, clamp(need, zA, this.zoomMax), near));
    }
    else if (!g.inCombat) zA *= 1 + 0.1 * clamp01(pl.speed / 14);
    const S = this.snap; this.snap = false;
    T0.x = S ? tx : damp(T0.x, tx, 2.6, dt); T0.z = S ? tz : damp(T0.z, tz, 2.6, dt); this.zoomAuto = S ? zA : damp(this.zoomAuto, zA, 1.4, dt);
    const D = (this.dist = this.baseDist * this.zoom * this.zoomAuto);
    this.shakeK = Math.max(0, this.shakeK - dt * 2.4); const k2 = this.shakeK * this.shakeK * 1.9, q = this.time * 1;
    const sx = (Math.sin(q * 71) + Math.sin(q * 113)) * k2, sy = (Math.sin(q * 89 + 2) + Math.sin(q * 131)) * k2;
    this.cam.position.set(T0.x + sx, Math.sin(PITCH) * D + sy, T0.z + Math.cos(PITCH) * D); this.cam.lookAt(T0.x + sx * 0.6, 0, T0.z); this.cam.updateMatrixWorld();

    // — Свет —
    const e = g.env, day = e.daylight, st = e.storm, c = e.clock, warm = clamp01(1 - Math.abs(c - 0.25) * 11) + clamp01(1 - Math.abs(c - 0.78) * 11);
    const ang = clamp((c - 0.22) / 0.58, 0, 1) * Math.PI, sd = this._sd || (this._sd = new T.Vector3()); sd.set(-Math.cos(ang) * 0.8, 0.5 + Math.sin(ang) * 0.75, 0.42).normalize();
    this.sun.position.copy(sd).multiplyScalar(240).add(T0); this.sun.target.position.copy(T0); this.sun.target.updateMatrixWorld();
    const sc = this.sun.color, hc = this.hemi.color; sc.setRGB(lerp(0.5, 1, day) + warm * 0.1, lerp(0.64, 0.95, day) - warm * 0.16, lerp(1, 0.84, day) - warm * 0.34); hc.setRGB(lerp(0.44, 0.84, day), lerp(0.56, 0.93, day), lerp(0.88, 1, day));
    const sI = lerp(0.95, 2.15, day) * (1 - 0.55 * st) * (1 - 0.3 * e.fog), hI = lerp(1.2, 1.55, day) * (1 - 0.3 * st); // ночь лунная, а не чёрная: паруса должны читаться
    this.flash = Math.max(0, (this.flash || 0) - dt * 3.2); if (st > 0.45 && Math.random() < simDt * 0.11 * st) { this.flash = 1; g.emit('thunder'); }
    this.sun.intensity = sI; this.hemi.intensity = hI + this.flash * 2.2;
    const wu = this.water.u; wu.uSun.value.copy(sd); wu.uSunC.value.copy(sc).multiplyScalar(sI * 0.42); wu.uAmb.value.copy(hc).multiplyScalar(hI * 0.38 + this.flash * 0.5);
    this.fx.light.value.setRGB(lerp(0.42, 1, day) * (1 - st * 0.25), lerp(0.5, 1, day) * (1 - st * 0.2), lerp(0.66, 1, day) * (1 - st * 0.14));

    // — Мир —
    this.waveU.sync(g.waves, this.time); this.water.sync(this.cam, T0, D, e, g.waves); this.terrain.sync(T0.x, T0.z);
    let n = 0; const o = this._p2 || (this._p2 = {}), A = this.shA.array, B = this.shB.array;
    for (const s of g.ships) {
      let v = this.views.get(s);
      const far = Math.hypot(s.x - T0.x, s.z - T0.z);
      if (!v) { if (far > 420) continue; v = createShipView(s); this.views.set(s, v); this.scene.add(v.root); }
      v.root.visible = far < D * 1.15 + 60;
      if (!v.root.visible) continue;
      ip(s, o); v.root.position.set(o.x, o.y, o.z); v.root.rotation.set(-lerp(s.ppitch, s.pitch, alpha), lerpAngle(s.pyaw, s.yaw, alpha), lerp(s.proll, s.roll, alpha));
      v.sync(e, this.time, simDt); this.fx.ship(s, o, simDt, far < D * 0.95);
      if (n < 32) { A[n * 4] = o.x - sd.x * 1.6; A[n * 4 + 1] = o.z - sd.z * 1.6; A[n * 4 + 2] = v.root.rotation.y; A[n * 4 + 3] = 0.5 * (s.state === 'sinking' ? Math.max(0, 1 - s.sinkT / 6) : 1); B[n * 2] = s.cls.B * 1.05; B[n * 2 + 1] = s.cls.L * 0.62; n++; }
    }
    this.sh.geometry.instanceCount = n; this.shA.needsUpdate = this.shB.needsUpdate = true;
    this.fx.sync(g, dt, T0, simDt);
    this.r.render(this.scene, this.cam);
  }
}
export { smoothstep };
