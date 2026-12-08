import {
  ABILITY_SLOTS, CLASS_NAME, DAMAGE_NAME, DAMAGE_NOTE, HEROES, HERO_ORDER, heroClasses,
  type AbilityDef, type AbilitySlot, type DamageType, type HeroDef, type HeroId, type TalentDef,
} from '../data/heroes';
import { ITEMS, ITEM_SLOTS, STIM_PRICE, type ItemId } from '../data/items';
import { PACTS, type PactId } from '../data/pacts';
import { PASSIVES, PASSIVE_SLOTS, passiveText, type PassiveId } from '../data/passives';
import { roundDef } from '../data/rounds';
import type { Aim, MoveInput, World } from '../sim/World';
import { ART, sheetIcon } from '../view/art';

/**
 * Интерфейс поверх игры — обычный HTML. Он чёткий на любом экране,
 * а нажатия правильно работают, даже когда сцена повёрнута под вертикальный телефон.
 */

export interface HudActions {
  cast(slot: AbilitySlot, aim?: Aim): void;
  level(slot: AbilitySlot): void;
  pickHero(id: HeroId): void;
  pickPassive(id: PassiveId): void;
  toHeroes(): void;
  restart(): void;
  leaveCamp(): void;
  pause(on: boolean): void;
  talent(id: string): void;
  toggleSound(): boolean;
  sfx(name: 'tap' | 'deny' | 'coin'): void;
  /** Перевод координат касания в систему сцены (учитывает поворот). */
  toLocal(clientX: number, clientY: number): { x: number; y: number };
  unlockAudio(): void;
}

const KEYS: Record<AbilitySlot, string> = { q: 'Q', w: 'W', e: 'E', r: 'R' };

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`нет элемента #${id}`);
  return node as T;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const num = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ',');

/** Метка вида урона: цвет и слово. */
function typeTag(type: DamageType | 'none', short = false): string {
  if (type === 'none') return short ? '' : '<span class="dt dt-none">Без урона</span>';
  return `<span class="dt dt-${type}" title="${DAMAGE_NOTE[type]}">${DAMAGE_NAME[type]}</span>`;
}

const abilIcon = (def: AbilityDef): string => `<i class="ic" style="${sheetIcon(def.sheet ?? 'abil', def.icon)}"></i>`;
const passiveIcon = (id: PassiveId): string => `<i class="ic" style="${sheetIcon(PASSIVES[id].sheet ?? 'passives', PASSIVES[id].icon)}"></i>`;
const itemIcon = (id: ItemId): string => `<i class="ic" style="${sheetIcon(ITEMS[id].sheet ?? 'items', ITEMS[id].icon)}"></i>`;
const pactIcon = (id: PactId): string => `<i class="ic" style="${sheetIcon('icons4', PACTS[id].icon)}"></i>`;
/** Для кого вещь: показываем в Арсенале. */
const itemFor = (id: ItemId): string => {
  const f = ITEMS[id].for;
  return f ? `<i class="for for-${f[0]}">${f.map((c) => CLASS_NAME[c]).join(', ')}</i>` : '';
};
const portrait = (def: HeroDef): string => `<i class="ic" style="${sheetIcon('portraits', def.portrait, 3, 2)}"></i>`;

function abilityText(def: AbilityDef, level = 0): string {
  if (def.values.length === 0) return def.text;
  const values = def.values.map((v, i) => `<span class="${i === level - 1 ? 'cur' : ''}">${v}</span>`).join(' / ');
  return def.text.replace('{v}', values);
}

interface AbilityEls {
  root: HTMLElement;
  btn: HTMLElement;
  plus: HTMLElement;
  cdNum: HTMLElement;
  pips: HTMLElement;
  lock: HTMLElement;
  state: string;
}

type CampSel =
  | { kind: 'shop'; i: number }
  | { kind: 'own'; i: number }
  | { kind: 'upg'; i: number }
  | { kind: 'pas'; i: number }
  | { kind: 'heal' }
  | { kind: 'pact'; i: number }
  | { kind: 'stim'; stim: 'haste' | 'armor' }
  | null;

export class Hud {
  readonly move: MoveInput = { mx: 0, my: 0 };
  /** Способность, которую сейчас тянут, и куда. */
  aim: { slot: AbilitySlot; aim: Aim } | null = null;

  private root: HTMLElement;
  private abil = {} as Record<AbilitySlot, AbilityEls>;
  private cache = new Map<string, string>();
  private stickId = -1;
  private stickOrigin = { x: 0, y: 0 };
  private keys = new Set<string>();
  private aimPointer = -1;
  private aimStart = { x: 0, y: 0 };
  private aimSlot: AbilitySlot | null = null;
  private bannerTimer = 0;
  private toastTimer = 0;
  private hintShown = false;
  private heroId: HeroId = 'loken';
  private selHero: HeroId = 'loken';
  private selPassive: PassiveId | null = null;
  private world: World | null = null;
  private campSel: CampSel = null;

  constructor(private actions: HudActions) {
    this.root = el('hud');
    this.root.style.setProperty('--camp', `url('${ART.camp}')`);
    this.root.innerHTML = this.template();
    for (const slot of ABILITY_SLOTS) {
      const root = this.root.querySelector<HTMLElement>(`.ab[data-slot="${slot}"]`)!;
      this.abil[slot] = {
        root,
        btn: root.querySelector<HTMLElement>('.ab-btn')!,
        plus: this.root.querySelector<HTMLElement>(`.ab-plus[data-plus="${slot}"]`)!,
        cdNum: root.querySelector<HTMLElement>('.ab-cdnum')!,
        pips: root.querySelector<HTMLElement>('.ab-pips')!,
        lock: root.querySelector<HTMLElement>('.ab-lock')!,
        state: '',
      };
    }
    this.bindStick();
    this.bindAbilities();
    this.bindButtons();
    this.bindKeyboard();
    this.renderHeroes();
  }

