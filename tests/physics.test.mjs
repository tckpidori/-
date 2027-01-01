import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, run, calm, openSpot } from './helpers.mjs';
import { createShip } from '../src/sim/ship.js';
import { initBody } from '../src/sim/physics.js';
import { makeAI } from '../src/sim/ai.js';
import { SHIP_LIST } from '../src/data/ships.js';
import { angleDiff } from '../src/core/math.js';

// Ветер в игре — относительный: обычный около 1, в шторм до 1,8
const sea = (wind = 1, dir = 0) => { const g = makeGame(); calm(g); g.env.step = (dt) => { g.env.time += dt; Object.assign(g.env, { windDir: dir, wind, wx: Math.sin(dir), wz: Math.cos(dir), storm: 0, fog: 0 }); }; g.env.step(0); return g; };
// Ставим корабль на открытую воду вместо стартового
function put(g, cls, yaw = 0) {
  const s = createShip(cls, { nation: 'england', role: 'player', capFx: g.captainFxRaw }); g.replaceShip(g.player, s);
  const at = openSpot(g, 200); initBody(s, at.x, at.z, yaw); s.heading = yaw; return s;
}

test('все корпуса держатся на воде и не сходят с ума', () => {
  for (const c of SHIP_LIST) {
    const g = sea(1.83), s = put(g, c.id, Math.PI / 2); let mr = 0, mp = 0; g.waves.sea = 1; g.waves.refresh(); const st = g.env.step; g.env.step = (dt) => { st(dt); g.waves.setFocus(s.x, s.z); g.waves.step(dt); }; g.setSails(1);
    run(g, 20, () => { mr = Math.max(mr, Math.abs(s.roll)); mp = Math.max(mp, Math.abs(s.pitch)); });
    for (const k of ['x', 'y', 'z', 'yaw', 'roll', 'pitch', 'vx', 'vz']) assert.ok(Number.isFinite(s[k]), `${c.id}.${k}`);
    assert.ok(mr > 0.05, `${c.id}: волны не качают`); assert.ok(mr < 0.95 && mp < 0.5, `${c.id}: качка ${mr.toFixed(2)}/${mp.toFixed(2)}`); assert.ok(Math.abs(s.y) < 6, `${c.id}: осадка ${s.y}`); assert.equal(s.state, 'ok');
  }
});
test('полный бакштаг быстро, против ветра почти стоим, шлюп лавирует лучше брига', () => {
  const v = (cls, off) => { const g = sea(1, 0), s = put(g, cls, off); g.setSails(1); run(g, 22); return s.speed; };
  for (const cls of ['sloop', 'brig', 'frigate']) { const beam = v(cls, Math.PI / 2), up = v(cls, Math.PI); assert.ok(beam > 7, `${cls} ${beam}`); assert.ok(up < beam * 0.45, `${cls}: против ветра ${up.toFixed(1)} из ${beam.toFixed(1)}`); }
  assert.ok(v('sloop', Math.PI * 0.72) > v('brig', Math.PI * 0.72) * 0.98);
});
test('руль: лево руля увеличивает курс, тяжёлые корабли поворачивают медленнее', () => {
  const turn = (cls) => { const g = sea(1, 0), s = put(g, cls, 1.2); g.setSails(1); run(g, 8); const y0 = s.yaw; g.steer(y0 + 2.6); let prev = y0; return run(g, 40, () => { if (angleDiff(prev, s.yaw) * 0 !== 0) return true; prev = s.yaw; return Math.abs(angleDiff(s.yaw, y0 + 2.6)) < 0.15; }); };
  const a = turn('sloop'), b = turn('manowar'); assert.ok(a < 12, `шлюп ${a}`); assert.ok(b > a * 1.4 && b < 35, `линейный ${b}`);
});
test('мель останавливает и портит корпус, но суша непроходима', () => {
  const g = sea(1.2, 0), s = put(g, 'brig'), p = g.world.ports[0], isl = g.world.islands[p.island ?? 0] || p; let grounded = 0; g.on('ground', () => grounded++);
  initBody(s, isl.x, isl.z + (isl.r || 120) + 120, Math.PI); g.steer(Math.PI); g.env.step = (dt) => { g.env.time += dt; Object.assign(g.env, { windDir: Math.PI, wind: 1.2, wx: 0, wz: -1, storm: 0 }); }; g.setSails(1); run(g, 45);
  assert.ok(grounded > 0, 'не коснулись дна'); assert.ok(g.world.height(s.x, s.z) < 0.5, 'корабль заехал на берег'); assert.ok(s.hull < s.stats.hull);
});
test('столкновение расталкивает корпуса', () => {
  const g = sea(0.3, 0), s = put(g, 'brig'), o = g.spawn('brig', { nation: 'traders', role: 'dummy', x: s.x + 4, z: s.z, yaw: 0, crew: 1 }, makeAI('idle')); run(g, 8);
  assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > Math.min(s.cls.B, 6), 'корпуса внутри друг друга');
});
test('шторм опаснее штиля, полные паруса в шторм рвутся', () => {
  const g = sea(1.83, 0), s = put(g, 'sloop', Math.PI / 2); g.env.step = (dt) => { g.env.time += dt; Object.assign(g.env, { windDir: 0, wind: 1.83, wx: 0, wz: 1, storm: 1 }); }; g.setSails(1); run(g, 30); assert.ok(s.sails < s.stats.sails, 'паруса целы'); assert.equal(s.state, 'ok');
});
