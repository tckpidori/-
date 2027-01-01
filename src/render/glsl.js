// Волновая функция для шейдеров. Держите в точном соответствии с sim/waves.js.
import * as T from '../../vendor/three.module.min.js';
import { WN } from '../sim/waves.js';
import { WORLD_HALF, DEEP } from '../sim/world.js';

export const WAVE_GLSL = /* glsl */ `
#define WN ${WN}
uniform vec4 uW[WN];           // kx, kz, амплитуда, фаза
uniform sampler2D uDepth;      // рельеф: > 0 суша
uniform vec2 uFocus;           // фокус волн в мире
float groundAt(vec2 w) { return texture2D(uDepth, (w + ${WORLD_HALF.toFixed(1)}) / ${(WORLD_HALF * 2).toFixed(1)}).r; }
float shoalOf(float ground) { return 0.12 + 0.88 * clamp(-ground / 9.0, 0.0, 1.0); }
// rel — координаты относительно фокуса; возвращает высоту, в d — производные
float waveAt(vec2 rel, out vec2 d) {
  float h = 0.0; d = vec2(0.0);
  for (int i = 0; i < WN; i++) {
    float t = uW[i].x * rel.x + uW[i].y * rel.y + uW[i].w;
    float e = exp(sin(t) - 1.0) * uW[i].z * 2.0;
    h += e - 0.9316 * uW[i].z;
    d += uW[i].xy * (e * cos(t));
  }
  return h;
}
`;

export class WaveUniforms {
  constructor(world) {
    const n = world.n, data = new Uint16Array(n * n);
    for (let i = 0; i < data.length; i++) data[i] = T.DataUtils.toHalfFloat(Math.max(DEEP, Math.min(30, world.grid[i])));
    const tex = new T.DataTexture(data, n, n, T.RedFormat, T.HalfFloatType);
    tex.minFilter = tex.magFilter = T.LinearFilter; tex.needsUpdate = true;
    this.u = { uW: { value: Array.from({ length: WN }, () => new T.Vector4()) }, uDepth: { value: tex }, uFocus: { value: new T.Vector2() }, uTime: { value: 0 } };
  }
  sync(w, time) {
    const v = this.u.uW.value;
    for (let i = 0; i < WN; i++) v[i].set(w.kx[i], w.kz[i], w.amp[i], w.phase[i]);
    this.u.uFocus.value.set(w.fx, w.fz); this.u.uTime.value = time;
  }
}
