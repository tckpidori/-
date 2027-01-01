// Вода: сетка вокруг камеры, смещённая той же волновой функцией, что и плавучесть кораблей.
import * as T from '../../vendor/three.module.min.js';
import { WAVE_GLSL } from './glsl.js';

export class Water {
  constructor(waveU, quality) {
    this.nx = quality > 0 ? 150 : 104; this.nz = quality > 0 ? 130 : 92;
    const g = new T.BufferGeometry(), { nx, nz } = this, pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    let k = 0;
    for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) { const v = z - nz * 0.62; pos[k++] = (x - nx / 2) * (1 - (v / nz) * 0.95); pos[k++] = 0; pos[k++] = v; }
    const idx = new Uint16Array(nx * nz * 6); k = 0;
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const a = z * (nx + 1) + x, b = a + 1, c = a + nx + 1, d = c + 1;
      if ((x + z) & 1) { idx.set([a, c, b, b, c, d], k); } else { idx.set([a, c, d, a, d, b], k); }
      k += 6;
    }
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
    this.u = {
      ...waveU.u,
      uCell: { value: 2.4 }, uAX: { value: 1 }, uWind: { value: new T.Vector2(0, 1) }, uOrigin: { value: new T.Vector2() },
      uSun: { value: new T.Vector3(0.4, 0.8, 0.3) }, uSunC: { value: new T.Color() }, uAmb: { value: new T.Color() },
      uDeep: { value: new T.Color('#1a7488') }, uMid: { value: new T.Color('#2a9ba2') }, uShal: { value: new T.Color('#7fd6be') }, uFoamC: { value: new T.Color('#f2f7f0') },
      uCam: { value: new T.Vector3() }, uSea: { value: 0.3 },
    };
    this.mat = new T.ShaderMaterial({
      uniforms: this.u,
      vertexShader: /* glsl */ `
        uniform float uCell, uAX; uniform vec2 uOrigin;
        ${WAVE_GLSL}
        varying vec3 vP; varying vec2 vD; varying float vG; varying float vH;
        void main() {
          vec2 w = vec2(position.x * uAX, position.z) * uCell + uOrigin;
          float g = groundAt(w), s = shoalOf(g); vec2 d;
          float h = waveAt(w - uFocus, d) * s;
          vD = d * s; vG = g; vH = h; vP = vec3(w.x, h, w.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun, uSunC, uAmb, uDeep, uMid, uShal, uFoamC, uCam; uniform float uTime, uSea; uniform vec2 uWind;
        varying vec3 vP; varying vec2 vD; varying float vG; varying float vH;
        float h21(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 p = vP.xz;
          float r1 = vn(p * 0.55 + uTime * vec2(0.35, 0.22)), r2 = vn(p * 0.34 - uTime * vec2(0.2, 0.31));
          vec2 rip = vec2(r1 - 0.5, r2 - 0.5) * (0.22 + 0.3 * uSea);
          vec3 N = normalize(vec3(-vD.x * 1.9 - rip.x, 1.0, -vD.y * 1.9 - rip.y));
          vec3 V = normalize(uCam - vP);
          float depth = -vG;
          vec3 col = mix(uShal, uMid, smoothstep(0.5, 7.0, depth));
          col = mix(col, uDeep, smoothstep(6.0, 20.0, depth));
          // Гребни светлее, впадины темнее
          col *= 0.74 + 0.5 * smoothstep(-0.9, 1.3, vH / (0.35 + uSea));
          // Рисованная рябь: тонкие дуги поперёк ветра, по ним глаз читает движение воды
          vec2 rw = vec2(dot(p, vec2(uWind.y, -uWind.x)), dot(p, uWind));
          float c1 = vn(vec2(rw.x * 0.13, rw.y * 0.3 - uTime * 0.55) + (r1 - 0.5) * 0.35), c2 = vn(vec2(rw.x * 0.1 + 7.0, rw.y * 0.24 - uTime * 0.34) + (r2 - 0.5) * 0.4);
          float arc = smoothstep(0.045, 0.0, abs(c1 - 0.56)) * smoothstep(0.5, 0.72, c2) + smoothstep(0.035, 0.0, abs(c2 - 0.5)) * smoothstep(0.52, 0.74, c1) * 0.7;
          float dif = max(dot(N, uSun), 0.0);
          vec3 lit = col * (uAmb + uSunC * dif);
          float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          lit += uAmb * fr * 0.35;
          vec3 H = normalize(uSun + V);
          float sp = pow(max(dot(N, H), 0.0), 90.0);
          lit += uSunC * smoothstep(0.25, 0.7, sp) * 0.38;
          lit = mix(lit, lit * 1.5 + 0.05, arc * (0.3 + 0.3 * smoothstep(-0.3, 0.8, vH / (0.35 + uSea))));
          // Барашки и прибой
          float slope = length(vD), cap = smoothstep(0.26, 0.5, slope + vH * 0.1) * smoothstep(0.5, 0.78, r1 * 0.6 + r2 * 0.5 + uSea * 0.22);
          float shore = smoothstep(2.4, 0.0, depth + sin(uTime * 0.9 + vP.x * 0.12 + vP.z * 0.09) * 0.5 + (r1 - 0.5) * 1.6);
          float ring = smoothstep(0.1, 0.0, abs(depth - 3.0 - sin(uTime * 0.7 + r2 * 5.0) * 0.7) - 0.12) * 0.4;
          float foam = clamp(cap * smoothstep(0.3, 0.6, uSea) + shore + ring, 0.0, 1.0);
          lit = mix(lit, uFoamC * (uAmb + uSunC * 0.75), foam * 0.85);
          gl_FragColor = vec4(lit, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -1;
  }
  sync(cam, target, distCam, env, waves) {
    const cell = Math.max(1.5, Math.ceil((distCam / 125) * (this.nx > 120 ? 1 : 1.42) * 4) / 4);
    this.u.uCell.value = cell; this.u.uAX.value = Math.max(1, cam.aspect / 1.72); this.u.uWind.value.set(Math.sin(env.windDir), Math.cos(env.windDir));
    this.u.uOrigin.value.set(Math.round(target.x / cell) * cell, Math.round(target.z / cell) * cell);
    this.u.uCam.value.copy(cam.position); this.u.uSea.value = waves.sea;
  }
}
