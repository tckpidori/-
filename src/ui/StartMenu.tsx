import { useState } from 'react';
import { NATIONS } from '../data/nations';
import { STANDARD } from '../data/scenarios/standard';
import type { NewGameOptions } from '../engine/game';
import type { Side } from '../engine/types';

export type Bots = Record<Side, boolean>;

const MODES: { id: string; label: string; note: string; bots: Bots }[] = [
  { id: 'attacker', label: 'За Атакующего', note: 'против бота-Обороны', bots: { attacker: false, defender: true } },
  { id: 'defender', label: 'За Оборону', note: 'против бота-Атакующего', bots: { attacker: true, defender: false } },
  { id: 'hotseat', label: 'Вдвоём', note: 'за одним экраном, с передачей хода', bots: { attacker: false, defender: false } },
  { id: 'bots', label: 'Бот против бота', note: 'посмотреть, как играют боты', bots: { attacker: true, defender: true } },
];

const DURATIONS: { days: number | null; label: string; note: string }[] = [
  { days: 10, label: '10 суток', note: '30 раундов, быстрая партия' },
  { days: 15, label: '15 суток', note: '45 раундов, по сценарию' },
  { days: 20, label: '20 суток', note: '60 раундов, у Атакующего больше времени' },
  { days: null, label: 'Без лимита', note: 'до штаба или слома духа' },
];

function randomSeed() {
  return Math.floor(Math.random() * 900000) + 100000;
}

/** Сид из адреса (?seed=123) — чтобы повторить партию. */
function initialSeed() {
  const fromUrl = Number(new URLSearchParams(window.location.search).get('seed'));
  return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : randomSeed();
}

export function StartMenu({ onStart }: { onStart: (options: NewGameOptions, bots: Bots) => void }) {
  const [mode, setMode] = useState('attacker');
  const [days, setDays] = useState<number | null>(STANDARD.days);
  const [setup, setSetup] = useState(true);
  const [seed, setSeed] = useState(initialSeed);

  return (
    <main className="menu">
      <section className="menu__box">
        <p className="menu__kicker">Сценарий «{STANDARD.name}»</p>
        <h2 className="menu__title">Новая партия</h2>
        <p className="menu__sides">
          <span className="menu__side menu__side--attacker">Атакующий — {NATIONS.su.name}</span>
          <span className="menu__vs">против</span>
          <span className="menu__side menu__side--defender">Оборона — {NATIONS.de.name}</span>
        </p>

        <fieldset className="menu__group">
          <legend>Режим</legend>
          <div className="menu__options">
            {MODES.map((m) => (
              <label key={m.id} className={`menu__option${mode === m.id ? ' is-active' : ''}`}>
                <input type="radio" name="mode" checked={mode === m.id} onChange={() => setMode(m.id)} />
                <b>{m.label}</b>
                <small>{m.note}</small>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="menu__group">
          <legend>Длительность</legend>
          <div className="menu__options">
            {DURATIONS.map((d) => (
              <label key={d.label} className={`menu__option${days === d.days ? ' is-active' : ''}`}>
                <input type="radio" name="days" checked={days === d.days} onChange={() => setDays(d.days)} />
                <b>{d.label}</b>
                <small>{d.note}</small>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="menu__group">
          <legend>Начало</legend>
          <div className="menu__options menu__options--two">
            <label className={`menu__option${setup ? ' is-active' : ''}`}>
              <input type="radio" name="setup" checked={setup} onChange={() => setSetup(true)} />
              <b>Подготовка к бою</b>
              <small>Оборона расставляет силы и 12 очков укреплений, Атакующий — свои силы, затем артподготовка</small>
            </label>
            <label className={`menu__option${!setup ? ' is-active' : ''}`}>
              <input type="radio" name="setup" checked={!setup} onChange={() => setSetup(false)} />
              <b>Сразу в бой</b>
              <small>Стандартная расстановка, без артподготовки</small>
            </label>
          </div>
        </fieldset>

        <p className="menu__seed">
          Сид партии: <b>{seed}</b>{' '}
          <button className="btn btn--link" onClick={() => setSeed(randomSeed())}>
            другой
          </button>
          <small>Сид задаёт погоду и порядок карт в колодах: с тем же сидом партия повторится.</small>
        </p>

        <button className="btn menu__start" onClick={() => onStart({ days, setup, seed }, MODES.find((m) => m.id === mode)!.bots)}>
          Начать
        </button>
      </section>
    </main>
  );
}
