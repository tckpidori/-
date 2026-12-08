import { describe, expect, it } from 'vitest';
import { Rig, Track, ease, footCycle, rigOf } from '../src/view/rig';

const DT = 1 / 60;

/** Крутит риг заданное время, юнит стоит на месте. */
function hold(rig: Rig, sec: number, x = 0, y = 0, facing = 0, r = 30): void {
  for (let t = 0; t < sec; t += DT) rig.update(DT, x, y, facing, r);
}

describe('анимация: дорожка значения', () => {
  it('едет к цели и останавливается ровно на ней', () => {
    const t = new Track();
    t.go(10, 0.5, ease.linear);
    t.step(0.25);
    expect(t.v).toBeCloseTo(5);
    t.step(1);
    expect(t.v).toBe(10);
    expect(t.busy).toBe(false);
  });

  it('новая цель начинается с текущего значения — без рывка', () => {
    const t = new Track();
    t.go(10, 1, ease.linear);
    t.step(0.4);
    const before = t.v;
    t.go(-10, 1, ease.linear);
    t.step(0.001);
    expect(Math.abs(t.v - before)).toBeLessThan(0.05);
  });

  it('очередь движений идёт по порядку', () => {
    const t = new Track();
    t.go(1, 0.1, ease.linear).then(1, 0.1, ease.linear).then(0, 0.1, ease.linear);
    t.step(0.15);
    expect(t.v).toBe(1);
    t.step(0.1);
    expect(t.v).toBeCloseTo(0.5);
    t.step(0.2);
    expect(t.v).toBe(0);
  });
});

describe('анимация: шаг', () => {
  it('нога стоит на земле полцикла и переносится вторую половину, без скачков', () => {
    expect(footCycle(0).off).toBe(1);
    expect(footCycle(0.25).lift).toBe(0);
    expect(footCycle(0.5).off).toBeCloseTo(-1);
    expect(footCycle(0.75).lift).toBeCloseTo(1);
    expect(footCycle(0.999).off).toBeCloseTo(1, 1);
    let prev = footCycle(0).off;
    for (let p = 0.01; p < 1; p += 0.01) {
      const cur = footCycle(p).off;
      expect(Math.abs(cur - prev)).toBeLessThan(0.08);
      prev = cur;
    }
  });

  it('на ходу ноги шагают по очереди, на месте — стоят', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    const steps: number[] = [];
    let x = 0;
    for (let i = 0; i < 120; i++) {
      x += 300 * DT;
      const o = rig.update(DT, x, 0, 0, 30);
      if (o.step) steps.push(o.step);
    }
    expect(rig.out.walk).toBeGreaterThan(0.9);
    expect(steps.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).not.toBe(steps[i - 1]);
    // Ступни разведены: одна впереди тела, другая позади.
    const [a, b] = rig.out.feet;
    expect((a.x - x) * (b.x - x)).toBeLessThan(0);

    steps.length = 0;
    for (let i = 0; i < 60; i++) if (rig.update(DT, x, 0, 0, 30).step) steps.push(1);
    expect(rig.out.walk).toBeLessThan(0.05);
    expect(steps.length).toBe(0);
  });

  it('пятясь, ноги не разворачиваются спиной вперёд', () => {
    const rig = new Rig(rigOf('ahriman'), 0, 0, 0, 1);
    let x = 0;
    for (let i = 0; i < 60; i++) {
      x -= 200 * DT;
      rig.update(DT, x, 0, 0, 30);
    }
    expect(Math.cos(rig.legRot)).toBeGreaterThan(0.9);
  });

  it('у кого нет ног, ступни не считаются', () => {
    const rig = new Rig(rigOf('regulus'), 5, 5, 0, 1);
    rig.update(DT, 50, 5, 0, 30);
    expect(rig.out.feet[0].x).toBe(0);
  });
});

