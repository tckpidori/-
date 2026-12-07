import { ABILITY_SLOTS, type AbilitySlot, type TalentDef } from '../data/hero';
import { ROUNDS } from '../data/rounds';
import type { Aim, MoveInput, World } from '../sim/World';

/**
 * Интерфейс поверх игры — обычный HTML. Он чёткий на любом экране,
 * а нажатия правильно работают, даже когда сцена повёрнута под вертикальный телефон.
 */

export interface HudActions {
  cast(slot: AbilitySlot, aim?: Aim): void;
  level(slot: AbilitySlot): void;
  start(): void;
  restart(): void;
  pause(on: boolean): void;
  talent(id: string): void;
  toggleSound(): boolean;
  /** Перевод координат касания в систему сцены (учитывает поворот). */
  toLocal(clientX: number, clientY: number): { x: number; y: number };
  unlockAudio(): void;
}

const ICONS: Record<AbilitySlot, string> = {
  // Круговой взмах.
  q: '<svg viewBox="0 0 48 48"><path d="M24 7a17 17 0 1 1-15.6 10.3" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M3 15l7 9 6-10z" fill="currentColor"/><circle cx="24" cy="24" r="4.5" fill="currentColor"/></svg>',
  // Прыжок по дуге и удар о землю.
  w: '<svg viewBox="0 0 48 48"><path d="M6 34C12 10 30 8 37 26" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M30 24l9 9 3-13z" fill="currentColor"/><path d="M22 41h22M27 36l-4 5M40 36l3 5" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>',
  // Рёв: волны от пасти.
  e: '<svg viewBox="0 0 48 48"><path d="M8 16l10 8-10 8z" fill="currentColor"/><path d="M24 14a14 14 0 0 1 0 20M31 8a22 22 0 0 1 0 32M38 3a30 30 0 0 1 0 42" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/></svg>',
  // Череп в ярости.
  r: '<svg viewBox="0 0 48 48"><path d="M24 5c-10 0-17 7-17 16 0 6 3 10 7 12v6h20v-6c4-2 7-6 7-12 0-9-7-16-17-16z" fill="currentColor"/><path d="M13 19l9 3-6 5zM35 19l-9 3 6 5z" fill="#1a0504"/><path d="M19 39v-5M24 39v-5M29 39v-5" stroke="#1a0504" stroke-width="2.5"/><path d="M24 26l-2.5 5h5z" fill="#1a0504"/></svg>',
};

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

interface AbilityEls {
  root: HTMLElement;
  btn: HTMLElement;
  plus: HTMLElement;
  cdNum: HTMLElement;
  pips: HTMLElement;
  lock: HTMLElement;
  state: string;
}

export class Hud {
  readonly move: MoveInput = { mx: 0, my: 0 };
  aim: Aim | null = null;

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

