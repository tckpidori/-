import { useEffect, useMemo, useRef, useState } from 'react';
import { botAction } from '../../bot/bot';
import { COMMANDERS, TRAIT_INFO, TRAITS, type CommandTrait } from '../../data/commanders';
import type { NationId } from '../../data/nations';
import { applyAction, type GameState } from '../../engine/game';
import { Battle, type BattleExtras, type View } from '../../ui/App';
import { art } from '../../ui/art';
import { CardGallery } from '../../ui/CardGallery';
import { portrait } from '../../ui/Commander';
import { play, setSoundOn, soundOn } from '../../ui/sound';
import { readHintsOn, writeHintsOn } from '../../ui/saves';
import { toLocal } from '../battle';
import {
  armyOf,
  canUndo,
  divisionById,
  endDay,
  finishBattle,
  keysHeld,
  march,
  marchTargets,
  NATION_NAME,
  newOperation,
  OP_DAYS,
  sectorScars,
  strike,
  strikeTargets,
  yieldSector,
  type Operation,
} from '../operation';
import { clearOperation, readOperation, writeOperation } from '../save';
import { scenarioOf, SCENARIOS, startForces, type OperationScenario, type ScenarioId } from '../scenarios';
import { at, SECTOR, SECTOR_BY_ID, SECTORS, WORLD } from '../world';
import { BattleDemo } from './BattleDemo';
import { OperationMap } from './OperationMap';
import { OperationRules } from './OperationRules';
import { BattlePrompt, Commanders, DivisionPanel, DivisionRow, EndDialog, ReportDialog, SectorPanel, StrikePanel } from './panels';
import './operation.css';

/** Бой ботами до конца небольшими порциями, чтобы экран не замирал. */
async function autoplay(state: GameState, onRound: (round: number) => void): Promise<GameState> {
  let s = state;
  let steps = 0;
  while (!s.winner && steps < 6000) {
    const until = performance.now() + 30;
    while (!s.winner && performance.now() < until) {
      s = applyAction(s, botAction(s));
      steps += 1;
    }
    onRound(s.round);
    await new Promise((r) => setTimeout(r));
  }
  return s;
}

