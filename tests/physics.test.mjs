import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, arena, calmWind } from './helpers.mjs';
import { initBody } from '../src/sim/physics.js';
import { makeAI } from '../src/sim/ai.js';
import { SHIP_LIST } from '../src/data/ships.js';
import { angleDiff } from '../src/core/math.js';

// Ветер в игре — относительный: обычный около 1, в шторм до 1,8
const put = (cls, yaw = 0, wind = 1, dir = 0, lane = 0) => { const g = makeGame(), s = arena(g, { me: cls, yaw, wind, dir, lane }); s.heading = yaw; return { g, s }; };

test('все тридцать корпусов держатся на воде и не сходят с ума', () => {
  for (const c of SHIP_LIST) {
    const { g, s } = put(c.id, Math.PI / 2, 1.83, 0, 420); let mr = 0, mp = 0; g.waves.sea = 1; g.waves.refresh(); const st = g.env.step; g.env.step = (dt) => { st(dt); g.waves.setFocus(s.x, s.z); g.waves.step(dt); return false; }; g.setSails(1);
    run(g, 20, () => { mr = Math.max(mr, Math.abs(s.roll)); mp = Math.max(mp, Math.abs(s.pitch)); });
    for (const k of ['x', 'y', 'z', 'yaw', 'roll', 'pitch', 'vx', 'vz']) assert.ok(Number.isFinite(s[k]), `${c.id}.${k}`);
    assert.ok(mr > 0.05, `${c.id}: волны не качают`); assert.ok(mr < 0.95 && mp < 0.5, `${c.id}: качка ${mr.toFixed(2)}/${mp.toFixed(2)}`); assert.ok(Math.abs(s.y) < 6, `${c.id}: осадка ${s.y}`); assert.equal(s.state, 'ok');
    assert.ok(s.speed > 2, `${c.id}: стоит на месте (${s.speed.toFixed(1)})`);
  }
});
test('полный бакштаг быстро, против ветра почти стоим, шлюп лавирует лучше брига', () => {
  const v = (cls, off) => { const { g, s } = put(cls, off, 1, 0, 400); g.setSails(1); run(g, 22); return s.speed; };
  for (const cls of ['sloop', 'brig', 'frigate', 'xebec', 'galley', 'schooner']) { const beam = v(cls, Math.PI / 2), up = v(cls, Math.PI); assert.ok(beam > 6, `${cls} ${beam}`); assert.ok(up < beam * (cls === 'galley' ? 0.8 : 0.5), `${cls}: против ветра ${up.toFixed(1)} из ${beam.toFixed(1)}`); }
  assert.ok(v('sloop', Math.PI * 0.72) > v('brig', Math.PI * 0.72) * 0.98);
  assert.ok(v('galley', Math.PI) > v('brig', Math.PI) * 1.3, 'галера на вёслах должна идти против ветра лучше брига');
});
test('руль: лево руля увеличивает курс, тяжёлые корабли поворачивают медленнее', () => {
  const turn = (cls) => { const { g, s } = put(cls, 1.2); g.setSails(1); run(g, 8); const y0 = s.yaw; g.steer(y0 + 2.6); return run(g, 40, () => Math.abs(angleDiff(s.yaw, y0 + 2.6)) < 0.15); };
  const a = turn('sloop'), b = turn('manowar'); assert.ok(a < 12, `шлюп ${a}`); assert.ok(b > a * 1.4 && b < 35, `линейный ${b}`);
});
test('мель останавливает и портит корпус, но суша непроходима', () => {
  const { g, s } = put('brig'), p = g.world.ports[0], isl = g.world.islands[p.island ?? 0] || p; let grounded = 0; g.on('ground', () => grounded++);
  initBody(s, isl.x, isl.z + (isl.r || 120) + 120, Math.PI); g.steer(Math.PI); calmWind(g, 1.2, Math.PI); g.setSails(1); run(g, 45);
  assert.ok(grounded > 0, 'не коснулись дна'); assert.ok(g.world.height(s.x, s.z) < 0.5, 'корабль заехал на берег'); assert.ok(s.hull < s.stats.hull);
});
test('столкновение расталкивает корпуса', () => {
  const { g, s } = put('brig', 0, 0.3), o = g.spawn('brig', { nation: 'traders', role: 'dummy', x: s.x + 4, z: s.z, yaw: 0, crew: 1 }, makeAI('idle')); run(g, 8);
  assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > Math.min(s.cls.B, 6), 'корпуса внутри друг друга');
});
test('шторм опаснее штиля, полные паруса в шторм рвутся', () => {
  const { g, s } = put('sloop', Math.PI / 2, 1.83, 0, 420); calmWind(g, 1.83, 0, 1); g.setSails(1); run(g, 20); assert.ok(s.sails < s.stats.sails, 'паруса целы'); assert.equal(s.state, 'ok');
});