  constructor(private actions: HudActions) {
    this.root = el('hud');
    this.root.innerHTML = this.template();
    for (const slot of ABILITY_SLOTS) {
      const root = this.root.querySelector<HTMLElement>(`.ab[data-slot="${slot}"]`)!;
      this.abil[slot] = {
        root,
        btn: root.querySelector<HTMLElement>('.ab-btn')!,
        plus: root.querySelector<HTMLElement>('.ab-plus')!,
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
  }

  private template(): string {
    const ab = (slot: AbilitySlot): string => `
      <div class="ab ab-${slot}" data-slot="${slot}">
        <button class="ab-plus" data-plus="${slot}" aria-label="Улучшить">+</button>
        <div class="ab-btn" data-cast="${slot}">
          <div class="ab-icon">${ICONS[slot]}</div>
          <div class="ab-cd"></div>
          <span class="ab-cdnum"></span>
          <span class="ab-lock"></span>
          <span class="ab-key">${KEYS[slot]}</span>
        </div>
        <div class="ab-pips"></div>
      </div>`;
    return `
      <div class="fx-vignette"></div>
      <div class="fx-rage" id="fxRage"></div>
      <div class="fx-hurt" id="fxHurt"></div>

      <div id="stickZone"></div>
      <div class="stick" id="stick"><div class="stick-knob" id="stickKnob"></div></div>

      <div class="top-left">
        <div class="lvl"><span id="lvl">1</span></div>
        <div class="bars">
          <div class="hero-name">КХАРН <span id="nails" class="nails"></span></div>
          <div class="hp" id="hp"><i id="hpFill"></i><b id="hpText"></b></div>
          <div class="xp"><i id="xpFill"></i></div>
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
        <button class="icon-btn" id="btnSound" aria-label="Звук"></button>
        <button class="icon-btn" id="btnPause" aria-label="Пауза"><svg viewBox="0 0 24 24"><rect x="5" y="4" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="currentColor"/></svg></button>
      </div>

      <div class="abilities">${ABILITY_SLOTS.map(ab).join('')}</div>

      <div class="banner" id="banner"><div class="banner-title" id="bannerTitle"></div><div class="banner-sub" id="bannerSub"></div></div>
      <div class="toast" id="toast"></div>
      <div class="hint" id="hint"></div>

      <div class="overlay" id="ovStart">
        <div class="panel start">
          <div class="start-main">
            <div class="kicker">Прототип боя · Этап 0</div>
            <h1>КЛЯТВА ТЕРРЫ</h1>
            <div class="hero-card">
              <div class="hero-card-name">Кхарн <small>Восьмой капитан</small></div>
              <p><b>Гвозди Мясника.</b> Чем меньше здоровья, тем быстрее он бьёт: до +100% при 10% ОЗ.</p>
            </div>
            <button class="big-btn" id="btnStart">В БОЙ</button>
            <div class="rotate-note" id="rotateNote">Держи телефон горизонтально</div>
          </div>
          <ul class="how">
            <li><i class="how-ic how-move"></i><span><b>Левый палец</b> — движение. Коснись экрана в любом месте слева.</span></li>
            <li><i class="how-ic how-hit"></i><span><b>Стой на месте</b>, чтобы бить: атака идёт сама, движение её сбивает.</span></li>
            <li><i class="how-ic how-ab"></i><span><b>Справа способности.</b> Нажми «+», чтобы вложить очко уровня. Прыжок можно потянуть и прицелиться.</span></li>
            <li><i class="how-ic how-red"></i><span><b>Красные зоны</b> — удар врага. Уйди до того, как зона заполнится.</span></li>
          </ul>
        </div>
      </div>

      <div class="overlay" id="ovPause" hidden>
        <div class="panel pause">
          <h2>Пауза</h2>
          <div class="pause-grid" id="pauseAbilities"></div>
          <div class="pause-stats" id="pauseStats"></div>
          <div class="row">
            <button class="big-btn ghost" id="btnRestart">Заново</button>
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
          <h2 id="overTitle">Кхарн пал</h2>
          <div class="over-stats" id="overStats"></div>
          <button class="big-btn" id="btnAgain">Ещё раз</button>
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
      this.dismissHint();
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
        if (slot !== 'w') {
          this.actions.cast(slot);
          return;
        }
        // Прыжок: короткое нажатие — в ближайшего врага, протяжка — ручной прицел.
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
        this.aim = { dx: dx / d, dy: dy / d, power: Math.min(1, d / full) };
      });
      const finish = (e: PointerEvent, fire: boolean): void => {
        a.btn.classList.remove('down');
        if (e.pointerId !== this.aimPointer || this.aimSlot !== slot) return;
        const aim = this.aim;
        this.aim = null;
        this.aimPointer = -1;
        this.aimSlot = null;
        if (fire) this.actions.cast(slot, aim ?? undefined);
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
    tap('btnStart', () => this.actions.start());
    tap('btnPause', () => this.actions.pause(true));
    tap('btnResume', () => this.actions.pause(false));
    tap('btnRestart', () => this.actions.restart());
    tap('btnAgain', () => this.actions.restart());
    tap('btnSound', () => this.setSoundIcon(this.actions.toggleSound()));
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
        this.dismissHint();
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
    this.set('hpt', `${Math.ceil(h.hp)} / ${h.maxHp}`, (v) => (el('hpText').textContent = v));
    this.set('hplow', hpFrac < 0.3 && !h.dead ? '1' : '', (v) => el('hp').classList.toggle('low', v === '1'));
    this.set('xpw', ((h.xp / h.xpNext) * 100).toFixed(1), (v) => (el('xpFill').style.width = `${v}%`));

    const nails = Math.round(world.nailsBonus() * 100);
    this.set('nails', nails >= 5 ? `Гвозди +${nails}%` : '', (v) => (el('nails').textContent = v));

    this.set('rage', world.raging ? '1' : '', (v) => el('fxRage').classList.toggle('on', v === '1'));
    this.set('hurt', world.time - h.hurtAt < 0.18 ? '1' : '', (v) => el('fxHurt').classList.toggle('on', v === '1'));

    // Раунд, таймер, полоска капитана.
    const def = world.currentRound;
    let name = def?.name ?? '';
    let timer = '';
    if (world.phase === 'break') {
      const next = ROUNDS[Math.min(world.roundIndex + 1, ROUNDS.length - 1)];
      name = world.roundIndex < 0 ? 'Приготовься' : 'Передышка';
      timer = next.name;
    } else if (world.phase === 'cleanup') {
      timer = 'Добей врагов';
    } else if (def) {
      const left = world.roundLeft();
      if (left >= 0) timer = fmtTime(left);
      else if (!def.captain) timer = fmtTime(world.roundTime);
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
      const def = h.def.abilities[slot];
      const can = world.canLevel(slot);
      const cdFrac = st.cd > 0 ? st.cd / st.cdMax : 0;
      const active: boolean = slot === 'r' && world.raging;
      const state = [
        st.level,
        can ? 1 : 0,
        st.cd > 0 ? Math.ceil(st.cd) : 0,
        Math.round(cdFrac * 60),
        active ? 1 : 0,
        h.leap ? 1 : 0,
      ].join('|');
      if (state === a.state) continue;
      const wasCooling = a.root.classList.contains('cooling');
      a.state = state;
      a.root.classList.toggle('locked', st.level === 0);
      a.root.classList.toggle('can-level', can);
      a.root.classList.toggle('cooling', st.cd > 0);
      a.root.classList.toggle('active', !!active);
      a.btn.style.setProperty('--cd', String(cdFrac));
      a.cdNum.textContent = st.cd > 0 ? String(Math.ceil(st.cd)) : '';
      a.lock.textContent = st.level === 0 && slot === 'r' && h.level < h.def.ultLevels[0] ? `ур. ${h.def.ultLevels[0]}` : '';
      let pips = '';
      for (let i = 0; i < def.maxLevel; i++) pips += `<i class="${i < st.level ? 'on' : ''}"></i>`;
      a.pips.innerHTML = pips;
      if (wasCooling && st.cd <= 0) {
        a.root.classList.remove('ready-flash');
        void a.root.offsetWidth;
        a.root.classList.add('ready-flash');
      }
    }

    // Подсказка новичку: вложить первое очко.
    if (!this.hintShown && h.points > 0 && h.level === 1 && world.time > 0.2) {
      this.hintShown = true;
      this.showHint('Нажми «+» над способностью, чтобы изучить её');
    }
    if (this.hintShown && h.points === 0 && world.time < 30) this.dismissHint();

    if (this.bannerTimer > 0 && now > this.bannerTimer) {
      this.bannerTimer = 0;
      el('banner').classList.remove('on');
    }
    if (this.toastTimer > 0 && now > this.toastTimer) {
      this.toastTimer = 0;
      el('toast').classList.remove('on');
    }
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

  resetForRun(): void {
    this.cache.clear();
    for (const slot of ABILITY_SLOTS) this.abil[slot].state = '';
    this.hintShown = false;
    this.dismissHint();
    this.move.mx = 0;
    this.move.my = 0;
    this.aim = null;
    el('banner').classList.remove('on');
    el('toast').classList.remove('on');
  }

  // ───────────────────────── окна ─────────────────────────

  showStart(on: boolean): void {
    el('ovStart').hidden = !on;
  }

  showPause(on: boolean, world?: World): void {
    el('ovPause').hidden = !on;
    if (!on || !world) return;
    const h = world.hero;
    const rows = ABILITY_SLOTS.map((slot) => {
      const def = h.def.abilities[slot];
      const lvl = h.abilities[slot].level;
      const values = def.values.map((v, i) => `<span class="${i === lvl - 1 ? 'cur' : ''}">${v}</span>`).join(' / ');
      return `<div class="pa">
        <div class="pa-ic">${ICONS[slot]}</div>
        <div><div class="pa-name">${def.name} <small>${lvl > 0 ? `ур. ${lvl}` : 'не изучена'} · ${def.cooldown} с</small></div>
        <div class="pa-text">${def.text.replace('{v}', values)}</div></div>
      </div>`;
    }).join('');
    el('pauseAbilities').innerHTML =
      `<div class="pa"><div class="pa-ic innate">★</div><div><div class="pa-name">${h.def.innate.name} <small>врождённая</small></div><div class="pa-text">${h.def.innate.text}</div></div></div>` + rows;
    el('pauseStats').innerHTML = this.statsHtml(world);
  }

  private statsHtml(world: World): string {
    const h = world.hero;
    const cell = (label: string, value: string): string => `<div><b>${value}</b><span>${label}</span></div>`;
    return (
      cell('время', fmtTime(world.time)) +
      cell('уровень', String(h.level)) +
      cell('убито', String(world.stats.kills)) +
      cell('урон', String(Math.round(world.stats.dealt))) +
      cell('атака', String(h.damage)) +
      cell('броня', h.armor.toFixed(1))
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
    el('overKicker').textContent = world.stats.captainKilled ? 'Капитан повержен. Дальше был бесконечный штурм' : `Дошёл до: ${round}`;
    el('overTitle').textContent = 'Кхарн пал';
    el('overStats').innerHTML =
      this.statsHtml(world) +
      `<div class="wide ${isRecord ? 'record' : ''}"><b>${fmtTime(best)}</b><span>${isRecord ? 'новый рекорд' : 'лучшее время'}</span></div>`;
  }
}
