// Частицы, пена, ядра и плавающие предметы. Всё — инстансинг, по одному вызову отрисовки на слой.
import * as T from '../../vendor/three.module.min.js';
import { WAVE_GLSL } from './glsl.js';
import { Geo, rgb, shade } from './geo.js';
import { clamp } from '../core/math.js';

class Layer {
  constructor(max, mat, flat) {
    this.max = max; this.n = 0; this.head = 0; this.list = Array.from({ length: max }, () => ({ life: 0 }));
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(flat ? [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1] : [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex(flat ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4);
    this.aA = new T.InstancedBufferAttribute(this.a, 4).setUsage(T.DynamicDrawUsage); this.bA = new T.InstancedBufferAttribute(this.b, 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute('iA', this.aA); g.setAttribute('iB', this.bA); g.instanceCount = 0; this.g = g;
    this.mesh = new T.Mesh(g, mat); this.mesh.frustumCulled = false;
  }
  add(o) { const p = this.list[this.head]; this.head = (this.head + 1) % this.max; Object.assign(p, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 1, s1: 1, life: 1, t: 0, r: 1, gr: 1, b: 1, a: 1, hot: 0 }, o); return p; }
  step(dt) {
    let n = 0; const { a, b } = this;
    for (const p of this.list) {
      if (p.life <= 0) continue;
      p.t += dt;
      if (p.t >= p.life) { p.life = 0; continue; }
      if (dt) { p.vy -= p.g * dt; const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
      const q = p.t / p.life, j = n * 4, fade = q < 0.12 ? q / 0.12 : 1 - (q - 0.12) / 0.88;
      a[j] = p.x; a[j + 1] = p.y; a[j + 2] = p.z; a[j + 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(q);
      const h = p.hot ? Math.max(0, 1 - q * p.hot) : 0;
      b[j] = p.r + h * 0.9; b[j + 1] = p.gr + h * 0.4; b[j + 2] = p.b; b[j + 3] = p.a * fade; n++;
    }
    this.g.instanceCount = n; this.aA.needsUpdate = this.bA.needsUpdate = true;
    this.aA.clearUpdateRanges(); this.bA.clearUpdateRanges(); this.aA.addUpdateRange(0, n * 4); this.bA.addUpdateRange(0, n * 4);
  }
}

export class FX {
  constructor(scene, waveU, quality) {
    this.q = quality; this.light = { value: new T.Color(1, 1, 1) };
    const foamMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...waveU.u, uLight: this.light },
      vertexShader: `attribute vec4 iA, iB; varying vec2 vQ, vW; varying vec4 vC; ${WAVE_GLSL}
        void main() { vQ = position.xz; vC = iB; vec2 w = iA.xz + position.xz * iA.w, d; vW = w; float h = waveAt(w - uFocus, d) * shoalOf(groundAt(w));
        gl_Position = projectionMatrix * viewMatrix * vec4(w.x, h + 0.12, w.y, 1.0); }`,
      fragmentShader: `uniform vec3 uLight; varying vec2 vQ, vW; varying vec4 vC;
        float h21(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        // Пена не бледнеет кругом, а рвётся на хлопья
        void main() { float r = length(vQ); if (r > 1.0) discard; float n = vn(vW * 1.15) * 0.65 + vn(vW * 2.7) * 0.35, m = (1.0 - r * r) * vC.a * 1.9; float a = smoothstep(n - 0.06, n + 0.3, m) * min(1.0, vC.a * 1.5) * 0.9; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb * uLight, a);
        #include <colorspace_fragment>
      }`,
    });
    const puffMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uLight: this.light },
      vertexShader: 'attribute vec4 iA, iB; varying vec2 vQ; varying vec4 vC; void main() { vQ = position.xy; vC = iB; vec4 m = viewMatrix * vec4(iA.xyz, 1.0); m.xy += position.xy * iA.w; gl_Position = projectionMatrix * m; }',
      fragmentShader: `uniform vec3 uLight; varying vec2 vQ; varying vec4 vC; void main() { float r = length(vQ); if (r > 1.0) discard; float s = 0.8 + 0.2 * smoothstep(-0.6, 0.6, vQ.y + vQ.x * 0.4); vec3 L = mix(uLight, vec3(1.0), clamp(vC.r - 1.0, 0.0, 1.0)); gl_FragColor = vec4(vC.rgb * s * L, vC.a * smoothstep(1.0, 0.8, r));
        #include <colorspace_fragment>
      }`,
    });
    this.foam = new Layer(quality > 0 ? 900 : 480, foamMat, true); this.puff = new Layer(quality > 0 ? 900 : 480, puffMat, false);
    this.foam.mesh.renderOrder = 1; this.puff.mesh.renderOrder = 3;
    scene.add(this.foam.mesh, this.puff.mesh);
    const lam = new T.MeshLambertMaterial({ vertexColors: true });
    const inst = (geo, n, mat = lam) => { const m = new T.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; scene.add(m); return m; };
    this.balls = inst(new T.IcosahedronGeometry(0.5, 0), 420, new T.MeshBasicMaterial({ color: '#1b1917' }));
    const barrel = new Geo(); barrel.rod([-1, 0, 0], [1, 0, 0], 0.72, 0.72, 8, rgb('#a5713f')); barrel.rod([-0.6, 0, 0], [-0.4, 0, 0], 0.8, 0.8, 8, rgb('#4b4640')); barrel.rod([0.4, 0, 0], [0.6, 0, 0], 0.8, 0.8, 8, rgb('#4b4640'));
    const chest = new Geo(); chest.box(0, 0.1, 0, 2.2, 1.3, 1.4, rgb('#8a5a30'), rgb('#9c6a3a')); chest.box(0, 0.2, 0, 0.5, 1.5, 1.5, rgb('#f0c445'));
    const keg = new Geo(); keg.rod([0, -0.8, 0], [0, 0.9, 0], 0.9, 0.9, 8, rgb('#b8322a')); keg.rod([0, 0.9, 0], [0, 1.5, 0], 0.1, 0.1, 4, rgb('#ffe08a'));
    this.barrels = inst(barrel.build(), 48); this.chests = inst(chest.build(), 24); this.kegs = inst(keg.build(), 24);
    const buoy = new Geo(); buoy.rod([0, -1, 0], [0, 1, 0], 2, 1.6, 8, rgb('#d8382d')); buoy.rod([0, 1, 0], [0, 6, 0], 0.9, 0.2, 6, rgb('#f4ead2')); buoy.box(0, 6.4, 0, 1, 1, 1, rgb('#ffcf4d'));
    this.buoys = inst(buoy.build(), 6);
    const raft = new Geo(); raft.box(0, 0.2, 0, 6, 0.6, 4, rgb('#8d6a44')); raft.rod([0, 0.4, 0], [0, 5.5, 0], 0.16, 0.1, 5, rgb('#7b5837')); raft.quad([0, 5.3, 0.05], [2.6, 4.9, 0.05], [2.6, 3.6, 0.05], [0, 3.9, 0.05], rgb('#fff3d4')); raft.quad([2.6, 4.9, 0], [0, 5.3, 0], [0, 3.9, 0], [2.6, 3.6, 0], rgb('#fff3d4'));
    this.rafts = inst(raft.build(), 4);
    const cross = new Geo(); for (const a of [0.785, -0.785]) { cross.at(0, 0, 0, a); cross.box(0, 0.2, 0, 1.6, 0.4, 9, rgb('#d8382d')); } cross.reset();
    this.crosses = inst(cross.build(), 4);
    this.o = new T.Object3D(); this.wakeT = new Map(); this.flashes = [];
    this.rain = this.#rain(scene);
  }
  #rain(scene) {
    const n = this.q > 0 ? 420 : 200, p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1, y = Math.random(), z = Math.random() * 2 - 1; p.set([x, y, z, x, y, z], i * 6); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
    const e = new Float32Array(n * 2); for (let i = 0; i < n; i++) e[i * 2 + 1] = 1; g.setAttribute('e', new T.BufferAttribute(e, 1));
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uC: { value: new T.Vector3() }, uA: { value: 0 }, uW: { value: new T.Vector2() }, uR: { value: 90 } },
      vertexShader: 'attribute float e; uniform float uT, uR; uniform vec3 uC; uniform vec2 uW; void main() { vec3 p = position; p.y = fract(p.y - uT * 1.9); vec3 w = vec3(p.x * uR, p.y * 60.0, p.z * uR) + uC; w.xz -= uW * p.y * 14.0; w += vec3(uW.x * 0.6, -3.2, uW.y * 0.6) * e; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
      fragmentShader: 'uniform float uA; void main() { gl_FragColor = vec4(0.82, 0.9, 0.95, uA); }' });
    const l = new T.LineSegments(g, m); l.frustumCulled = false; l.visible = false; l.renderOrder = 5; scene.add(l); return l;
  }

  // ————— Эффекты по событиям симуляции —————
  muzzle(x, y, z, o) {
    const k = 0.7 + o.cal * 0.03, n = this.q > 0 ? 4 : 2;
    this.puff.add({ x, y, z, s0: 0.6 * k, s1: 1.9 * k, life: 0.11, r: 2.6, gr: 1.9, b: 0.8, vx: o.dx * 8, vz: o.dz * 8 });
    for (let i = 0; i < n; i++) { const v = 5 + i * 5; this.puff.add({ x, y, z, vx: o.dx * v + (Math.random() - 0.5) * 3 + (o.s.vx || 0) * 0.5, vy: 0.6 + Math.random(), vz: o.dz * v + (Math.random() - 0.5) * 3 + (o.s.vz || 0) * 0.5, drag: 2.4, s0: 0.5 * k, s1: (1.9 + Math.random()) * k, life: 1.1 + Math.random() * 1.1, r: 0.93, gr: 0.92, b: 0.88, a: 0.72, hot: 7 }); }
  }
  splash(x, y, z, k = 1) {
    this.foam.add({ x, z, s0: 0.5, s1: 2.6 * k, life: 1.3, a: 0.75 });
    const n = this.q > 0 ? 7 : 4;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.random() * 1.6; this.puff.add({ x, y, z, vx: Math.sin(a) * r, vz: Math.cos(a) * r, vy: (5 + Math.random() * 6) * Math.sqrt(k), g: 15, s0: 0.32, s1: 0.75, life: 0.85, r: 0.96, gr: 0.99, b: 1, a: 0.85 }); }
  }
  hit(x, y, z, o) {
    const wood = o.zone !== 'sail', n = wood ? (this.q > 0 ? 7 : 4) : 3;
    if (wood) this.puff.add({ x, y, z, s0: 0.5, s1: 1.7, life: 0.35, r: 1.9, gr: 1.3, b: 0.6, a: 0.9 });
    for (let i = 0; i < n; i++) this.puff.add({ x, y, z, vx: (Math.random() - 0.5) * 13, vy: 3 + Math.random() * 7, vz: (Math.random() - 0.5) * 13, g: 16, s0: 0.3, s1: 0.16, life: 0.9, ...(wood ? { r: 0.55, gr: 0.38, b: 0.22 } : { r: 0.95, gr: 0.9, b: 0.8 }) });
    if (wood) this.puff.add({ x, y, z, vy: 1.4, drag: 1, s0: 0.7, s1: 2, life: 0.9, r: 0.6, gr: 0.56, b: 0.52, a: 0.5 });
  }
  dust(x, y, z) { for (let i = 0; i < 5; i++) this.puff.add({ x, y, z, vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 6, g: 8, s0: 0.5, s1: 1.4, life: 0.8, r: 0.85, gr: 0.75, b: 0.55, a: 0.8 }); }
  explosion(x, y, z, r) {
    const k = r / 14;
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, v = 4 + Math.random() * 15 * k; this.puff.add({ x, y: y + 1, z, vx: Math.sin(a) * v, vy: 3 + Math.random() * 12 * k, vz: Math.cos(a) * v, drag: 2, s0: 1.5 * k, s1: 4.4 * k, life: 0.7 + Math.random() * 1.1, r: 0.34, gr: 0.3, b: 0.28, hot: 2.2, a: 0.95 }); }
    for (let i = 0; i < 12; i++) this.puff.add({ x, y: y + 1, z, vx: (Math.random() - 0.5) * 34 * k, vy: 8 + Math.random() * 16, vz: (Math.random() - 0.5) * 34 * k, g: 19, s0: 0.45, s1: 0.2, life: 1.5, r: 0.4, gr: 0.28, b: 0.18 });
    this.foam.add({ x, z, s0: 2, s1: r, life: 1.8, a: 0.7 });
  }
  pickup(x, y, z) { for (let i = 0; i < 8; i++) this.puff.add({ x, y: y + 1, z, vx: (Math.random() - 0.5) * 6, vy: 5 + Math.random() * 5, vz: (Math.random() - 0.5) * 6, g: 9, s0: 0.35, s1: 0.1, life: 0.8, r: 1.5, gr: 1.25, b: 0.5 }); }

  // ————— Покадровое обновление —————
  ship(s, v, dt, near) {
    // Кильватерный след: пена с носа двумя усами и полоса за кормой
    const sp = Math.hypot(s.vx, s.vz), L = s.cls.L, B = s.cls.B;
    if (near && dt) {
      let t = (this.wakeT.get(s.id) || 0) + dt * sp;
      const every = Math.max(1.5, L * 0.055) * (this.q > 0 ? 1 : 1.5), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      if (t > every) {
        t = Math.min(t - every, every);
        if (sp > 2 && s.state !== 'sinking') {
          const k = clamp(sp / 14, 0.25, 1.1);
          for (const q of [1, -1]) this.foam.add({ x: v.x + fx * L * 0.4 + fz * q * B * 0.28, z: v.z + fz * L * 0.4 - fx * q * B * 0.28, vx: fz * q * 2.5 * k + s.vx * 0.12, vz: -fx * q * 2.5 * k + s.vz * 0.12, s0: 0.6 + B * 0.08, s1: 1.2 + B * 0.26, life: 1.5 + L * 0.02, a: 0.6 * k });
          this.foam.add({ x: v.x - fx * L * 0.47 + (Math.random() - 0.5) * B * 0.3, z: v.z - fz * L * 0.47 + (Math.random() - 0.5) * B * 0.3, s0: B * 0.3, s1: 0.6 + B * 0.62, life: 3.4 + L * 0.04, a: 0.62 * k });
          if (s.bowDip > s.cls.H * 0.32 && sp > 6 && Math.random() < 0.7) for (let i = 0; i < 4; i++) this.puff.add({ x: v.x + fx * L * 0.5, y: v.y + 1, z: v.z + fz * L * 0.5, vx: s.vx * 0.5 + (Math.random() - 0.5) * 6, vy: 3 + Math.random() * 4, vz: s.vz * 0.5 + (Math.random() - 0.5) * 6, g: 14, s0: 0.4, s1: 0.9, life: 0.7, r: 0.96, gr: 0.99, b: 1, a: 0.7 });
        }
      }
      this.wakeT.set(s.id, t);
      if (s.fire > 0 && Math.random() < dt * 26) { const a = (Math.random() - 0.5) * L * 0.6; this.puff.add({ x: v.x + fx * a, y: v.y + s.cls.H + Math.random() * 3, z: v.z + fz * a, vx: 0, vy: 4 + Math.random() * 3, s0: 0.9, s1: 2.1, life: 0.9, r: 1.3, gr: 0.6, b: 0.2, hot: 1, a: 0.85 }); if (Math.random() < 0.5) this.puff.add({ x: v.x + fx * a, y: v.y + s.cls.H + 4, z: v.z + fz * a, vy: 5, vx: Math.random() * 2, s0: 1, s1: 3.6, life: 1.9, r: 0.2, gr: 0.19, b: 0.19, a: 0.55 }); }
      const hp = s.hull / s.stats.hull;
      if (hp < 0.4 && s.state !== 'sinking' && Math.random() < dt * 7 * (0.5 - hp) * 2) this.puff.add({ x: v.x, y: v.y + s.cls.H, z: v.z, vy: 3.4, s0: 0.9, s1: 3, life: 1.9, r: 0.3, gr: 0.29, b: 0.28, a: 0.45 });
      if (s.state === 'sinking' && Math.random() < dt * 20) { const a = (Math.random() - 0.5) * L; this.foam.add({ x: v.x + fx * a, z: v.z + fz * a, s0: 0.6, s1: B * 0.5, life: 1.8, a: 0.7 }); }
    }
  }
  sync(g, dt, camT, warpDt) {
    const o = this.o, set = (m, i) => { o.updateMatrix(); m.setMatrixAt(i, o.matrix); };
    let n = 0;
    for (const b of g.combat.balls) { if (n >= 420) break; const k = g.acc; o.position.set(b.x + b.vx * k, b.y + b.vy * k, b.z + b.vz * k); o.scale.setScalar(b.ammo === 'grape' ? 0.6 : 1); o.rotation.set(0, 0, 0); set(this.balls, n++); if (b.ammo === 'fire' && Math.random() < 0.5) this.puff.add({ x: b.x, y: b.y, z: b.z, s0: 0.5, s1: 0.2, life: 0.3, r: 1.8, gr: 0.9, b: 0.3 }); }
    this.#flush(this.balls, n);
    let nb = 0, nc = 0, nr = 0; const t = g.env.time; o.scale.setScalar(1);
    for (const f of g.floats) {
      o.position.set(f.x, f.y + 0.2, f.z); o.rotation.set(Math.sin(t * 1.3 + f.x) * 0.25, f.x + t * 0.1, Math.cos(t * 1.1 + f.z) * 0.25);
      const fade = f.type === 'loot' ? clamp((f.life - f.t) / 4, 0, 1) : 1; o.scale.setScalar(1.25 * fade * Math.min(1, f.t * 3 + 0.01));
      if (f.type === 'event') { if (nr < 4) set(this.rafts, nr++); } else if (f.gold || f.item) { if (nc < 24) set(this.chests, nc++); } else if (nb < 48) set(this.barrels, nb++);
    }
    this.#flush(this.barrels, nb); this.#flush(this.chests, nc); this.#flush(this.rafts, nr);
    let nk = 0; o.scale.setScalar(1);
    for (const k of g.combat.kegs) { if (nk >= 24) break; o.position.set(k.x, (k.y || 0) + 0.2, k.z); o.rotation.set(Math.sin(t * 2) * 0.2, 0, Math.cos(t * 1.7) * 0.2); set(this.kegs, nk++); }
    this.#flush(this.kegs, nk);
    let nu = 0; const buoy = (x, z) => { if (nu >= 6) return; o.position.set(x, g.waves.height(x, z), z); o.rotation.set(Math.sin(t) * 0.15, 0, Math.cos(t * 0.8) * 0.15); o.scale.setScalar(1); set(this.buoys, nu++); };
    const tut = g.quests.tut; if (tut && tut.step === 'buoy') buoy(tut.x, tut.z);
    for (const q of g.profile.contracts) if (q.type === 'survey') for (const p of q.pts) if (!p.ok) buoy(p.x, p.z);
    this.#flush(this.buoys, nu);
    let nx = 0; for (const m of g.profile.maps) { const i = g.world.islands[m.island], d = Math.hypot(i.x - m.x, i.z - m.z) || 1, x = m.x + ((i.x - m.x) / d) * 30, z = m.z + ((i.z - m.z) / d) * 30; o.position.set(x, Math.max(1.6, g.world.height(x, z)) + 0.4, z); o.rotation.set(0, 0, 0); o.scale.setScalar(1); set(this.crosses, nx++); }
    this.#flush(this.crosses, nx);
    this.foam.step(warpDt); this.puff.step(warpDt);
    const r = this.rain, k = clamp((g.env.storm - 0.15) * 1.6, 0, 1); r.visible = k > 0.02;
    if (r.visible) { const u = r.material.uniforms; u.uT.value = t; u.uC.value.set(camT.x, 0, camT.z); u.uA.value = k * 0.42; u.uW.value.set(g.env.wx, g.env.wz); }
  }
  #flush(m, n) { m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true; }
  forget(s) { this.wakeT.delete(s.id); }
}