  private template(): string {
    const ab = (slot: AbilitySlot): string => `
      <div class="ab ab-${slot}" data-slot="${slot}">
        <div class="ab-btn" data-cast="${slot}">
          <div class="ab-icon"></div>
          <div class="ab-cd"></div>
          <span class="ab-cdnum"></span>
          <span class="ab-lock"></span>
          <span class="ab-key">${KEYS[slot]}</span>
        </div>
        <div class="ab-pips"></div>
      </div>`;
    // Ряд улучшений стоит отдельно от кнопок: по «+» не промахнёшься в саму способность.
    const plus = (slot: AbilitySlot): string =>
      `<button class="ab-plus" data-plus="${slot}" aria-label="Улучшить"><i class="ic"></i><b>+</b></button>`;
    return `
      <div class="fx-vignette"></div>
      <div class="fx-rage" id="fxRage"></div>
      <div class="fx-hurt" id="fxHurt"></div>

      <div id="stickZone"></div>
      <div class="stick" id="stick"><div class="stick-knob" id="stickKnob"></div></div>

      <div class="top-left">
        <div class="lvl"><span id="lvl">1</span></div>
        <div class="bars">
          <div class="hero-name"><span id="heroName"></span> <span id="innate" class="nails"></span></div>
          <div class="hp" id="hp"><i id="hpFill"></i><b id="hpText"></b></div>
          <div class="xp"><i id="xpFill"></i></div>
          <div class="build" id="build"></div>
        </div>
      </div>

      <div class="top-mid">
        <div class="round-name" id="roundName"></div>
        <div class="round-timer" id="roundTimer"></div>
        <div class="boss" id="boss" hidden>
          <div class="boss-name" id="bossName"></div>
          <div class="boss-bar"><i id="bossFill"></i></div>
        </div>
      </div>

      <div class="top-right">
        <div class="gold" id="gold">0</div>
        <button class="icon-btn" id="btnSound" aria-label="Звук"></button>
        <button class="icon-btn" id="btnPause" aria-label="Пауза"><svg viewBox="0 0 24 24"><rect x="5" y="4" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="currentColor"/></svg></button>
      </div>

      <div class="abilities">${ABILITY_SLOTS.map(ab).join('')}</div>
      <div class="lvlup" id="lvlup">
        <div class="lvlup-note" id="lvlupNote"></div>
        <div class="lvlup-row">${ABILITY_SLOTS.map(plus).join('')}</div>
      </div>

      <div class="banner" id="banner"><div class="banner-title" id="bannerTitle"></div><div class="banner-sub" id="bannerSub"></div></div>
      <div class="toast" id="toast"></div>
      <div class="hint" id="hint"></div>

      <div class="overlay scene" id="ovHeroes">
        <div class="heroes">
          <div class="heroes-left">
            <div class="kicker">Прототип · Этап 1</div>
            <h1>КЛЯТВА ТЕРРЫ</h1>
            <div class="hero-grid" id="heroGrid"></div>
            <div class="rotate-note" id="rotateNote">Держи телефон горизонтально</div>
          </div>
          <div class="hero-info" id="heroInfo"></div>
        </div>
      </div>

      <div class="overlay scene" id="ovPassive" hidden>
        <div class="pick">
          <div class="kicker" id="pickKicker"></div>
          <h2>Первая пассивка</h2>
          <div class="pick-note">Она меняет правила боя. От неё строится весь билд.</div>
          <div class="pick-row" id="pickRow"></div>
          <div class="row">
            <button class="big-btn ghost" id="btnPickBack">Назад</button>
            <button class="big-btn" id="btnPickGo" disabled>В БОЙ</button>
          </div>
        </div>
      </div>

      <div class="overlay scene" id="ovCamp" hidden><div class="camp" id="camp"></div></div>

      <div class="overlay" id="ovPause" hidden>
        <div class="panel pause">
          <h2>Пауза</h2>
          <div class="pause-grid" id="pauseAbilities"></div>
          <div class="pause-build" id="pauseBuild"></div>
          <div class="pause-stats" id="pauseStats"></div>
          <div class="row">
            <button class="big-btn ghost" id="btnQuit">Сменить героя</button>
            <button class="big-btn" id="btnResume">Продолжить</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="ovTalent" hidden>
        <div class="panel talent">
          <div class="kicker">Уровень 10</div>
          <h2>Выбери талант</h2>
          <div class="talent-row" id="talentRow"></div>
        </div>
      </div>

      <div class="overlay" id="ovOver" hidden>
        <div class="panel over">
          <div class="kicker" id="overKicker"></div>
          <h2 id="overTitle"></h2>
          <div class="over-stats" id="overStats"></div>
          <div class="pause-build" id="overBuild"></div>
          <div class="row center">
            <button class="big-btn ghost" id="btnOverHeroes">Сменить героя</button>
            <button class="big-btn" id="btnAgain">Ещё раз</button>
          </div>
        </div>
      </div>
    `;
  }

  // ───────────────────────── управление ─────────────────────────

