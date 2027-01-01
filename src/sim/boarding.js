// Абордаж: раунды «камень-ножницы-бумага» с подсказкой о намерении врага. Численность решает, но не всё.
export const STANCES = {
  rush: { id: 'rush', name: 'Натиск', beats: 'shoot', icon: 'sabre', text: 'Сминает стрелков, вязнет в обороне' },
  shoot: { id: 'shoot', name: 'Залп', beats: 'guard', icon: 'pistol', text: 'Выкашивает строй, гибнет под натиском' },
  guard: { id: 'guard', name: 'Оборона', beats: 'rush', icon: 'shield', text: 'Ломает натиск, беззащитна перед залпом' },
};
const TELLS = {
  rush: ['Враги сбиваются к борту и орут', 'Их капитан поднимает саблю', 'Они бросают крючья и рвутся вперёд'],
  shoot: ['Враги торопливо заряжают мушкеты', 'На вантах блеснули стволы', 'Их строй припадает на колено'],
  guard: ['Враги стаскивают бочки в баррикаду', 'Их ряды смыкаются у мачты', 'Они поднимают щиты из люков'],
};
const KEYS = Object.keys(STANCES);

export class Boarding {
  constructor(rng, me, foe, { meBoard = 1, foeBoard = 1, crewSave = 0, defending = false, readBonus = 0 } = {}) {
    this.rng = rng; this.me = me; this.foe = foe; this.defending = defending;
    this.a = { crew: me.crew, start: me.crew, morale: 100, k: meBoard * (defending ? 1.12 : 1), save: crewSave };
    this.b = { crew: foe.crew, start: foe.crew, morale: 55 + 45 * Math.min(1, foe.hull / foe.stats.hull + 0.25), k: foeBoard, save: 0 };
    this.round = 0; this.done = null; this.readBonus = readBonus;
    this.bias = rng.pick(KEYS);
    this.next();
  }
  next() {
    const r = this.rng;
    this.intent = r.weighted(KEYS.map((k) => [k, k === this.bias ? 1.7 : 1]));
    const honest = r.chance(Math.min(0.95, 0.68 + this.readBonus));
    this.hint = honest ? this.intent : r.pick(KEYS);
    this.tell = r.pick(TELLS[this.hint]);
  }
  play(stance) {
    if (this.done) return null;
    const r = this.rng, a = this.a, b = this.b;
    const res = STANCES[stance].beats === this.intent ? 1 : STANCES[this.intent].beats === stance ? -1 : 0;
    const ma = res > 0 ? 1.55 : res < 0 ? 0.6 : 1, mb = res > 0 ? 0.5 : res < 0 ? 1.45 : 1;
    const hit = (crew, k, m) => Math.pow(crew, 0.93) * 0.2 * k * m * r.range(0.82, 1.18) + 0.6;
    const lossB = Math.min(b.crew, Math.round(hit(a.crew, a.k, ma)));
    const lossA = Math.min(a.crew, Math.round(hit(b.crew, b.k, mb) * (1 - a.save)));
    a.crew -= lossA; b.crew -= lossB;
    a.morale -= (lossA / a.start) * 95 + (res < 0 ? 13 : res > 0 ? -7 : 3);
    b.morale -= (lossB / b.start) * 95 + (res > 0 ? 15 : res < 0 ? -5 : 4);
    a.morale = Math.min(100, a.morale); b.morale = Math.min(100, b.morale);
    this.round++;
    const out = { stance, foe: this.intent, res, lossA, lossB };
    if (b.crew <= 0 || b.morale <= 0) this.done = 'win';
    else if (a.crew <= 0 || a.morale <= 0) this.done = 'lose';
    if (!this.done) this.next();
    return out;
  }
  retreat() { // отход стоит людей
    const loss = Math.round(this.a.crew * 0.1);
    this.a.crew -= loss; this.done = 'retreat';
    return loss;
  }
}