export function OperationApp() {
  const [op, setOp] = useState<Operation | null>(null);
  const [saved, setSaved] = useState(readOperation);
  const [fighting, setFighting] = useState(false);
  const [view, setView] = useState<View>('map');
  const [hints, setHints] = useState(readHintsOn);
  const [auto, setAuto] = useState<number | null>(null);
  /** Бой пишет сюда каждый ход: состояние операции обновится, когда игрок вернётся на карту. */
  const live = useRef<Operation | null>(null);

  function put(next: Operation) {
    live.current = next;
    setOp(next);
    if (next.phase === 'over') clearOperation();
    else writeOperation(next);
  }

  function begin(player: NationId, scenario: ScenarioId, commander: CommandTrait) {
    put(newOperation(player, 1 + Math.floor(Math.random() * 900000), scenario, commander));
    setFighting(false);
  }

  function finish(state: GameState) {
    setFighting(false);
    put(finishBattle(live.current!, state));
  }

  async function autoBattle(from: Operation, state: GameState) {
    setFighting(false);
    setOp(from);
    live.current = from;
    setAuto(state.round);
    const end = await autoplay(state, setAuto);
    setAuto(null);
    finish(end);
  }

  const battle = op?.battle ?? null;
  const extras = useMemo<BattleExtras | undefined>(() => {
    if (!op || !battle) return undefined;
    const s = SECTOR_BY_ID[battle.target];
    return {
      scars: sectorScars(op.land, battle.target, battle.flip),
      outside: (col, row) => {
        const [x, y] = toLocal(battle.flip, col, row);
        const wx = s.col * SECTOR + x;
        const wy = s.row * SECTOR + y;
        return wx >= 0 && wy >= 0 && wx < WORLD && wy < WORLD ? op.land.terrain[at(wx, wy)] : null;
      },
      onSave: (state) => {
        live.current = { ...live.current!, battle: { ...live.current!.battle!, state } };
        writeOperation(live.current);
      },
      onFinish: finish,
      onAuto: (state) => void autoBattle(live.current!, state),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle?.target, fighting]);

  const pages = view !== 'map' && (
    <div className="oppage">
      <header className="topbar">
        <h1 className="topbar__title">{view === 'cards' ? 'Карточки' : 'Правила'}</h1>
        <button className="btn btn--primary" onClick={() => setView('map')}>
          {fighting ? 'К бою' : op ? 'К операции' : 'Назад'}
        </button>
      </header>
      {view === 'cards' ? <CardGallery /> : <OperationRules />}
    </div>
  );

  if (!op)
    return (
      <div className="app">
        {pages || (
          <StartScreen
            saved={saved}
            onResume={() => {
              put(saved!);
            }}
            onStart={begin}
            onRules={() => setView('rules')}
          />
        )}
      </div>
    );

  if (fighting && battle && extras)
    return (
      <div className={`app${view === 'map' ? ' app--battle' : ''}`}>
        {pages}
        <div className="battle" hidden={view !== 'map'}>
          <Battle
            initial={live.current!.battle!.state}
            bots={{ attacker: battle.attacker !== op.player, defender: battle.attacker === op.player }}
            resumed
            hints={hints}
            onHints={() => {
              writeHintsOn(!hints);
              setHints(!hints);
            }}
            onView={setView}
            onMenu={() => {
              setFighting(false);
              setOp(live.current);
            }}
            extras={extras}
          />
        </div>
      </div>
    );

  return (
    <div className={`app${view === 'map' ? ' app--battle' : ''}`}>
      {pages}
      {view === 'map' && (
        <OperationScreen
          op={op}
          auto={auto}
          onChange={put}
          onFight={() => setFighting(true)}
          onAuto={(from) => void autoBattle(from, from.battle!.state)}
          onView={setView}
          onExit={() => {
            setSaved(op.phase === 'over' ? null : live.current);
            setOp(null);
          }}
        />
      )}
    </div>
  );
}

const NATION_FOR: Record<NationId, string> = { su: 'СССР', de: 'Германию' };

/** Новый сценарий — первым. */
const SCENARIO_ORDER = [...SCENARIOS].reverse();

/** У кого сил больше и на сколько — считается по ротам, а не пишется от руки. */
function edgeText(s: OperationScenario): string {
  const { su, de } = startForces(s);
  const more = Math.round((Math.max(su, de) / Math.min(su, de) - 1) * 100);
  return `У ${su > de ? 'СССР' : 'Германии'} сил на ${more}% больше`;
}

/** Карта сценария в миниатюре: чей участок и где города. Север сверху. */
function MiniMap({ scenario }: { scenario: OperationScenario }) {
  return (
    <span className="opmini" aria-hidden="true">
      {SECTORS.map((s) => (
        <i
          key={s.id}
          className={`${scenario.soviet.includes(s.id) ? 'is-su' : 'is-de'}${s.key ? ' is-key' : ''}`}
          style={{ gridArea: `${s.row + 1} / ${s.col + 1}` }}
        />
      ))}
    </span>
  );
}

/** Второй шаг: кто командует армией. Нажатие на командующего начинает операцию. */
function CommanderPick({
  nation,
  scenario,
  onPick,
  onBack,
}: {
  nation: NationId;
  scenario: OperationScenario;
  onPick: (trait: CommandTrait) => void;
  onBack: () => void;
}) {
  return (
    <main className="oppick">
      <header>
        <div>
          <h1>Кто командует армией?</h1>
          <p>
            {scenario.name}, играете за {NATION_FOR[nation]}. Черта действует во всех боях операции. У противника тоже будет командующий: кто именно, увидите на
            карте.
          </p>
        </div>
        <button className="btn" onClick={onBack}>
          Назад
        </button>
      </header>
      <div className="oppick__list">
        {TRAITS.map((trait) => {
          const c = COMMANDERS[nation][trait];
          const info = TRAIT_INFO[trait];
          return (
            <button key={trait} className={`oppick__card oppick__card--${nation}`} data-commander={trait} onClick={() => onPick(trait)}>
              <img src={portrait(nation, trait)} alt="" />
              <span>
                <b>{c.name}</b>
                <small>{c.rank}</small>
                <strong>{info.title}</strong>
                <span>{info.text}</span>
                <i>{info.tip}</i>
              </span>
            </button>
          );
        })}
      </div>
    </main>
  );
}

function StartScreen({
  saved,
  onResume,
  onStart,
  onRules,
}: {
  saved: Operation | null;
  onResume: () => void;
  onStart: (n: NationId, scenario: ScenarioId, commander: CommandTrait) => void;
  onRules: () => void;
}) {
  const [demo, setDemo] = useState(false);
  const [pick, setPick] = useState<{ nation: NationId; scenario: OperationScenario } | null>(null);
  if (demo) return <BattleDemo onClose={() => setDemo(false)} />;
  if (pick) return <CommanderPick {...pick} onBack={() => setPick(null)} onPick={(trait) => onStart(pick.nation, pick.scenario.id, trait)} />;
  return (
    <main className={`opstart${saved ? ' has-saved' : ''}`}>
      <header>
        <h1>Линия фронта</h1>
        <p>
          Операция на {OP_DAYS} суток. Вы ведёте дивизии по карте, а каждый бой за участок играете сами. Потери, ветераны, воронки и руины остаются до конца.
        </p>
      </header>
      {saved && (
        <div className="menu__resume">
          <div>
            <b>Операция продолжается</b>
            <small>
              {scenarioOf(saved).name} · играете за {NATION_FOR[saved.player]} · сутки {saved.day} из {OP_DAYS} · городов: {keysHeld(saved, saved.player)} из 3
              {saved.battle ? ` · идёт бой за участок ${SECTOR_BY_ID[saved.battle.target].name}` : ''}
            </small>
          </div>
          <button className="btn btn--primary" onClick={onResume}>
            Продолжить
          </button>
        </div>
      )}
      {SCENARIO_ORDER.map((s) => (
        <section key={s.id} className="opscen" aria-label={s.name}>
          <header>
            <MiniMap scenario={s} />
            <div>
              <h2>{s.name}</h2>
              <p>{s.about}</p>
              <p className="opscen__edge">{edgeText(s)}</p>
            </div>
          </header>
          <div className="opsides">
            {(['su', 'de'] as NationId[]).map((n) => (
              <button
                key={n}
                className={`opside opside--${n}`}
                data-start={`${s.id}-${n}`}
                style={{ backgroundImage: `url(${art(`cards/${n}_mediumtank.webp`)})` }}
                onClick={() => {
                  setPick({ nation: n, scenario: s });
                  window.scrollTo(0, 0);
                }}
              >
                <span>
                  <b>Играть за {NATION_FOR[n]}</b>
                  <small>{s.tasks[n]}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
      <div className="opstart__links">
        <button className="btn opstart__demo" onClick={() => setDemo(true)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path fill="currentColor" d="M4 2v16l13-8z" />
          </svg>
          Посмотреть бой
        </button>
        <button className="btn btn--link" onClick={onRules}>
          Правила
        </button>
      </div>
    </main>
  );
}

function OperationScreen({
  op,
  auto,
  onChange,
  onFight,
  onAuto,
  onView,
  onExit,
}: {
  op: Operation;
  auto: number | null;
  onChange: (op: Operation) => void;
  onFight: () => void;
  onAuto: (op: Operation) => void;
  onView: (v: View) => void;
  onExit: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [sector, setSector] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [past, setPast] = useState<Operation[]>([]);
  const [armed, setArmed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [endSeen, setEndSeen] = useState(false);
  const [sound, setSound] = useState(soundOn);

  const orders = op.phase === 'orders' && auto === null;
  const division = picked ? (op.divisions.find((d) => d.id === picked) ?? null) : null;
  const mine = division?.nation === op.player;
  const marches = useMemo(() => (orders && mine && !target ? marchTargets(op, picked!) : new Set<string>()), [op, orders, mine, picked, target]);
  const strikes = useMemo(() => (orders && mine && !target ? strikeTargets(op, picked!) : new Set<string>()), [op, orders, mine, picked, target]);
  const own = op.divisions.filter((d) => d.nation === op.player && d.kind !== 'army');
  const ready = own.filter((d) => !d.acted);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  function clear() {
    setPicked(null);
    setSector(null);
    setTarget(null);
    setArmed(false);
  }

  function commit(next: Operation) {
    setPast((list) => (canUndo(op, next) ? [...list, op] : []));
    onChange(next);
  }

  function pickDivision(id: string) {
    const d = divisionById(op, id);
    play('tap');
    // Дивизия противника под ударом: нажатие по ней — то же, что по её участку.
    if (d.sector && d.nation !== op.player && strikes.has(d.sector)) return aim(d.sector);
    setTarget(null);
    setSector(null);
    setPicked(id === picked ? null : id);
  }

  function aim(id: string) {
    setTarget(id);
    setSector(id);
    setChosen([picked!]);
  }

  function pickSector(id: string) {
    play('tap');
    if (strikes.has(id)) return aim(id);
    if (marches.has(id)) {
      play('move');
      commit(march(op, picked!, id));
      clear();
      return;
    }
    setTarget(null);
    setPicked(null);
    setSector(id === sector ? null : id);
  }

  function attack(run: (next: Operation) => void) {
    const next = strike(op, chosen, target!);
    clear();
    setPast([]);
    onChange(next);
    run(next);
  }

  function finishDay() {
    if (ready.length > 0 && !armed) {
      setArmed(true);
      return;
    }
    clear();
    setPast([]);
    onChange(endDay(op));
  }

  const lastDay = op.log.filter((e) => e.day >= op.day - 1).slice(-9);
  const keys = SECTORS.filter((s) => s.key);

  return (
    <div className="opscreen">
      <header className="ophud">
        <div className="ophud__day">
          <b>
            {op.day}
            <small>/{OP_DAYS}</small>
          </b>
          <span>сутки</span>
        </div>
        <ul className="ophud__keys" title="Нужно держать два города из трёх, когда закончатся восьмые сутки">
          {keys.map((s) => (
            <li key={s.id} className={`is-${op.sectors[s.id].owner}`}>
              <button
                onClick={() => {
                  clear();
                  setSector(s.id);
                }}
              >
                {s.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="ophud__day" title="Очки пополнения: каждую ночь отдохнувшие дивизии получают за них новые роты">
          <b>{op.pool[op.player]}</b>
          <span>пополнение</span>
        </div>
        <button className="btn hud__menu" onClick={() => setMenu(true)} aria-label="Меню операции" title="Меню операции">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="opstage">
        <OperationMap
          op={op}
          selected={picked}
          sector={sector}
          marches={marches}
          strikes={strikes}
          target={target}
          chosen={chosen}
          onSector={pickSector}
          onDivision={pickDivision}
        />
      </div>

      <section className="oppanel" aria-label="Приказы">
        <div className="oppanel__body">
          {target ? (
            <StrikePanel
              op={op}
              target={target}
              chosen={chosen}
              onToggle={(id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-2)))}
              onClose={clear}
            />
          ) : division ? (
            <DivisionPanel op={op} d={division} marches={marches} strikes={strikes} onClose={clear} />
          ) : sector ? (
            <SectorPanel op={op} id={sector} onDivision={pickDivision} onClose={clear} />
          ) : (
            <>
              <h2 className="opsub">{ready.length > 0 && op.phase === 'orders' ? 'Нажмите на дивизию, потом на участок' : 'Дивизии'}</h2>
              {own.map((d) => (
                <DivisionRow
                  key={d.id}
                  d={d}
                  note={`${SECTOR_BY_ID[d.sector!].name} · ${d.acted ? 'приказ отдан' : 'ждёт приказа'}`}
                  onClick={() => pickDivision(d.id)}
                />
              ))}
              <DivisionRow
                d={armyOf(op, op.player)}
                note="Авиация и тяжёлая артиллерия · в каждом бою"
                onClick={() => pickDivision(armyOf(op, op.player).id)}
              />
              <Commanders op={op} />
              <h2 className="opsub">Сводка</h2>
              <ul className="oplog">
                {[...lastDay].reverse().map((e, i) => (
                  <li key={i}>
                    <small>{e.day}-е сутки</small> {e.text}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        {target ? (
          <div className="opactions">
            <button className="btn btn--primary" disabled={chosen.length === 0} onClick={() => attack(onFight)}>
              В бой
            </button>
            <button className="btn" disabled={chosen.length === 0} onClick={() => attack(onAuto)} title="Бой проведут боты — по тем же правилам">
              Автобой
            </button>
          </div>
        ) : (
          <div className="opactions">
            <button
              className="iconbtn"
              disabled={past.length === 0 || !orders}
              onClick={() => {
                onChange(past[past.length - 1]);
                setPast(past.slice(0, -1));
                clear();
              }}
              aria-label="Отменить переход"
              title="Отменить последний переход"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9" />
              </svg>
            </button>
            <button className={`btn btn--primary${armed ? ' is-armed' : ''}`} disabled={!orders} onClick={finishDay}>
              {op.phase === 'over' ? 'Операция окончена' : armed ? `Точно? Без приказа: ${ready.length}` : 'Завершить сутки'}
            </button>
          </div>
        )}
      </section>

      {auto !== null ? (
        <div className="sheet" role="status">
          <div className="sheet__box opdialog opauto">
            <h2>Идёт бой</h2>
            <p className="optext">Раунд {Math.min(auto, 9)} из 9</p>
            <div className="opodds__bar">
              <i style={{ width: `${(Math.min(auto, 9) / 9) * 100}%` }} />
            </div>
          </div>
        </div>
      ) : op.battle ? (
        <BattlePrompt op={op} onFight={onFight} onAuto={() => onAuto(op)} onYield={() => onChange(yieldSector(op))} />
      ) : op.report ? (
        <ReportDialog op={op} onClose={() => onChange({ ...op, report: null })} />
      ) : (
        op.winner && !endSeen && <EndDialog op={op} onNew={onExit} onClose={() => setEndSeen(true)} />
      )}

      {menu && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Меню операции" onClick={(e) => e.target === e.currentTarget && setMenu(false)}>
          <div className="sheet__box">
            <header className="sheet__head">
              <div>
                <h2>Меню операции</h2>
                <p>
                  {scenarioOf(op).name} · {NATION_NAME[op.player]} · сутки {op.day} из {OP_DAYS}
                </p>
              </div>
              <button className="btn btn--primary" onClick={() => setMenu(false)} autoFocus>
                К карте
              </button>
            </header>
            <label className="sheet__row">
              <span>
                Звук
                <small>Выстрелы, взрывы, моторы</small>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={sound}
                onChange={() => {
                  setSoundOn(!sound);
                  setSound(!sound);
                }}
              />
            </label>
            <div className="sheet__links">
              <button className="btn" onClick={() => onView('rules')}>
                Правила
              </button>
              <button className="btn" onClick={() => onView('cards')}>
                Карточки отрядов
              </button>
              <button className="btn" onClick={onExit}>
                В главное меню
              </button>
            </div>
            <p className="sheet__note">Операция сохраняется сама после каждого приказа, вместе с начатым боем.</p>
          </div>
        </div>
      )}
    </div>
  );
}
