import { useRef, useState } from 'react';
import { NATIONS } from '../data/nations';
import { PHASE_NAMES, RULES } from '../data/rules';
import { OPEN, STANDARD, type ScenarioDef } from '../data/scenarios/standard';
import { SIDE_NAMES, timeOf, type GameState, type NewGameOptions } from '../engine/game';
import type { Side } from '../engine/types';
import { loadText, type LoadedGame } from './saves';

export type Bots = Record<Side, boolean>;

const MODES: { id: string; label: string; note: string; bots: Bots }[] = [
  { id: 'attacker', label: 'За Атакующего', note: 'против бота-Обороны', bots: { attacker: false, defender: true } },
  { id: 'defender', label: 'За Оборону', note: 'против бота-Атакующего', bots: { attacker: true, defender: false } },
  { id: 'hotseat', label: 'Вдвоём', note: 'за одним экраном, с передачей хода', bots: { attacker: false, defender: false } },
  { id: 'bots', label: 'Бот против бота', note: 'посмотреть, как играют боты', bots: { attacker: true, defender: true } },
];

const MAPS: { scenario: ScenarioDef; label: string; note: string }[] = [
  { scenario: OPEN, label: 'Открытая местность', note: 'Без реки: фронт открыт по всей ширине, танкам есть где развернуться' },
  { scenario: STANDARD, label: 'С рекой', note: 'Река через центр, два моста; переправы наводят сапёры' },
];

const DURATIONS: { days: number | null; label: string; note: string }[] = [
  { days: 10, label: '10 суток', note: '30 раундов, быстрая партия' },
  { days: 15, label: '15 суток', note: '45 раундов, по сценарию' },
  { days: 20, label: '20 суток', note: '60 раундов, у Атакующего больше времени' },
  { days: null, label: 'Без лимита', note: 'до штаба или слома духа' },
];

export function modeLabel(bots: Bots): string {
  return MODES.find((m) => m.bots.attacker === bots.attacker && m.bots.defender === bots.defender)!.label;
}

/** «Сутки 3 из 15, день · ходит Оборона» — кратко, где остановилась партия. */
export function describeGame(state: GameState): string {
  if (state.phase === 'setup') return `Подготовка к бою · расставляет ${SIDE_NAMES[state.active]}`;
  if (state.phase === 'prep') return 'Подготовка к бою · артподготовка';
  const { day, part } = timeOf(state);
  return `Сутки ${day}${state.days !== null ? ` из ${state.days}` : ''}, ${PHASE_NAMES[part].toLowerCase()} · ходит ${SIDE_NAMES[state.active]}`;
}

function savedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

function randomSeed() {
  return Math.floor(Math.random() * 900000) + 100000;
}

/** Сид из адреса (?seed=123) — чтобы повторить партию. */
function initialSeed() {
  const fromUrl = Number(new URLSearchParams(window.location.search).get('seed'));
  return Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : randomSeed();
}

export function StartMenu({
  onStart,
  saved,
  onResume,
}: {
  onStart: (options: NewGameOptions, bots: Bots) => void;
  /** Автосейв незаконченной партии, если есть. */
  saved: LoadedGame | null;
  onResume: (game: LoadedGame) => void;
}) {
  const [mode, setMode] = useState('attacker');
  const [loadError, setLoadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      onResume(loadText(await file.text()));
    } catch (e) {
      setLoadError((e as Error).message);
    }
    if (fileInput.current) fileInput.current.value = '';
  }

  const [days, setDays] = useState<number | null>(STANDARD.days);
  const [scenario, setScenario] = useState<ScenarioDef>(OPEN);
  const [setup, setSetup] = useState(true);
  const [seed, setSeed] = useState(initialSeed);

  return (
    <main className="menu">
      <section className="menu__box">
        <div className="menu__saves">
          {saved && (
            <div className="menu__resume">
              <div>
                <b>Незаконченная партия</b>
                <small>
                  {describeGame(saved.state)} · {modeLabel(saved.bots)} · сид {saved.state.seed}
                  {savedTime(saved.savedAt) && ` · сохранено ${savedTime(saved.savedAt)}`}
                </small>
              </div>
              <button className="btn" onClick={() => onResume(saved)}>
                Продолжить
              </button>
            </div>
          )}
          <p className="menu__load">
            <button className="btn btn--link" onClick={() => fileInput.current?.click()}>
              Загрузить партию из файла…
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                setLoadError(null);
                void onFile(e.target.files?.[0]);
              }}
            />
            {loadError && <span className="menu__error">{loadError}</span>}
          </p>
        </div>

        <p className="menu__kicker">Сценарий «{scenario.name}»</p>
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
          <legend>Карта</legend>
          <div className="menu__options menu__options--two">
            {MAPS.map((m) => (
              <label key={m.scenario.id} className={`menu__option${scenario.id === m.scenario.id ? ' is-active' : ''}`}>
                <input type="radio" name="map" checked={scenario.id === m.scenario.id} onChange={() => setScenario(m.scenario)} />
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
              <small>Оборона расставляет силы и {RULES.fortificationPoints} очков укреплений, Атакующий — свои силы, затем артподготовка</small>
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

        <button className="btn menu__start" onClick={() => onStart({ scenario, days, setup, seed }, MODES.find((m) => m.id === mode)!.bots)}>
          Начать
        </button>
      </section>
    </main>
  );
}