describe('анимация: удар по фазам', () => {
  it('замах уводит корпус в одну сторону, удар проносит в другую, потом возврат в стойку', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    hold(rig, 0.1);
    rig.windup(0.2, 0);
    hold(rig, 0.2);
    const back = rig.out.rot;
    expect(Math.abs(back)).toBeGreaterThan(0.6);
    expect(rig.out.strike).toBe(false);
    // Замах: тело отклоняется назад от цели.
    expect(rig.out.x).toBeLessThan(0);

    rig.strike(0);
    hold(rig, 0.1);
    expect(Math.sign(rig.out.rot)).toBe(-Math.sign(back));
    expect(rig.out.strike).toBe(true);
    expect(rig.out.x).toBeGreaterThan(5);

    hold(rig, 1);
    expect(Math.abs(rig.out.rot)).toBeLessThan(0.06);
    expect(Math.abs(rig.out.x)).toBeLessThan(1);
    expect(rig.out.strike).toBe(false);
    expect(rig.acting).toBe(false);
  });

  it('взмахи чередуют стороны, а у фехтовальщика каждый второй удар — укол', () => {
    const rig = new Rig(rigOf('tarvitz'), 0, 0, 0, 1);
    const sides: number[] = [];
    const modes: string[] = [];
    for (let i = 0; i < 4; i++) {
      rig.windup(0.15, 0);
      hold(rig, 0.15);
      rig.strike(0);
      sides.push(rig.swingSide);
      modes.push(rig.swingMode);
      hold(rig, 0.5);
    }
    expect(sides[0]).toBe(-sides[1]);
    expect(sides[1]).toBe(-sides[2]);
    expect(modes.filter((m) => m === 'thrust').length).toBe(2);
    expect(modes.filter((m) => m === 'sweep').length).toBe(2);
  });

  it('следующий замах начинается из доводки прошлого удара — поза не прыгает', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    rig.windup(0.1, 0);
    hold(rig, 0.1);
    rig.strike(0);
    hold(rig, 0.12);
    const before = rig.out.rot;
    rig.windup(0.2, 0);
    rig.update(DT, 0, 0, 0, 30);
    expect(Math.abs(rig.out.rot - before)).toBeLessThan(0.25);
  });

  it('сорванный замах спокойно возвращает в стойку', () => {
    const rig = new Rig(rigOf('berserker'), 0, 0, 0, 1);
    rig.windup(0.4, 0);
    hold(rig, 0.4);
    expect(rig.winding).toBe(true);
    rig.relax();
    hold(rig, 0.4);
    expect(rig.winding).toBe(false);
    expect(Math.abs(rig.out.rot)).toBeLessThan(0.06);
  });

  it('выстрел даёт отдачу назад и возвращает на место', () => {
    const rig = new Rig(rigOf('bolter'), 0, 0, 0, 1);
    rig.strike(0);
    rig.update(DT, 0, 0, 0, 30);
    rig.update(DT, 0, 0, 0, 30);
    expect(rig.out.x).toBeLessThan(-3);
    hold(rig, 0.6);
    expect(Math.abs(rig.out.x)).toBeLessThan(0.5);
  });

  it('в рывке картинка не отрывается от места юнита', () => {
    const rig = new Rig(rigOf('berserker'), 0, 0, 0, 1);
    rig.strike(0, 'thrust');
    const o = rig.update(DT, 0, 0, 0, 30, { dash: true });
    expect(Math.abs(o.x)).toBeLessThan(1);
    expect(o.strike).toBe(true);
  });
});

describe('анимация: реакция', () => {
  it('от попадания отшатывается по направлению удара и возвращается; тяжёлый — слабее', () => {
    const light = new Rig(rigOf('cultist'), 0, 0, 0, 1);
    const heavy = new Rig(rigOf('terminator'), 0, 0, 0, 1);
    light.hurt(0, 1);
    heavy.hurt(0, 1);
    for (let i = 0; i < 3; i++) {
      light.update(DT, 0, 0, 0, 30);
      heavy.update(DT, 0, 0, 0, 30);
    }
    expect(light.out.x).toBeGreaterThan(3);
    expect(heavy.out.x).toBeGreaterThan(0);
    expect(light.out.x).toBeGreaterThan(heavy.out.x * 1.5);
    hold(light, 0.6);
    expect(Math.abs(light.out.x)).toBeLessThan(0.5);
  });

  it('на паузе (dt = 0) поза не меняется', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    rig.windup(0.2, 0);
    hold(rig, 0.1);
    const rot = rig.out.rot;
    for (let i = 0; i < 10; i++) rig.update(0, 0, 0, 0, 30);
    expect(rig.out.rot).toBe(rot);
  });
});
