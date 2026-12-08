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
    hold(rig, 0.13);
    const back = rig.out.rot;
    expect(Math.abs(back)).toBeGreaterThan(0.35);
    expect(rig.out.strike).toBe(false);
    // Замах: тело отклоняется назад от цели.
    expect(rig.out.x).toBeLessThan(0);

    // К мигу удара корпус уже развернулся к цели.
    hold(rig, 0.07);
    expect(Math.abs(rig.out.rot)).toBeLessThan(0.15);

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

describe('анимация: оружие в руках', () => {
  it('в замахе оружие отведено, а в миг удара смотрит на цель', () => {
    for (const name of ['kharn', 'loken', 'abaddon', 'eidolon', 'lucius']) {
      const rig = new Rig(rigOf(name), 0, 0, 0, 1);
      hold(rig, 0.1);
      rig.windup(0.3, 0, 'sweep');
      hold(rig, 0.22);
      const i = rig.out.arms.findIndex((a, k) => Math.abs(a.rot) > 0.8 && k >= 0);
      expect(i, name).toBeGreaterThanOrEqual(0);
      hold(rig, 0.08);
      expect(Math.abs(rig.out.arms[i].rot), name).toBeLessThan(0.3);
      // Оружие впереди тела, а не сбоку.
      expect(rig.out.arms[i].x, name).toBeGreaterThan(rig.out.x);
    }
  });

  it('взмах проносит оружие через цель: до удара с одной стороны, после — с другой', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    rig.windup(0.3, 0);
    hold(rig, 0.2);
    const before = rig.out.arms[0].rot;
    hold(rig, 0.1);
    rig.strike(0);
    hold(rig, 0.1);
    const after = rig.out.arms[0].rot;
    expect(Math.abs(before)).toBeGreaterThan(1);
    expect(Math.abs(after)).toBeGreaterThan(0.8);
    expect(Math.sign(after)).toBe(-Math.sign(before));
    hold(rig, 1);
    // Вернулся в стойку.
    const rest = rigOf('kharn').arms![0];
    expect(rig.out.arms[0].rot).toBeCloseTo(rest.a + rest.b, 0);
  });

  it('два оружия бьют по очереди', () => {
    const rig = new Rig(rigOf('berserker'), 0, 0, 0, 1);
    const used: number[] = [];
    for (let n = 0; n < 4; n++) {
      rig.strike(0, 'sweep');
      rig.update(DT, 0, 0, 0, 30);
      used.push(rig.out.arms.findIndex((a) => a.live));
      hold(rig, 0.6);
    }
    expect(used[0]).toBeGreaterThanOrEqual(0);
    expect(used[1]).toBe(1 - used[0]);
    expect(used[2]).toBe(used[0]);
    expect(used[3]).toBe(used[1]);
  });

  it('топор разворачивается лезвием по ходу взмаха', () => {
    const rig = new Rig(rigOf('kharn'), 0, 0, 0, 1);
    const flips: number[] = [];
    for (let n = 0; n < 3; n++) {
      rig.windup(0.15, 0);
      hold(rig, 0.15);
      flips.push(rig.out.arms[0].flip);
      rig.strike(0);
      hold(rig, 0.6);
    }
    expect(flips[0]).toBe(-flips[1]);
    expect(flips[1]).toBe(-flips[2]);
  });

  it('ствол не машет: и при выстреле, и при долгой подготовке смотрит вперёд', () => {
    for (const name of ['bolter', 'kakophoni', 'regulus']) {
      const rig = new Rig(rigOf(name), 0, 0, 0, 1);
      hold(rig, 0.1);
      const rest = rig.out.arms[0].x;
      rig.windup(0.5, 0, 'cast');
      for (let t = 0; t < 0.5; t += DT) {
        rig.update(DT, 0, 0, 0, 30);
        expect(Math.abs(rig.out.arms[0].rot), name).toBeLessThan(0.12);
      }
      rig.strike(0, 'shoot');
      rig.update(DT, 0, 0, 0, 30);
      rig.update(DT, 0, 0, 0, 30);
      expect(Math.abs(rig.out.arms[0].rot), name).toBeLessThan(0.15);
      // Отдача: ствол ушёл назад.
      expect(rig.out.arms[0].x, name).toBeLessThan(rest - 3);
    }
  });

  it('двуручное оружие не улетает от груди даже в уколе и рывке', () => {
    const rig = new Rig(rigOf('eidolon'), 0, 0, 0, 1);
    rig.strike(0, 'thrust');
    let far = 0;
    for (let t = 0; t < 0.4; t += DT) {
      const o = rig.update(DT, 0, 0, 0, 30, { dash: true });
      far = Math.max(far, Math.hypot(o.arms[0].x - o.x, o.arms[0].y - o.y));
    }
    expect(far).toBeLessThan(30 * 1.3);
  });

  it('у кого оружие нарисовано прямо на теле, отдельных рук нет', () => {
    expect(new Rig(rigOf('wolf'), 0, 0, 0, 1).out.arms.length).toBe(0);
    expect(new Rig(rigOf('kharn'), 0, 0, 0, 1).out.arms.length).toBe(1);
    expect(new Rig(rigOf('abaddon'), 0, 0, 0, 1).out.arms.length).toBe(2);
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