  private bindStick(): void {
    const zone = el('stickZone');
    const stick = el('stick');
    const knob = el('stickKnob');
    const radius = (): number => stick.offsetWidth / 2;

    const place = (x: number, y: number): void => {
      knob.style.transform = `translate(${x}px, ${y}px)`;
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = -1;
      this.move.mx = 0;
      this.move.my = 0;
      stick.classList.remove('on');
      // Отпустил — стик возвращается в угол: видно, куда класть палец.
      stick.style.left = '';
      stick.style.top = '';
      place(0, 0);
    };

    zone.addEventListener('pointerdown', (e) => {
      if (this.stickId !== -1) return;
      e.preventDefault();
      this.actions.unlockAudio();
      this.stickId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const p = this.actions.toLocal(e.clientX, e.clientY);
      this.stickOrigin = p;
      stick.style.left = `${p.x}px`;
      stick.style.top = `${p.y}px`;
      stick.classList.add('on');
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      e.preventDefault();
      const p = this.actions.toLocal(e.clientX, e.clientY);
      const r = radius();
      let dx = p.x - this.stickOrigin.x;
      let dy = p.y - this.stickOrigin.y;
      const d = Math.hypot(dx, dy);
      if (d > r) {
        // Основа стика едет за пальцем: не нужно возвращаться в исходную точку.
        const over = d - r;
        this.stickOrigin.x += (dx / d) * over;
        this.stickOrigin.y += (dy / d) * over;
        stick.style.left = `${this.stickOrigin.x}px`;
        stick.style.top = `${this.stickOrigin.y}px`;
        dx = (dx / d) * r;
        dy = (dy / d) * r;
      }
      place(dx, dy);
      this.move.mx = dx / r;
      this.move.my = dy / r;
    });
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private bindAbilities(): void {
    for (const slot of ABILITY_SLOTS) {
      const a = this.abil[slot];
      a.plus.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.actions.unlockAudio();
        this.actions.level(slot);
      });

      a.btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.actions.unlockAudio();
        a.btn.classList.add('down');
        const def = this.world?.hero.def.abilities[slot];
        const learned = (this.world?.hero.abilities[slot].level ?? 0) > 0;
        // Неизученную способность можно выучить нажатием прямо по ней.
        if (!learned && this.world?.canLevel(slot)) {
          this.actions.level(slot);
          return;
        }
        if (!def?.aim || !learned) {
          this.actions.cast(slot);
          return;
        }
        // Короткое нажатие — в ближайшего врага, протяжка — ручной прицел.
        this.aimPointer = e.pointerId;
        this.aimSlot = slot;
        this.aimStart = this.actions.toLocal(e.clientX, e.clientY);
        a.btn.setPointerCapture(e.pointerId);
      });
      a.btn.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.aimPointer || this.aimSlot !== slot) return;
        const p = this.actions.toLocal(e.clientX, e.clientY);
        const dx = p.x - this.aimStart.x;
        const dy = p.y - this.aimStart.y;
        const d = Math.hypot(dx, dy);
        const full = a.btn.offsetWidth * 1.15;
        if (d < a.btn.offsetWidth * 0.22) {
          this.aim = null;
          return;
        }
        this.aim = { slot, aim: { dx: dx / d, dy: dy / d, power: Math.min(1, d / full) } };
      });
      const finish = (e: PointerEvent, fire: boolean): void => {
        a.btn.classList.remove('down');
        if (e.pointerId !== this.aimPointer || this.aimSlot !== slot) return;
        const aim = this.aim?.aim;
        this.aim = null;
        this.aimPointer = -1;
        this.aimSlot = null;
        if (fire) this.actions.cast(slot, aim);
      };
      a.btn.addEventListener('pointerup', (e) => finish(e, true));
      a.btn.addEventListener('pointercancel', (e) => finish(e, false));
    }
  }

  private bindButtons(): void {
    const tap = (id: string, fn: () => void): void => {
      el(id).addEventListener('click', (e) => {
        e.preventDefault();
        this.actions.unlockAudio();
        fn();
      });
    };
    tap('btnPause', () => this.actions.pause(true));
    tap('btnResume', () => this.actions.pause(false));
    tap('btnQuit', () => this.actions.toHeroes());
    tap('btnOverHeroes', () => this.actions.toHeroes());
    tap('btnAgain', () => this.actions.restart());
    tap('btnSound', () => this.setSoundIcon(this.actions.toggleSound()));
    tap('btnPickBack', () => this.actions.toHeroes());
    tap('btnPickGo', () => {
      if (this.selPassive) this.actions.pickPassive(this.selPassive);
    });

    // Выбор героя: нажатие на портрет показывает героя, кнопка справа подтверждает.
    el('ovHeroes').addEventListener('click', (e) => {
      this.actions.unlockAudio();
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-hero],[data-go]');
      if (!t) return;
      if (t.dataset.hero) {
        this.selHero = t.dataset.hero as HeroId;
        this.actions.sfx('tap');
        this.renderHeroes();
      } else if (t.dataset.go && !HEROES[this.selHero].locked) {
        this.actions.pickHero(this.selHero);
      }
    });
    el('pickRow').addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-passive]');
      if (!t) return;
      this.selPassive = t.dataset.passive as PassiveId;
      this.actions.sfx('tap');
      el('pickRow').querySelectorAll('.pcard').forEach((c) => c.classList.toggle('sel', c === t));
      el<HTMLButtonElement>('btnPickGo').disabled = false;
    });
    el('camp').addEventListener('click', (e) => this.campClick(e));

    // Долгое нажатие и двойной тап не должны выделять текст и увеличивать страницу.
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }

  /** Клавиатура — только для проверки на компьютере: стрелки или WASD, способности 1–4. */
  private bindKeyboard(): void {
    const dirs: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1],
    };
    const slots: Record<string, AbilitySlot> = { Digit1: 'q', Digit2: 'w', Digit3: 'e', Digit4: 'r' };
    const refresh = (): void => {
      let x = 0;
      let y = 0;
      for (const k of this.keys) {
        x += dirs[k][0];
        y += dirs[k][1];
      }
      if (this.stickId === -1) {
        this.move.mx = x;
        this.move.my = y;
      }
    };
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (dirs[e.code]) {
        this.keys.add(e.code);
        refresh();
      } else if (slots[e.code]) {
        if (e.shiftKey) this.actions.level(slots[e.code]);
        else this.actions.cast(slots[e.code]);
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        this.actions.pause(el('ovPause').hidden === true);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (this.keys.delete(e.code)) refresh();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      refresh();
    });
  }

  // ───────────────────────── показ состояния ─────────────────────────

  private set(key: string, value: string, apply: (v: string) => void): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply(value);
  }

  setSoundIcon(muted: boolean): void {
    el('btnSound').innerHTML = muted
      ? '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  }

  setRotated(rotated: boolean): void {
    el('rotateNote').style.display = rotated ? '' : 'none';
  }

  /** Вызывается каждый кадр. В DOM пишем только то, что изменилось. */
  update(world: World, now: number): void {
    const h = world.hero;

    this.set('lvl', String(h.level), (v) => (el('lvl').textContent = v));
    const hpFrac = h.hp / h.maxHp;
    this.set('hpw', (hpFrac * 100).toFixed(1), (v) => (el('hpFill').style.width = `${v}%`));
    this.set('hpt', `${Math.ceil(h.hp)} / ${Math.round(h.maxHp)}`, (v) => (el('hpText').textContent = v));
    this.set('hplow', hpFrac < 0.3 && !h.dead ? '1' : '', (v) => el('hp').classList.toggle('low', v === '1'));
    this.set('xpw', ((h.xp / h.xpNext) * 100).toFixed(1), (v) => (el('xpFill').style.width = `${v}%`));
    this.set('innate', world.innateLabel(), (v) => (el('innate').textContent = v));
    this.set('gold', String(h.gold), (v) => (el('gold').textContent = v));
    this.set('build', h.passives.map((p) => p.id + p.level).join() + '|' + h.items.join(), () => {
      el('build').innerHTML =
        h.passives.map((p) => `<span class="bi pas${p.level >= 2 ? ' two' : ''}">${passiveIcon(p.id)}</span>`).join('') +
        h.items.map((id) => `<span class="bi">${itemIcon(id)}</span>`).join('');
    });

    this.set('rage', world.raging ? '1' : '', (v) => el('fxRage').classList.toggle('on', v === '1'));
    this.set('hurt', world.time - h.hurtAt < 0.18 ? '1' : '', (v) => el('fxHurt').classList.toggle('on', v === '1'));

    // Раунд, таймер, полоска капитана.
    const def = world.currentRound;
    let name = def?.name ?? '';
    let timer = '';
    if (world.phase === 'break') {
      name = 'Приготовься';
      timer = roundDef(world.roundIndex + 1).name;
    } else if (world.phase === 'cleanup') {
      timer = 'Добей врагов';
    } else if (def) {
      const left = world.roundLeft();
      if (left >= 0) timer = fmtTime(left);
    }
    this.set('rname', name, (v) => (el('roundName').textContent = v));
    this.set('rtimer', timer, (v) => (el('roundTimer').textContent = v));

    const cap = world.captain;
    this.set('boss', cap ? cap.def.name : '', (v) => {
      el('boss').hidden = v === '';
      el('bossName').textContent = v;
    });
    if (cap) this.set('bossw', ((cap.hp / cap.maxHp) * 100).toFixed(1), (v) => (el('bossFill').style.width = `${v}%`));

    // Кнопки способностей.
    for (const slot of ABILITY_SLOTS) {
      const a = this.abil[slot];
      const st = h.abilities[slot];
      const adef = h.def.abilities[slot];
      const can = world.canLevel(slot);
      const cdFrac = st.cd > 0 ? st.cd / st.cdMax : 0;
      const active = this.slotActive(world, slot);
      const state = [st.level, can ? 1 : 0, st.cd > 0 ? Math.ceil(st.cd) : 0, Math.round(cdFrac * 60), active ? 1 : 0].join('|');
      if (state === a.state) continue;
      const wasCooling = a.root.classList.contains('cooling');
      a.state = state;
      a.root.classList.toggle('locked', st.level === 0);
      a.root.classList.toggle('can-level', can);
      a.plus.classList.toggle('on', can);
      a.root.classList.toggle('cooling', st.cd > 0);
      a.root.classList.toggle('active', active);
      a.btn.style.setProperty('--cd', String(cdFrac));
      a.cdNum.textContent = st.cd > 0 ? String(Math.ceil(st.cd)) : '';
      a.lock.textContent = st.level === 0 && slot === 'r' && h.level < h.def.ultLevels[0] ? `ур. ${h.def.ultLevels[0]}` : '';
      let pips = '';
      for (let i = 0; i < adef.maxLevel; i++) pips += `<i class="${i < st.level ? 'on' : ''}"></i>`;
      a.pips.innerHTML = pips;
      if (wasCooling && st.cd <= 0) {
        a.root.classList.remove('ready-flash');
        void a.root.offsetWidth;
        a.root.classList.add('ready-flash');
      }
    }

    // Ряд «+» виден, только пока есть что улучшать.
    const canAny = h.points > 0 && ABILITY_SLOTS.some((slot) => world.canLevel(slot));
    this.set('lvlup', canAny ? String(h.points) : '', (v) => {
      el('lvlup').classList.toggle('on', v !== '');
      el('lvlupNote').textContent = v === '' ? '' : Number(v) > 1 ? `Улучши умение · ${v}` : 'Улучши умение';
    });

    // Подсказка новичку: вложить первое очко.
    if (!this.hintShown && h.points > 0 && h.level === 1 && world.time > 0.2) {
      this.hintShown = true;
      this.showHint('Нажми «+», чтобы изучить умение');
    }
    if (this.hintShown && (h.points === 0 || h.level > 1)) this.dismissHint();

    if (this.bannerTimer > 0 && now > this.bannerTimer) {
      this.bannerTimer = 0;
      el('banner').classList.remove('on');
    }
    if (this.toastTimer > 0 && now > this.toastTimer) {
      this.toastTimer = 0;
      el('toast').classList.remove('on');
    }
  }

  /** Подсветка кнопки, пока способность действует. */
  private slotActive(world: World, slot: AbilitySlot): boolean {
    const id = world.hero.def.id;
    if (id === 'kharn') return slot === 'r' && world.raging;
    if (id === 'loken') return (slot === 'e' && world.on('stanceUntil')) || (slot === 'w' && world.on('howlUntil'));
    if (id === 'tarvitz') return slot === 'e' && world.on('bannerUntil');
    return false;
  }

  banner(title: string, sub: string, ms = 2400, tone: 'normal' | 'danger' | 'gold' = 'normal'): void {
    const b = el('banner');
    el('bannerTitle').textContent = title;
    el('bannerSub').textContent = sub;
    b.dataset.tone = tone;
    b.classList.remove('on');
    void b.offsetWidth;
    b.classList.add('on');
    this.bannerTimer = performance.now() + ms;
  }

  toast(text: string, ms = 1600): void {
    const t = el('toast');
    t.textContent = text;
    t.classList.remove('on');
    void t.offsetWidth;
    t.classList.add('on');
    this.toastTimer = performance.now() + ms;
  }

  private showHint(text: string): void {
    const h = el('hint');
    h.textContent = text;
    h.classList.add('on');
  }

  private dismissHint(): void {
    el('hint').classList.remove('on');
  }

  /** Новый забег: кнопки получают иконки и виды урона выбранного героя. */
  resetForRun(world: World): void {
    this.world = world;
    this.heroId = world.hero.def.id;
    this.cache.clear();
    const def = world.hero.def;
    el('heroName').textContent = def.name.split(' ').pop()!.toUpperCase();
    for (const slot of ABILITY_SLOTS) {
      const a = this.abil[slot];
      const adef = def.abilities[slot];
      a.state = '';
      a.root.querySelector<HTMLElement>('.ab-icon')!.style.cssText = sheetIcon(adef.sheet ?? 'abil', adef.icon);
      a.root.dataset.type = adef.type;
      a.plus.querySelector<HTMLElement>('.ic')!.style.cssText = sheetIcon(adef.sheet ?? 'abil', adef.icon);
      a.root.classList.remove('ready-flash');
    }
    this.hintShown = false;
    this.dismissHint();
    this.move.mx = 0;
    this.move.my = 0;
    this.aim = null;
    el('banner').classList.remove('on');
    el('toast').classList.remove('on');
  }

  // ───────────────────────── выбор героя ─────────────────────────

  showHeroes(on: boolean): void {
    el('ovHeroes').hidden = !on;
    if (on) this.renderHeroes();
  }

  private renderHeroes(): void {
    el('heroGrid').innerHTML = HERO_ORDER.map((id) => {
      const d = HEROES[id];
      return `<button class="hcard${id === this.selHero ? ' sel' : ''}${d.locked ? ' locked' : ''}" data-hero="${id}">
        ${portrait(d)}<b>${d.name.split(' ').pop()}</b>${d.locked ? '<em>скоро</em>' : ''}
      </button>`;
    }).join('');

    const d = HEROES[this.selHero];
    const stat = (label: string, value: string): string => `<div><b>${value}</b><span>${label}</span></div>`;
    const abilities = ABILITY_SLOTS.map((slot) => {
      const a = d.abilities[slot];
      const icon = d.locked ? `<i class="ic blank">${KEYS[slot]}</i>` : abilIcon(a);
      return `<div class="ha">
        <div class="ha-ic${slot === 'r' ? ' ult' : ''}">${icon}</div>
        <div class="ha-body">
          <div class="ha-name">${a.name} ${typeTag(a.type)}</div>
          <div class="ha-text">${abilityText(a)} <small>${num(a.cooldown)} с</small></div>
        </div>
      </div>`;
    }).join('');
    el('heroInfo').innerHTML = `
      <div class="hi-head">
        <div class="hi-port">${portrait(d)}</div>
        <div class="hi-title">
          <div class="kicker">${d.legion} · ${d.difficulty}</div>
          <h2>${d.name}</h2>
          <div class="hi-role">${d.title}. ${d.role}.</div>
        </div>
      </div>
      <div class="hi-stats">
        ${stat('здоровье', String(d.hp))}
        ${stat('броня', num(d.armor))}
        ${stat('урон', String(d.damage))}
        ${stat('удар раз в', `${num(d.attackInterval)} с`)}
        ${stat(heroClasses(d).map((c) => CLASS_NAME[c]).join(' · '), String(d.attackRange))}
        <div class="wide"><b>${typeTag(d.attackType)}</b><span>${d.attackName}</span></div>
      </div>
      <div class="hi-innate"><b>${d.innate.name}.</b> ${d.innate.text}</div>
      <div class="hi-abils">${abilities}</div>
      <div class="hi-foot">
        <div class="hi-how">Левый палец — бег. ${d.shotSpeed ? 'Стой на месте, чтобы стрелять. ' : ''}Справа — способности.</div>
        <button class="big-btn" data-go="1"${d.locked ? ' disabled' : ''}>${d.locked ? 'Скоро' : 'Выбрать'}</button>
      </div>`;
  }

  // ───────────────────────── первая пассивка ─────────────────────────

  showPassivePick(world: World | null): void {
    el('ovPassive').hidden = !world;
    if (!world) return;
    const hero = world.hero.def;
    this.selPassive = null;
    el<HTMLButtonElement>('btnPickGo').disabled = true;
    el('pickKicker').textContent = `${hero.name} · ${hero.legion}`;
    el('pickRow').innerHTML = world.passiveOffer.map((id) => this.passiveCard(id, 1, hero.id)).join('');
  }

  private passiveCard(id: PassiveId, level: number, hero: HeroId): string {
    const p = PASSIVES[id];
    return `<button class="pcard" data-passive="${id}">
      <div class="pcard-ic">${passiveIcon(id)}</div>
      <b>${p.name}</b>
      <span>${passiveText(p, level)}</span>
      ${p.cost ? `<em>Цена: ${p.cost.toLowerCase()}</em>` : ''}
      ${p.best?.includes(hero) ? '<i class="fit">Подходит герою</i>' : ''}
    </button>`;
  }

  // ───────────────────────── лагерь ─────────────────────────

  showCamp(world: World | null): void {
    el('ovCamp').hidden = !world;
    if (!world) return;
    this.world = world;
    this.campSel = null;
    this.renderCamp();
  }

  private campClick(e: Event): void {
    const world = this.world;
    if (!world?.camp) return;
    this.actions.unlockAudio();
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!t) return;
    const i = Number(t.dataset.i ?? 0);
    let ok: boolean | null = null;
    switch (t.dataset.act) {
      case 'shop': this.campSel = { kind: 'shop', i }; break;
      case 'own': this.campSel = { kind: 'own', i }; break;
      case 'upg': this.campSel = { kind: 'upg', i }; break;
      case 'pas': this.campSel = { kind: 'pas', i }; break;
      case 'pact': this.campSel = { kind: 'pact', i }; break;
      case 'heal': this.campSel = { kind: 'heal' }; break;
      case 'stim': this.campSel = { kind: 'stim', stim: t.dataset.stim as 'haste' | 'armor' }; break;
      case 'reroll':
        ok = world.rerollArsenal();
        if (ok) this.campSel = null;
        break;
      case 'buy': {
        const s = this.campSel;
        if (s?.kind === 'shop') ok = world.buyItem(s.i);
        else if (s?.kind === 'upg') ok = world.buyPassive(s.i);
        else if (s?.kind === 'heal') ok = world.campHeal();
        else if (s?.kind === 'stim') ok = world.buyStim(s.stim);
        else if (s?.kind === 'own') ok = world.sellItem(s.i);
        else if (s?.kind === 'pact') ok = world.takePact(s.i);
        if (ok) this.campSel = null;
        break;
      }
      case 'leave':
        this.actions.leaveCamp();
        return;
    }
    if (ok === null) this.actions.sfx('tap');
    else this.actions.sfx(ok ? 'coin' : 'deny');
    this.renderCamp();
  }

  private renderCamp(): void {
    const world = this.world;
    const camp = world?.camp;
    if (!world || !camp) return;
    const h = world.hero;
    const sel = this.campSel;
    const is = (kind: string, i = 0): string => (sel && sel.kind === kind && ('i' in sel ? sel.i === i : true) ? ' sel' : '');

    const shop = camp.arsenal
      .map((id, i) => {
        if (!id) return '<div class="tile sold"><span>куплено</span></div>';
        const it = ITEMS[id];
        return `<button class="tile${is('shop', i)}${h.gold < it.price ? ' poor' : ''}" data-act="shop" data-i="${i}">
          ${itemIcon(id)}<b>${it.name}</b>${itemFor(id)}<em>${it.price}</em></button>`;
      })
      .join('');

    let side = '';
    if (camp.upgrades) {
      side += `<div class="camp-box"><div class="camp-title">Лавка улучшений <small>пассивки</small></div><div class="tiles">${camp.upgrades
        .map((u, i) => {
          if (u.taken) return '<div class="tile sold"><span>взято</span></div>';
          const owned = world.passive(u.id);
          const price = world.passivePrice(u.id);
          return `<button class="tile pas${is('upg', i)}${h.gold < price ? ' poor' : ''}" data-act="upg" data-i="${i}">
            ${passiveIcon(u.id)}<b>${PASSIVES[u.id].name}${owned ? ' II' : ''}</b><em>${price}</em></button>`;
        })
        .join('')}</div></div>`;
    }
    if (camp.trader) {
      const tr = camp.trader;
      side += `<div class="camp-box"><div class="camp-title">Вольный торговец <small>одна сделка</small></div><div class="tiles">${
        tr.taken
          ? '<div class="tile sold"><span>сделка заключена</span></div>'
          : tr.offers
              .map((id, i) => `<button class="tile pact${is('pact', i)}" data-act="pact" data-i="${i}">${pactIcon(id)}<b>${PACTS[id].name}</b><em class="free">сделка</em></button>`)
              .join('')
      }</div></div>`;
    }
    if (camp.apothecary) {
      const ap = camp.apothecary;
      const stimSel = (k: string): string => (sel?.kind === 'stim' && sel.stim === k ? ' sel' : '');
      side += `<div class="camp-box"><div class="camp-title">Апотекарион <small>лечение</small></div><div class="tiles">
        ${ap.healed ? '<div class="tile sold"><span>вылечен</span></div>' : `<button class="tile apo${is('heal')}" data-act="heal"><i class="glyph heal">+</i><b>Лечение 50%</b><em class="free">даром</em></button>`}
        ${ap.stim ? '<div class="tile sold"><span>стим принят</span></div>' : `
          <button class="tile apo${stimSel('haste')}${h.gold < STIM_PRICE ? ' poor' : ''}" data-act="stim" data-stim="haste"><i class="glyph">»</i><b>Стим ярости</b><em>${STIM_PRICE}</em></button>
          <button class="tile apo${stimSel('armor')}${h.gold < STIM_PRICE ? ' poor' : ''}" data-act="stim" data-stim="armor"><i class="glyph">◆</i><b>Стим стойкости</b><em>${STIM_PRICE}</em></button>`}
      </div></div>`;
    }

    const own =
      Array.from({ length: ITEM_SLOTS }, (_, i) => {
        const id = h.items[i];
        return id
          ? `<button class="slot${is('own', i)}" data-act="own" data-i="${i}">${itemIcon(id)}</button>`
          : '<div class="slot empty"></div>';
      }).join('') +
      '<i class="sep"></i>' +
      Array.from({ length: PASSIVE_SLOTS }, (_, i) => {
        const p = h.passives[i];
        return p
          ? `<button class="slot pas${p.level >= 2 ? ' two' : ''}${is('pas', i)}" data-act="pas" data-i="${i}">${passiveIcon(p.id)}</button>`
          : '<div class="slot pas empty"></div>';
      }).join('');

    el('camp').innerHTML = `
      <div class="camp-top">
        <div>
          <div class="kicker">${world.currentRound?.name ?? ''} пройден · +${camp.reward} реквизиций</div>
          <h2>Лагерь</h2>
        </div>
        <div class="camp-hp"><div class="hp"><i style="width:${((h.hp / h.maxHp) * 100).toFixed(1)}%"></i><b>${Math.ceil(h.hp)} / ${Math.round(h.maxHp)}</b></div>
          <span>${h.def.name} · уровень ${h.level} · жизней ${h.lives}</span></div>
        <div class="gold big">${h.gold}</div>
      </div>
      <div class="camp-mid">
        <div class="camp-box grow">
          <div class="camp-title">Арсенал <small>снаряжение</small>
            <button class="mini-btn${h.gold < camp.rerollPrice ? ' poor' : ''}" data-act="reroll">Обновить · ${camp.rerollPrice}</button></div>
          <div class="tiles">${shop}</div>
        </div>
        ${side}
      </div>
      <div class="camp-detail">${this.campDetail(world)}</div>
      <div class="camp-bot">
        <div class="own">${own}</div>
        <button class="big-btn" data-act="leave">В бой · ${camp.next.name}</button>
      </div>`;
  }

  /** Полоса с описанием выбранного товара и кнопкой покупки. */
  private campDetail(world: World): string {
    const camp = world.camp!;
    const h = world.hero;
    const s = this.campSel;
    const box = (icon: string, name: string, sub: string, text: string, btn: string): string =>
      `<div class="cd-ic">${icon}</div><div class="cd-body"><div class="cd-name">${name} <small>${sub}</small></div><div class="cd-text">${text}</div></div>${btn}`;
    const buy = (label: string, can: boolean, why = ''): string =>
      can ? `<button class="big-btn buy" data-act="buy">${label}</button>` : `<div class="cd-no">${why}</div>`;

    if (!s) return '<div class="cd-empty">Нажми на товар, чтобы прочитать о нём и купить. Свой предмет можно продать за полцены.</div>';
    if (s.kind === 'shop') {
      const id = camp.arsenal[s.i];
      if (!id) return '';
      const it = ITEMS[id];
      const full = h.items.length >= ITEM_SLOTS;
      return box(itemIcon(id), it.name + ' ' + itemFor(id), it.stat, it.text, buy(`Купить · ${it.price}`, !full && h.gold >= it.price, full ? 'Нет места: 6 предметов' : 'Не хватает реквизиций'));
    }
    if (s.kind === 'own') {
      const id = h.items[s.i];
      if (!id) return '';
      const it = ITEMS[id];
      return box(itemIcon(id), it.name, it.stat, it.text, `<button class="big-btn buy ghost" data-act="buy">Продать · +${Math.floor(it.price / 2)}</button>`);
    }
    if (s.kind === 'upg') {
      const u = camp.upgrades?.[s.i];
      if (!u) return '';
      const p = PASSIVES[u.id];
      const owned = world.passive(u.id);
      const price = world.passivePrice(u.id);
      const full = owned === 0 && h.passives.length >= PASSIVE_SLOTS;
      const text = passiveText(p, owned ? 2 : 1) + (p.cost ? ` <em>Цена: ${p.cost.toLowerCase()}.</em>` : '');
      return box(passiveIcon(u.id), p.name, owned ? 'улучшение до II уровня' : 'новая пассивка', text,
        buy(`${owned ? 'Улучшить' : 'Взять'} · ${price}`, !full && h.gold >= price, full ? 'Нет места: 4 пассивки' : 'Не хватает реквизиций'));
    }
    if (s.kind === 'pas') {
      const own = h.passives[s.i];
      if (!own) return '';
      const p = PASSIVES[own.id];
      return box(passiveIcon(own.id), p.name, `уровень ${own.level >= 2 ? 'II' : 'I'}`, passiveText(p, own.level) + (p.cost ? ` <em>Цена: ${p.cost.toLowerCase()}.</em>` : ''), '');
    }
    if (s.kind === 'pact') {
      const id = camp.trader?.offers[s.i];
      if (!id || !camp.trader) return '';
      const p = PACTS[id];
      const blocked = id === 'blood' && h.lives <= 1;
      return box(pactIcon(id), p.name, p.instant ? 'сразу' : 'до конца забега', `<b class="good">${p.good}</b> <em>Цена: ${p.bad.toLowerCase()}</em>`,
        buy('Заключить', !camp.trader.taken && !blocked, blocked ? 'Последнюю жизнь не отдать' : 'Сделка уже заключена'));
    }
    if (s.kind === 'heal') {
      return box('<i class="glyph heal">+</i>', 'Лечение', 'раз за лагерь', 'Апотекарий возвращает половину здоровья.', buy('Лечиться', true));
    }
    const haste = s.stim === 'haste';
    return box(`<i class="glyph">${haste ? '»' : '◆'}</i>`, haste ? 'Стим ярости' : 'Стим стойкости', 'на следующий раунд',
      haste ? 'Скорость атаки +20% на весь следующий раунд.' : 'Броня +20% на весь следующий раунд.',
      buy(`Принять · ${STIM_PRICE}`, h.gold >= STIM_PRICE, 'Не хватает реквизиций'));
  }

  // ───────────────────────── окна ─────────────────────────

  /** Иконки собранного билда с подписями. */
  private buildHtml(world: World): string {
    const h = world.hero;
    const pas = h.passives
      .map((p) => `<div class="bl"><span class="bi pas${p.level >= 2 ? ' two' : ''}">${passiveIcon(p.id)}</span>${PASSIVES[p.id].name}${p.level >= 2 ? ' II' : ''}</div>`)
      .join('');
    const items = h.items.map((id) => `<div class="bl"><span class="bi">${itemIcon(id)}</span>${ITEMS[id].name}</div>`).join('');
    const pacts = h.pacts.map((id) => `<div class="bl"><span class="bi pact">${pactIcon(id)}</span>${PACTS[id].name}</div>`).join('');
    return pas + items + pacts;
  }

  showPause(on: boolean, world?: World): void {
    el('ovPause').hidden = !on;
    if (!on || !world) return;
    const h = world.hero;
    const rows = ABILITY_SLOTS.map((slot) => {
      const def = h.def.abilities[slot];
      const lvl = h.abilities[slot].level;
      return `<div class="pa">
        <div class="pa-ic">${abilIcon(def)}</div>
        <div><div class="pa-name">${def.name} ${typeTag(def.type)} <small>${lvl > 0 ? `ур. ${lvl}` : 'не изучена'} · ${num(def.cooldown)} с</small></div>
        <div class="pa-text">${abilityText(def, lvl)}</div></div>
      </div>`;
    }).join('');
    el('pauseAbilities').innerHTML =
      `<div class="pa"><div class="pa-ic innate">★</div><div><div class="pa-name">${h.def.innate.name} <small>врождённая</small></div><div class="pa-text">${h.def.innate.text}</div></div></div>` + rows;
    el('pauseBuild').innerHTML = this.buildHtml(world);
    el('pauseStats').innerHTML = this.statsHtml(world);
  }

  private statsHtml(world: World): string {
    const h = world.hero;
    const cell = (label: string, value: string): string => `<div><b>${value}</b><span>${label}</span></div>`;
    return (
      cell('время', fmtTime(world.time)) +
      cell('уровень', String(h.level)) +
      cell('убито', String(world.stats.kills)) +
      cell('атака', String(Math.round(h.damage))) +
      cell('броня', num(h.armor)) +
      cell('реквизиции', String(h.gold))
    );
  }

  showTalent(options: [TalentDef, TalentDef] | null): void {
    el('ovTalent').hidden = !options;
    if (!options) return;
    const row = el('talentRow');
    row.innerHTML = options
      .map((t) => `<button class="talent-card" data-id="${t.id}"><b>${t.name}</b><span>${t.text}</span></button>`)
      .join('');
    row.querySelectorAll<HTMLElement>('.talent-card').forEach((card) => {
      card.addEventListener('click', () => this.actions.talent(card.dataset.id!));
    });
  }

  showOver(world: World | null, best: number, isRecord: boolean): void {
    el('ovOver').hidden = !world;
    if (!world) return;
    const round = world.currentRound?.name ?? '';
    const by = world.stats.byType;
    const total = Math.max(1, by.phys + by.warp + by.pure);
    const share = (t: DamageType): string =>
      `<div><b class="dt-text-${t}">${Math.round((by[t] / total) * 100)}%</b><span>${DAMAGE_NAME[t].toLowerCase()}</span></div>`;
    el('overKicker').textContent = world.stats.captainKilled ? `Капитан повержен. Дошёл до: ${round}` : `Дошёл до: ${round}`;
    el('overTitle').textContent = `${HEROES[this.heroId].name.split(' ').pop()} пал`;
    el('overStats').innerHTML =
      this.statsHtml(world) +
      `<div class="wide3"><b>${Math.round(world.stats.dealt)}</b><span>нанесено урона</span></div>` +
      share('phys') + share('warp') + share('pure') +
      `<div class="wide ${isRecord ? 'record' : ''}"><b>${fmtTime(best)}</b><span>${isRecord ? 'новый рекорд' : 'лучшее время'}</span></div>`;
    el('overBuild').innerHTML = this.buildHtml(world);
  }
}
