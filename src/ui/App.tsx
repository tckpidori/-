import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { botAction } from '../bot/bot';
import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  airfieldAt,
  applyAction,
  attackTargets,
  dashed,
  sortieCost,
  canAttack,
  cardCost,
  deployLimit,
  deploysSpent,
  deployTargets,
  enemyOf,
  fireBlock,
  fireTargets,
  fortBlock,
  fortPointsOf,
  fortPointsUsed,
  groundAt,
  isAircraft,
  moveOptions,
  moveTargets,
  newGame,
  patrolsOf,
  patrolRivals,
  clashOf,
  airForce,
  patrolTargets,
  supportUnits,
  unitDef,
  relocateTargets,
  tacticArea,
  tacticBlock,
  fieldCount,
  SIDE_NAMES,
  sortieTargets,
  tacticTargets,
  TARGETED_TACTICS,
  tileOf,
  type Action,
  type CardInst,
  type GameState,
  type NewGameOptions,
  type Scar,
  type Unit,
} from '../engine/game';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import { suppliedTiles } from '../engine/supply';
import type { FortId, TerrainId, Tile } from '../engine/types';
import { getPlayerView, hiddenRoles, previewCombat, type PlayerView, type ViewUnit } from '../engine/vision';
import { art } from './art';
import type { Shot } from './BattleFx';
import { MapBoard, type PatrolZone, type Verdict } from './MapBoard';
import { MapView, type DragTone, type Focus } from './MapView';
import { diffFx, type Fx, type FxBanner } from './fx';
import { CINEMA_SIZE, useCinema } from './cinema';
import { scenesOf, strikeUnits, type Step } from './film';
import { FilmBar, FilmOverlay, FilmPanel } from './Film';
import { adviceFor, GamePanel } from './GamePanel';
import { Flipped } from './orient';
import { shotOf } from './shots';
import { play, setSoundOn, soundOn } from './sound';
import { Brief, Ticker } from './Log';
import { useLayout } from './layout';
import { useCardDrag, type DragSource } from './cardDrag';
import { BattleMenu, Hud, SPEEDS, TurnBar, type SpeedId } from './Hud';
import { UnitToken, type TokenMove } from './UnitToken';
import { CardGallery } from './CardGallery';
import { BenchHand, benchKeyOf, benchNote, cardInfo, Hand } from './Hand';
import { NO_TARGET, verdictOf } from './cardPlay';
import { PlayCard } from './PlayCard';
import { StartMenu, type Bots } from './StartMenu';
import { Handover, ReactionDialog, VictoryDialog } from './Dialogs';
import { Rules } from './Rules';
import { clearAutosave, downloadSave, readAutosave, readHintsOn, writeAutosave, writeHintsOn, type LoadedGame } from './saves';
import './app.css';
import './battle.css';

export type View = 'map' | 'cards' | 'rules';

/** Чем бой операции отличается от отдельной партии. */
export interface BattleExtras {
  /** Следы прошлых боёв на этом участке. */
  scars: Record<string, Scar>;
  /** Местность соседних участков. */
  outside: (col: number, row: number) => TerrainId | null;
  onSave: (state: GameState) => void;
  onFinish: (state: GameState) => void;
  onAuto: (state: GameState) => void;
  /** Тот же бой с самого начала. */
  onRestart: () => void;
}

function mergeScars(old: Record<string, Scar>, fresh: Record<string, Scar> | undefined): Record<string, Scar> {
  const out = { ...old };
  for (const [key, s] of Object.entries(fresh ?? {})) {
    const was = old[key];
    out[key] = was ? { craters: was.craters + s.craters, burnt: was.burnt + s.burnt, wrecks: [...was.wrecks, ...s.wrecks].slice(-3) } : s;
  }
  return out;
}

const forceOf = (state: GameState, u: Unit, at: string) => airForce(state, u, at).reduce((sum, p) => sum + p.value, 0);

/** Приказ не открыл ни одной новой роты противника и ничего не решил случаем — его можно взять назад. */
function undoable(prev: GameState, next: GameState, before: PlayerView): boolean {
  if (next.pending || next.winner || next.active !== prev.active || next.phase !== prev.phase || next.rng !== prev.rng) return false;
  // Расстановка ещё ничего не решает: любой шаг можно вернуть.
  if (prev.phase === 'setup') return true;
  // Взятые карты и разведанные клетки назад не спрячешь.
  if (next.recon.length > prev.recon.length || next.cards[prev.active].deck.length < prev.cards[prev.active].deck.length) return false;
  const known = (v: PlayerView) => v.units.filter((u) => u.side !== v.viewer).map((u) => `${u.id}:${u.role ?? ''}:${u.hp ?? ''}`);
  const old = new Set(known(before));
  return (
    known(getPlayerView(next, before.viewer)).every((k) => old.has(k)) && next.units.reduce((n, u) => n + u.hp, 0) >= prev.units.reduce((n, u) => n + u.hp, 0)
  );
}
const UNDO_ACTIONS: Action['type'][] = ['move', 'deploy', 'patrol', 'rebase', 'play', 'place', 'recall', 'relocate', 'fortify', 'unfortify', 'autoSetup'];

const FORT_BADGES = {
  trench: 'Ок',
  bunker: 'ДОТ',
  mines: 'Мн',
  obstacle: 'Заг',
} as const;

function isFighter(game: GameState, id: string): boolean {
  const u = game.units.find((x) => x.id === id);
  return !!u && unitDef(game, u).airRole === 'fighter';
}

/** Сыгранная карта, которую показываем крупно: кто и что сыграл. */
interface Flash {
  id: number;
  cardId: string;
  own: boolean;
  label: string;
}

/** Показ хода: чужой ход и повтор — с перемоткой, свой удар — коротко, посреди хода. */
interface FilmState {
  mode: 'turn' | 'replay' | 'own';
  steps: Step[];
  index: number;
  /** Ход доигран: последним эпизодом идут итоги. */
  done: boolean;
  /** Растёт с каждым переходом: тот же эпизод можно показать заново. */
  n: number;
}
const FILM_RATE: Record<SpeedId, { rate: number; label: string }> = {
  slow: { rate: 0.5, label: '½×' },
  normal: { rate: 1, label: '1×' },
  fast: { rate: 2, label: '2×' },
};

export function App() {
  const [view, setView] = useState<View>('map');
  const [game, setGame] = useState<GameState | null>(null);
  const [bots, setBots] = useState<Bots>({ attacker: false, defender: true });
  const [gameNo, setGameNo] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [hints, setHints] = useState(readHintsOn);
  // Автосейв перечитываем при каждом возврате в меню.
  const saved = useMemo(() => (game ? null : readAutosave()), [game]);

  function start(options: NewGameOptions, mode: Bots) {
    setGame(newGame(options));
    setBots(mode);
    setResumed(false);
    setGameNo((n) => n + 1);
  }

  function resume(loaded: LoadedGame) {
    setGame(loaded.state);
    setBots(loaded.bots);
    setResumed(true);
    setGameNo((n) => n + 1);
    setView('map');
  }

  function toggleHints() {
    writeHintsOn(!hints);
    setHints(!hints);
  }

  const inBattle = !!game && view === 'map';

  return (
    <div className={`app${inBattle ? ' app--battle' : ''}`}>
      {!inBattle && (
        <header className="topbar">
          <h1 className="topbar__title">Линия фронта</h1>
          <nav className="tabs" aria-label="Разделы">
            <button className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')} aria-current={view === 'map'}>
              {game ? 'К бою' : 'Новая партия'}
            </button>
            <button className={view === 'cards' ? 'is-active' : ''} onClick={() => setView('cards')} aria-current={view === 'cards'}>
              Карточки
            </button>
            <button className={view === 'rules' ? 'is-active' : ''} onClick={() => setView('rules')} aria-current={view === 'rules'}>
              Правила
            </button>
          </nav>
        </header>
      )}

      {view === 'cards' && (
        <main>
          <CardGallery />
        </main>
      )}
      {view === 'rules' && <Rules />}
      {/* Бой не размонтируется при просмотре карточек и правил — партия и выделение сохраняются. */}
      {game ? (
        <div className="battle" hidden={view !== 'map'}>
          <Battle key={gameNo} initial={game} bots={bots} resumed={resumed} hints={hints} onHints={toggleHints} onView={setView} onMenu={() => setGame(null)} />
        </div>
      ) : (
        view === 'map' && <StartMenu onStart={start} saved={saved} onResume={resume} />
      )}
    </div>
  );
}

export function Battle({
  initial,
  bots,
  resumed,
  hints,
  onHints,
  onView,
  onMenu,
  extras,
}: {
  initial: GameState;
  bots: Bots;
  /** Партия загружена из сохранения. */
  resumed: boolean;
  hints: boolean;
  onHints: () => void;
  onView: (view: View) => void;
  onMenu: () => void;
  extras?: BattleExtras;
}) {
  const [game, setGame] = useState<GameState>(initial);
  const hotseat = !bots.attacker && !bots.defender;
  const watching = bots.attacker && bots.defender;
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [menuOpen, setMenuOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [tileKey, setTileKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [cardUid, setCardUid] = useState<string | null>(null);
  /** Тактика нацелена на клетку: показан точный результат, второе нажатие разыгрывает. */
  const [cardTarget, setCardTarget] = useState<string | null>(null);
  /** Ручная расстановка: выбранная стопка рот внизу экрана. */
  const [benchKey, setBenchKey] = useState<string | null>(null);
  const [fortsOpen, setFortsOpen] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [fortTool, setFortTool] = useState<FortId | null>(null);
  const [attackTarget, setAttackTarget] = useState<string | null>(null);
  const [attackIds, setAttackIds] = useState<string[]>([]);
  const [fireTarget, setFireTarget] = useState<string | null>(null);
  const [sortieTarget, setSortieTarget] = useState<string | null>(null);
  /** Клетка, вокруг которой истребитель встанет, если нажать или отпустить палец. */
  const [patrolHover, setPatrolHover] = useState<string | null>(null);
  /** Зона истребителя заденет чужой патруль: показан прогноз боя, второе нажатие начинает его. */
  const [duelTarget, setDuelTarget] = useState<string | null>(null);
  /** Выбранный истребитель летит на штурмовку; иначе нажатие на карту ставит зону патруля. */
  const [strafing, setStrafing] = useState(false);
  const [drawer, setDrawer] = useState<'log' | 'advice' | null>(null);
  /** Карту сейчас несут на поле: из руки или из открытой панели. */
  const [carrying, setCarrying] = useState<DragSource | null>(null);
  /** Клетка под картой, которую несут. */
  const [dropKey, setDropKey] = useState<string | null>(null);
  /** Роты, которых палец тянет по карте. */
  const pulled = useRef<string[]>([]);
  const [pulling, setPulling] = useState(false);
  /** Расстановка: роту с поля держат над резервом. */
  const [overDock, setOverDock] = useState(false);
  const dock = useRef<HTMLElement>(null);
  const layout = useLayout();
  // Куда смотреть камере: выбранная клетка, удар, ход бота.
  const [focus, setFocus] = useState<Focus | null>(null);
  const lookAt = (key: string, margin?: number) => setFocus((f) => ({ key, margin, n: (f?.n ?? 0) + 1 }));
  /** Когда выбрана цель: второе нажатие по ней — подтверждение, но не случайный двойной тап. */
  const aimedAt = useRef(0);
  const [showSupply, setShowSupply] = useState(false);
  const [handover, setHandover] = useState<{
    title: string;
    text: string;
  } | null>(() => {
    if (!hotseat || initial.winner || initial.pending) return null;
    if (resumed)
      return {
        title: `Партия продолжается: ${SIDE_NAMES[initial.active]}`,
        text: 'Экран — той стороне, чей ход. Сопернику не смотреть.',
      };
    return initial.phase === 'setup'
      ? {
          title: 'Подготовка: Оборона',
          text: 'Оборона расставляет силы и укрепления. Атакующий не смотрит на экран.',
        }
      : null;
  });
  const [reactReady, setReactReady] = useState(false);
  const [winnerSeen, setWinnerSeen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Кто сейчас решает: при ожидающей атаке — тот, кого атакуют, иначе — ходящая сторона.
  const actor = game.pending ? enemyOf(game.active) : game.active;
  const botTurn = bots[actor] && !game.winner;
  // Экран — того, кто решает; против бота — всегда человека; бот против бота — ходящей стороны.
  const viewer = hotseat || watching ? (watching ? game.active : actor) : bots.attacker ? 'defender' : 'attacker';
  const pv = useMemo(() => getPlayerView(game, viewer), [game, viewer]);
  // В боях операции игрок всегда внизу экрана.
  const flip = !!extras && viewer === 'defender';
  // В операции ход противника разыгрывается сразу, а на экране идёт фильмом по эпизодам.
  const cinema = !!extras && !hotseat && !watching;
  const [film, setFilm] = useState<FilmState | null>(null);
  const filmNo = useRef(0);
  const resumedOver = useRef(!!initial.winner);
  const [solo, setSolo] = useState<string | null>(null);
  /** Эпизод, в котором удар уже дошёл до цели. */
  const [hitOf, setHitOf] = useState<string | null>(null);
  /** Запись текущего круга: свой ход и ответный. closed — круг кончился, следующий приказ начнёт новую. */
  const tape = useRef<{ steps: Step[]; cursor: number; closed: boolean }>({ steps: [], cursor: 0, closed: false });
  const [lastTurn, setLastTurn] = useState<Step[] | null>(null);
  const scenes = useMemo(() => (film ? scenesOf(film.steps, viewer, film.done) : []), [film?.steps, film?.done, viewer]);
  const scene = film ? (scenes[film.index] ?? null) : null;
  const awaiting = scene?.type === 'strike' && scene.awaiting;
  const sceneId = film && scene ? `${film.mode}:${film.index}:${film.n}:${awaiting ? 'wait' : ''}` : null;
  const hit = !!sceneId && hitOf === sceneId;
  /** Идёт показ хода целиком: приказы отдавать нельзя. */
  const showing = !!scene && film!.mode !== 'own';
  // Что сейчас на экране: в показе — поле до или после удара, иначе настоящее.
  const stage = scene ? (hit || scene.type === 'summary' ? scene.after : scene.before) : game;
  const spv = useMemo(() => (stage === game ? pv : getPlayerView(stage, viewer)), [stage, game, pv, viewer]);
  const mapUnits = useMemo(() => (scene?.type === 'strike' && !hit ? strikeUnits(scene, spv) : spv.units), [scene, hit, spv]);
  const { rate, label: rateLabel } = FILM_RATE[speed];
  const [shots, setShots] = useState<Shot[]>([]);
  const lastAction = useRef<Action | null>(null);
  const [past, setPast] = useState<GameState[]>([]);
  const [sound, setSound] = useState(soundOn);
  const scars = useMemo(() => (extras ? mergeScars(extras.scars, stage.scars) : undefined), [extras, stage.scars]);

  // Ошибка — короткая плашка, сама исчезает.
  useEffect(() => {
    if (!error || paused) return;
    const t = setTimeout(() => setError(null), 3500);
    return () => clearTimeout(t);
  }, [error, paused]);

  // Автосейв после каждого действия; законченная партия из автосейва убирается.
  useEffect(() => {
    if (extras) extras.onSave(game);
    else if (game.winner) clearAutosave();
    else writeAutosave(game, bots);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, bots]);

  // Эффекты действия: вспышка на клетке, потери, плашка с итогом боя.
  const [fx, setFx] = useState<Fx[]>([]);
  const [banner, setBanner] = useState<FxBanner | null>(null);
  // Передвижения: жетон плавно доезжает с прежней клетки, а не телепортируется.
  const [moves, setMoves] = useState<Record<string, TokenMove & { n: number }>>({});
  const moveNo = useRef(0);
  const prevShown = useRef<{ stage: GameState; sceneId: string | null }>({ stage: game, sceneId: null });
  const showFx = (fresh: Fx[]) => {
    setFx((list) => [...list, ...fresh]);
    const ids = new Set(fresh.map((f) => f.id));
    setTimeout(() => setFx((list) => list.filter((f) => !ids.has(f.id))), 1800 + (fresh[0].delay ?? 0));
  };
  useEffect(() => {
    const { stage: prev, sceneId: was } = prevShown.current;
    prevShown.current = { stage, sceneId };
    // Смена эпизода — это монтаж, а не событие: анимируется только то, что случилось внутри эпизода.
    if (prev === stage || was !== sceneId) return;
    const game = stage;
    const pv = spv;
    // В эпизоде с манёврами жетоны уже довезли часы фильма.
    if (prev.seed === game.seed && prev.phase !== 'setup' && scene?.type !== 'march') {
      const before = new Map(prev.units.map((u) => [u.id, u.at]));
      const fresh: Record<string, TokenMove & { n: number }> = {};
      for (const u of game.units) {
        const from = before.get(u.id);
        if (!from || from === u.at) continue;
        // Чужие роты — только если видны и старая, и новая клетка: иначе анимация выдала бы, откуда они пришли.
        if (u.side !== viewer && !(pv.visible.has(from) && pv.visible.has(u.at))) continue;
        const a = keyToCoord(from);
        const b = keyToCoord(u.at);
        const turn = flip ? -1 : 1;
        fresh[u.id] = { dx: (a.col - b.col) * turn, dy: (b.row - a.row) * turn, n: ++moveNo.current };
      }
      const ids = Object.keys(fresh);
      if (ids.length) {
        if (extras) play('move');
        if (!scene) lookAt(game.units.find((u) => u.id === ids[0])!.at);
        setMoves((m) => ({ ...m, ...fresh }));
        setTimeout(
          () =>
            setMoves((m) => {
              const next = { ...m };
              for (const id of ids) if (next[id]?.n === fresh[id].n) delete next[id];
              return next;
            }),
          850,
        );
      }
    }
    // Взрывы, потери и звук в показе ведёт сам фильм.
    if (scene) return;
    if (game.log.length <= prev.log.length) return;
    const a = lastAction.current;
    const uid = a?.type === 'play' || a?.type === 'react' ? a.uid : null;
    if (uid) {
      // Любая сыгранная карта на секунду показывается целиком — и своя, и чужая.
      const by = a!.type === 'play' ? prev.active : enemyOf(prev.active);
      const shown = prev.cards[by].hand.find((c) => c.uid === uid);
      if (shown) {
        const own = by === viewer && !bots[by];
        const verb = a!.type === 'react' ? 'отвечает' : 'играет';
        const id = Date.now();
        setFlash({ id, cardId: shown.cardId, own, label: own ? 'Вы играете' : hotseat || watching ? `${SIDE_NAMES[by]} ${verb}` : `Противник ${verb}` });
        play('card');
        setTimeout(() => setFlash((f) => (f?.id === id ? null : f)), own ? 1300 : 2100);
      }
    }
    const { fx: fresh, banner: b } = diffFx(prev, game, viewer, pv.visible);
    const shot = extras ? shotOf(prev, game, a, fresh, viewer, pv.visible, flip) : null;
    if (shot) setShots((list) => [...list.slice(-6), shot]);
    if (fresh.length) {
      lookAt(fresh[fresh.length - 1].at);
      showFx(fresh);
    }
    if (b) {
      setBanner(b);
      setTimeout(() => setBanner((cur) => (cur?.id === b.id ? null : cur)), b.detail && /атака/.test(b.detail) ? 3200 : 2000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, sceneId]);

  /* — Показ хода — */

  function record(steps: Step[]) {
    const t = tape.current;
    if (t.closed) tape.current = { steps: [], cursor: 0, closed: false };
    tape.current.steps = [...tape.current.steps, ...steps];
  }

  /** Показать запись с эпизода, в который попал шаг cursor. */
  function openTurn(now: GameState) {
    const { steps, cursor } = tape.current;
    const done = !!now.winner || (now.active === viewer && !now.pending);
    const list = scenesOf(steps, viewer, done);
    if (done) {
      tape.current.closed = true;
      setLastTurn(steps);
    }
    if (list.length === 0) return;
    const at = list.findIndex((s) => s.step >= cursor);
    setPaused(false);
    setSolo(null);
    setFilm((f) => ({ mode: 'turn', steps, done, index: at < 0 ? list.length - 1 : at, n: f?.mode === 'turn' ? f.n : ++filmNo.current }));
  }

  /** Свой удар: та же сцена, но без перемотки и сама закрывается. */
  function openOwn(steps: Step[]) {
    const s = scenesOf(steps, viewer, false)[0];
    if (s?.type !== 'strike' && s?.type !== 'duel') return;
    setSolo(null);
    setPaused(false);
    setFilm({ mode: 'own', steps, done: false, index: 0, n: ++filmNo.current });
  }

  function seek(index: number) {
    setSolo(null);
    setPaused(false);
    const n = ++filmNo.current;
    setFilm((f) => f && { ...f, index: Math.max(0, Math.min(scenes.length - 1, index)), n });
  }

  function closeFilm() {
    // Камера возвращается, куда смотрел игрок; после своего удара — так, чтобы цель осталась в кадре.
    if (film?.mode === 'own' && (scene?.type === 'strike' || scene?.type === 'duel')) lookAt(scene.at, 1);
    else if (film) setFocus(null);
    setFilm(null);
    setSolo(null);
    setPaused(false);
  }

  // Камера наезжает на эпизод: кто бьёт, по кому и откуда прилетело.
  useEffect(() => {
    if (!scene) return;
    const keys = scene.type === 'strike' ? [...scene.cells, ...scene.flak, ...(scene.fog ? [scene.fog] : [])] : scene.cells;
    setFocus((f) => ({ keys, n: (f?.n ?? 0) + 1 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId]);

  // Эпизод идёт сам и сменяется следующим, если показ не на паузе.
  const filmPlaying = !paused && !menuOpen && !solo;
  const canvas = useCinema({
    scene,
    id: sceneId,
    flip,
    quick: !showing,
    running: filmPlaying,
    rate,
    onHit: () => setHitOf(sceneId),
    onEnd: () => {
      if (!film || awaiting) return;
      if (film.mode === 'own') closeFilm();
      else if (film.index < scenes.length - 1) seek(film.index + 1);
    },
  });

  // Победный или траурный сигнал — вместе с окном итога, а не до показа.
  const over = !!game.winner && !scene;
  useEffect(() => {
    if (extras && over && !resumedOver.current) play(game.winner!.side === viewer ? 'win' : 'lose', 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  // Клавиши показа: стрелки — эпизоды, пробел — пауза, Esc — к приказам.
  useEffect(() => {
    if (!film || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (awaiting && hit) return;
      if (e.key === 'Escape') closeFilm();
      else if (e.key === ' ') setPaused((x) => !x);
      else if (film.mode === 'own') return;
      else if (e.key === 'ArrowLeft') seek(film.index - 1);
      else if (e.key === 'ArrowRight') seek(film.index + 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Операция: бот доигрывает до вопроса к игроку или до конца своего хода разом, дальше это показывает фильм.
  useEffect(() => {
    if (!cinema || !botTurn) return;
    const timer = setTimeout(() => {
      const steps: Step[] = [];
      let now = game;
      const mine = () => !now.winner && bots[now.pending ? enemyOf(now.active) : now.active];
      while (mine()) {
        let action: Action;
        let next: GameState;
        try {
          action = botAction(now);
          next = applyAction(now, action);
        } catch (e) {
          // Бот запнулся — партия не должна встать: он просто заканчивает.
          setError(`Бот: ${(e as Error).message}`);
          action = now.pending ? { type: 'react', uid: null } : { type: now.phase === 'play' ? 'endTurn' : 'ready' };
          next = applyAction(now, action);
        }
        if (now.phase !== 'setup') steps.push({ action, prev: now, next });
        now = next;
      }
      setPast([]);
      setGame(now);
      if (steps.length === 0) return;
      record(steps);
      // Ответ бота на атаку игрока — это всё ещё удар игрока.
      if (steps.some((s) => s.prev.active !== viewer)) openTurn(now);
      else openOwn(steps);
    }, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, botTurn]);

  // Ход бота: по одному действию с паузой, чтобы было видно, что он делает.
  useEffect(() => {
    if (!botTurn || paused || cinema) return;
    // Ответ на атаку не тянем: игрок ждёт, чем она кончится.
    // После сыгранной карты бот ждёт дольше: её надо успеть прочитать.
    const read = lastAction.current?.type === 'play' && !watching ? 1300 : 0;
    const delay = game.pending ? 250 : SPEEDS.find((x) => x.id === speed)!.delay + read;
    const timer = setTimeout(() => {
      try {
        let next = game;
        do {
          lastAction.current = botAction(next);
          next = applyAction(next, lastAction.current);
          // В операции бот расставляет роты разом, а не по одной на глазах у игрока.
        } while (extras && next.phase === 'setup' && next.active === actor);
        setPast([]);
        setGame(next);
      } catch (e) {
        setError(`Бот: ${(e as Error).message}`);
        setPaused(true);
      }
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, botTurn, paused, speed]);
  const side = game.active;
  const playing = game.phase === 'play';

  const unsupplied = useMemo(() => {
    const out = new Set<string>();
    for (const s of ['attacker', 'defender'] as const) {
      const ok = suppliedTiles(game.map, s);
      for (const t of game.map.tiles) {
        const key = coordToKey(t.coord);
        if (t.owner === s && !ok.has(key)) out.add(key);
      }
    }
    return out;
  }, [game]);

  const fogged = useMemo(() => new Set(stage.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => !spv.visible.has(k))), [stage, spv]);

  const card = cardUid ? (game.cards[side].hand.find((c) => c.uid === cardUid) ?? null) : null;

  // Ручная расстановка: роты лежат внизу экрана, пока игрок сам не поставит их на поле.
  const bench = game.phase === 'setup' && game.bench?.side === side && !botTurn ? game.bench : null;
  const benchUnit = bench && benchKey ? (bench.units.find((u) => benchKeyOf(u) === benchKey) ?? null) : null;

  function cardBlock(c: CardInst): string | null {
    if (game.phase !== 'play') return 'Карты разыгрываются, когда начнётся бой';
    const def = CARDS[c.cardId];
    if (def.type === 'reaction') return 'Играется в ответ на атаку противника';
    const cost = cardCost(game, side, c);
    if (cost > game.sides[side].supply) return `Нужно ${cost} ⛽, есть ${game.sides[side].supply}`;
    if (def.type === 'unit' && !c.free && deploysSpent(game, side)) return `Лимит выкладки на этот ход исчерпан: ${deployLimit(game, side)}`;
    if (def.type === 'unit' && deployTargets(game, side, def.unitId!).size === 0) return 'Некуда выложить';
    if (def.type === 'unit' && !c.free && game.sides[side].orders < 1) return 'Нужен приказ: выложить роту стоит 1 приказ';
    if (c.cardId === 'nightAttack' && pv.nightAttack) return 'Уже действует до конца хода';
    if (TARGETED_TACTICS.includes(c.cardId) && cardTiles(c).size === 0) return NO_TARGET[c.cardId];
    return tacticBlock(game, c.cardId);
  }

  /** Куда можно положить карту. */
  function cardTiles(c: CardInst): Set<string> {
    const def = CARDS[c.cardId];
    if (def.type === 'unit') return deployTargets(game, side, def.unitId!);
    return TARGETED_TACTICS.includes(c.cardId) ? tacticTargets(game, c.cardId, pv.visible) : new Set();
  }

  // Готовые батареи среди выбранных: они стреляют все вместе по одной цели.
  const batteries = useMemo(
    () =>
      picked.filter((id) => {
        const u = game.units.find((x) => x.id === id);
        return u && fireBlock(game, u) === null;
      }),
    [game, picked],
  );
  const planesPicked = useMemo(
    () =>
      picked.filter((id) => {
        const u = game.units.find((x) => x.id === id);
        return u && isAircraft(game, u);
      }),
    [game, picked],
  );
  const patrolZones = useMemo(() => {
    if (stage.phase !== 'play') return [];
    const zones: PatrolZone[] = (['attacker', 'defender'] as const).flatMap((s) =>
      patrolsOf(stage, s).map((u) => {
        // Кто дерётся, того рисует кино.
        const fights = scene?.type === 'duel' && (scene.own.id === u.id || scene.foe.id === u.id);
        return {
          id: u.id,
          side: s,
          ...u.patrol!,
          force: forceOf(stage, u, u.patrol!.at),
          plane: extras && !fights ? art(`planes/${stage.sides[s].nation}_fighter.webp`) : undefined,
        };
      }),
    );
    const spot = duelTarget ?? patrolHover;
    if (spot) {
      const own = game.units.find((u) => u.id === (duelTarget ? picked[0] : (pulled.current[0] ?? picked[0])));
      const foe = own && patrolRivals(game, side, spot)[0];
      const clash = foe && { at: foe.patrol!.at, ...clashOf(game, own, foe, foe.patrol!.at) };
      zones.push({ id: 'preview', side, at: spot, preview: true, clash });
    }
    return zones;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, patrolHover, duelTarget, side, scene]);
  // Радиус зениток: своих — когда выбрана их клетка, чужих разведанных — ещё и пока собирается вылет.
  const flakZones = useMemo(() => {
    const flying = planesPicked.length > 0 && !zoning(planesPicked);
    return pv.units.filter(
      (u) => !!u.role && !!unitDef(game, { side: u.side, role: u.role }).traits?.includes('antiair') && (u.at === tileKey || (flying && u.side !== side)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pv, tileKey, planesPicked, side, strafing]);
  const busy = !!(attackTarget || fireTarget || sortieTarget || duelTarget || cardTarget);

  const sorties = useMemo(() => {
    if (sortieTarget) return new Set([sortieTarget]);
    if (!playing || busy || planesPicked.length === 0 || card || zoning(planesPicked)) return new Set<string>();
    return sortieTargets(game, planesPicked, pv.visible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, planesPicked, card, busy, sortieTarget, pv, playing, strafing]);

  const fires = useMemo(() => {
    if (card || busy || batteries.length === 0 || game.phase === 'setup') return new Set<string>();
    return fireTargets(game, batteries, pv.visible);
  }, [game, batteries, card, busy, pv]);

  // Что накроет нацеленная карта: дым, окопы, квадрат разведки.
  const area = useMemo(() => (card && cardTarget ? new Set(tacticArea(game, card.cardId, cardTarget)) : undefined), [game, card, cardTarget]);

  const targets = useMemo(() => {
    if (busy || planesPicked.length > 0) return new Set<string>();
    if (game.phase === 'setup') {
      if (fortTool) {
        return new Set(
          game.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => tileOf(game, k).forts.includes(fortTool) || fortBlock(game, k, fortTool) === null),
        );
      }
      if (benchUnit) return relocateTargets(game, benchUnit.id);
      if (picked.length === 0) return new Set<string>();
      return moveInSetup(picked);
    }
    if (!playing) return new Set<string>();
    if (card) {
      return cardBlock(card) ? new Set<string>() : cardTiles(card);
    }
    if (picked.length > 0) return new Set(moveOptions(game, picked).keys());
    return new Set<string>();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, picked, card, busy, planesPicked, fortTool, benchUnit, playing]);

  const attacks = useMemo(() => {
    if (!playing || card || picked.length === 0) return new Set<string>();
    if (attackTarget) return new Set([attackTarget]);
    if (busy) return new Set<string>();
    return attackTargets(game, picked);
  }, [game, picked, card, attackTarget, busy, playing]);

  // Прогноз на каждой клетке-цели: хватит ли выбранных рот, чтобы взять её наверняка.
  const verdicts = useMemo(() => {
    const out = new Map<string, Verdict>();
    if (attackTarget || game.pending) return out;
    const pool = attacks.size ? hiddenRoles(game, pv) : [];
    for (const key of attacks) {
      const ids = picked.filter((id) => {
        const u = game.units.find((x) => x.id === id);
        return u && canAttack(game, u) && neighbors(keyToCoord(key)).some((n) => coordToKey(n) === u.at);
      });
      if (!ids.length) continue;
      const own = supportUnits(game, side, key).reduce((sum, b) => sum + (unitDef(game, b).support ?? 0), 0);
      out.set(key, verdictOf(previewCombat(pv, ids, key, own, pool)));
    }
    return out;
  }, [attacks, attackTarget, game, picked, pv, side]);

  function act(action: Action): GameState | null {
    try {
      const next = applyAction(game, action);
      lastAction.current = action;
      remember(action.type, next);
      setGame(next);
      setError(null);
      if (cinema && game.phase !== 'setup') {
        const step = { action, prev: game, next };
        record([step]);
        if (action.type === 'react') {
          tape.current.cursor = tape.current.steps.length - 1;
          openTurn(next);
        } else {
          // Бой патрулей в начале раунда случается уже после нашего хода: он откроет показ хода противника.
          if (action.type === 'endTurn') tape.current.cursor = tape.current.steps.length;
          setFilm(null);
          if (!next.pending && action.type !== 'endTurn') openOwn([step]);
        }
      }
      return next;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }

  /** Запомнить партию до приказа, если его можно взять назад; иначе прошлые приказы уже не отменить. */
  function remember(type: Action['type'], next: GameState) {
    if (!extras) return;
    setPast((list) => (UNDO_ACTIONS.includes(type) && undoable(game, next, pv) ? [...list, game] : []));
  }

  function undo() {
    const back = past[past.length - 1];
    const steps = tape.current.steps;
    while (!tape.current.closed && steps.length && steps[steps.length - 1].next !== back && steps[0].prev !== back) steps.pop();
    if (steps[0]?.prev === back) tape.current.steps = [];
    setGame(back);
    setPast(past.slice(0, -1));
    clearAll();
  }

  function resetSelection() {
    setPicked([]);
    setCardUid(null);
    setAttackTarget(null);
    setAttackIds([]);
    setFireTarget(null);
    setSortieTarget(null);
    setDuelTarget(null);
    setCardTarget(null);
    setBenchKey(null);
    setPatrolHover(null);
    setStrafing(false);
    setDrawer(null);
  }

  function clearAll() {
    resetSelection();
    setTileKey(null);
    setError(null);
  }

  /** Один истребитель, и он не на штурмовке: нажатие на карту ставит ему зону патруля. */
  function zoning(ids: string[]): boolean {
    return ids.length === 1 && !strafing && isFighter(game, ids[0]);
  }

  /** Показать зону, которую истребитель прикроет с этой клетки. */
  function previewZone(id: string, key: string | null) {
    setPatrolHover(key && patrolTargets(game, id).has(key) ? key : null);
  }

  /** Чем станет приказ этим ротам на этой клетке. */
  function orderKind(key: string, ids: string[]): DragTone | null {
    if (ids.length === 0) return null;
    if (game.phase === 'setup') return moveInSetup(ids).has(key) ? 'move' : null;
    const units = ids.map((id) => game.units.find((u) => u.id === id)!);
    const planes = units.some((u) => isAircraft(game, u));
    const guns = units.filter((u) => fireBlock(game, u) === null).map((u) => u.id);
    if (playing && zoning(ids)) return patrolTargets(game, ids[0]).has(key) ? 'patrol' : null;
    if (playing && planes) return sortieTargets(game, ids, pv.visible).has(key) ? 'air' : null;
    if (playing && attackTargets(game, ids).has(key)) return 'attack';
    if (guns.length > 0 && fireTargets(game, guns, pv.visible).has(key)) return 'fire';
    return playing && moveOptions(game, ids).has(key) ? 'move' : null;
  }

  /** Расстановка: куда можно переставить все эти роты разом. */
  function moveInSetup(ids: string[]): Set<string> {
    const sets = ids.map((id) => relocateTargets(game, id));
    return new Set(
      [...(sets[0] ?? [])].filter((k) => sets.every((x) => x.has(k)) && TERRAIN[tileOf(game, k).terrain].capacity - groundAt(game, k).length >= ids.length),
    );
  }

  /** Кого выбирает нажатие на клетку: свои готовые роты. */
  function readyAt(key: string): string[] {
    // Свои готовые роты на клетке выбираются сразу все — лишние можно снять кликом в панели.
    const ready = pv.units.filter((u) => u.at === key && u.side === side && !u.acted && u.role);
    const ground = ready.filter((u) => !isAircraft(game, { side: u.side, role: u.role! }));
    // На аэродроме без готовых рот сразу выбираются ударные самолёты, а если их нет — истребитель: голубые цели видны с первого клика.
    const planes = game.phase === 'play' ? ready.filter((u) => isAircraft(game, { side: u.side, role: u.role! })) : [];
    const strikers = planes.filter((u) => !isFighter(game, u.id));
    // Приказов нет, а вылеты бесплатные (командующий-лётчик): наземным ротам делать нечего, самолётам — есть.
    const flyOnly = game.phase === 'play' && game.sides[side].orders < 1 && sortieCost(game, side) === 0 && strikers.length > 0;
    return (ground.length > 0 && !flyOnly ? ground : strikers.length > 0 ? strikers : planes.slice(0, 1)).map((u) => u.id);
  }

  function pickTile(key: string, ids = readyAt(key)) {
    resetSelection();
    setTileKey(key);
    lookAt(key, 1);
    setPicked(ids);
  }

  /* — Приказ одним движением: взять роту на карте и отвести палец на клетку — */

  function onPull(key: string, x: number, y: number): boolean {
    if (botTurn || showing || game.pending || game.winner || fortTool) return false;
    let ids = key === tileKey && !card && !busy && picked.length > 0 ? picked : readyAt(key);
    if (game.phase === 'setup' && ids.length > 1) {
      // В расстановке берут одну роту — ту, что ближе к пальцу.
      const near = ids
        .map((id) => {
          const q = document.querySelector(`.tile [data-unit="${id}"]`)?.getBoundingClientRect();
          return { id, far: q ? Math.hypot((q.left + q.right) / 2 - x, (q.top + q.bottom) / 2 - y) : Infinity };
        })
        .sort((a, b) => a.far - b.far);
      ids = [near[0].id];
    }
    if (ids.length === 0) return false;
    if (film) closeFilm();
    setError(null);
    pickTile(key, ids);
    pulled.current = ids;
    return true;
  }

  const inDock = (x: number, y: number) => {
    const q = dock.current?.getBoundingClientRect();
    return !!q && x >= q.left && x <= q.right && y >= q.top && y <= q.bottom;
  };

  function onPullEnd(key: string | null, point: { x: number; y: number } | null) {
    const ids = pulled.current;
    pulled.current = [];
    setOverDock(false);
    setPatrolHover(null);
    if (!point || ids.length === 0) return;
    const from = game.units.find((u) => u.id === ids[0])!.at;
    if (key === from) return;
    if (game.phase === 'setup') {
      if (bench && !key && inDock(point.x, point.y)) recall(ids);
      else if (key && moveInSetup(ids).has(key)) relocate(ids, key);
      else {
        if (key) setError(tileOf(game, key).owner === side ? `На ${key} не встать: занято или местность не подходит` : 'Ставить можно только на свои клетки');
        if (bench) clearAll();
      }
      return;
    }
    if (!key) return;
    const kind = orderKind(key, ids);
    if (kind) giveOrder(key, kind, ids);
    else setError(game.sides[side].orders < 1 && playing ? 'Приказы закончились' : `До ${key} отсюда не достать`);
  }

  /** Расстановка: переставить роты на другую клетку. */
  function relocate(ids: string[], key: string) {
    let next: GameState = game;
    try {
      for (const id of ids) next = applyAction(next, { type: 'relocate', unitId: id, to: key });
      remember('relocate', next);
      setGame(next);
      setError(null);
      play('move');
    } catch (e) {
      setError((e as Error).message);
    }
    // Рота встала — внизу снова резерв.
    resetSelection();
    setTileKey(bench ? null : key);
  }

  /** Поставить роту с лавки. Стопка остаётся выбранной, пока в ней кто-то есть. */
  function placeUnit(unit: Unit, key: string) {
    if (!relocateTargets(game, unit.id).has(key)) {
      setError(
        fieldCount(game, side) >= game.bench!.limit
          ? 'Поле заполнено: сначала верните кого-нибудь в резерв'
          : tileOf(game, key).owner === side
            ? `${unitDef(game, unit).title}: на ${key} не встать`
            : 'Ставить можно только на жёлтые клетки',
      );
      return;
    }
    const next = act({ type: 'place', unitId: unit.id, to: key });
    if (!next) return;
    play('move');
    setTileKey(null);
    const more = next.bench!.units.some((u) => benchKeyOf(u) === benchKeyOf(unit)) && fieldCount(next, side) < next.bench!.limit;
    if (!more) setBenchKey(null);
  }

  /** Вернуть роты с поля на лавку. */
  function recall(ids: string[]) {
    let next = game;
    for (const unitId of ids) next = applyAction(next, { type: 'recall', unitId });
    remember('recall', next);
    setGame(next);
    clearAll();
  }

  /** Расставить оставшихся за игрока; у обороны — и потратить очки укреплений. */
  function autoSetup() {
    clearAll();
    setFortsOpen(false);
    setFortTool(null);
    if (!bench || side !== 'defender') {
      act({ type: 'autoSetup' });
      return;
    }
    let next = applyAction(game, { type: 'autoSetup' });
    for (let a = botAction(next); a.type === 'fortify'; a = botAction(next)) next = applyAction(next, a);
    remember('autoSetup', next);
    setGame(next);
  }

  function onSelect(tile: Tile) {
    const key = coordToKey(tile.coord);
    setError(null);
    if (showing) {
      if (scene.type === 'summary') {
        const mark = scene.marks.find((m) => m.at === key);
        if (mark) {
          setPaused(true);
          seek(mark.scene);
        }
      } else if (scene.type === 'strike') {
        const by = scene.shooters.find((x) => x.from === key);
        setSolo(by && by.id !== solo ? by.id : null);
      }
      return;
    }
    // Свой удар можно не досматривать: нажатие на карту сразу отдаёт следующий приказ.
    if (film) closeFilm();
    if (botTurn || game.winner) {
      setDrawer(null);
      setTileKey(key === tileKey ? null : key);
      return;
    }

    if (game.phase === 'setup') {
      if (fortTool) {
        if (!targets.has(key)) {
          setError(`Укрепления — только на свои клетки и в пределах ${fortPointsOf(game)} очков`);
          return;
        }
        const has = tile.forts.includes(fortTool);
        act(has ? { type: 'unfortify', at: key, fort: fortTool } : { type: 'fortify', at: key, fort: fortTool });
        // На телефоне выбор укреплений и сведения о клетке в одну панель не помещаются.
        if (!bench) setTileKey(key);
        return;
      }
      if (benchUnit) {
        // Клетка занята своими — значит, хотят не поставить ещё одну, а посмотреть на этих.
        if (!targets.has(key) && groundAt(game, key).some((u) => u.side === side)) pickTile(key);
        else placeUnit(benchUnit, key);
        return;
      }
      if (targets.has(key)) {
        relocate(picked, key);
        return;
      }
      // Пока роты ждут в резерве, пустая клетка ни о чём не говорит: панель закрыла бы резерв.
      if (bench && !game.units.some((u) => u.at === key && u.side === side)) {
        clearAll();
        if (tile.owner === side && bench.units.length > 0) setError('Сначала выберите роту из резерва');
        return;
      }
      pickTile(key);
      return;
    }

    // Прогноз уже открыт: второе нажатие по цели подтверждает приказ, нажатие мимо — отменяет или меняет цель.
    if (busy && key === (attackTarget ?? fireTarget ?? sortieTarget ?? duelTarget ?? cardTarget)) {
      if (performance.now() - aimedAt.current > 350) confirmOrder();
      return;
    }
    if (busy) cancelOrder();

    if (card) {
      if (targets.has(key) && !cardBlock(card)) {
        playCardAt(card, key);
        return;
      }
    } else {
      const kind = orderKind(key, picked);
      if (kind) {
        giveOrder(key, kind, picked);
        return;
      }
    }
    if (key === tileKey && !card && !busy) {
      clearAll();
      return;
    }
    pickTile(key);
  }

  function cancelOrder() {
    setAttackTarget(null);
    setAttackIds([]);
    setFireTarget(null);
    setSortieTarget(null);
    setDuelTarget(null);
    setCardTarget(null);
  }

  function confirmOrder() {
    if (card && cardTarget) {
      playOn(card, cardTarget);
      return;
    }
    if (attackTarget) {
      if (attackIds.length > 0) finish({ type: 'attack', target: attackTarget, unitIds: attackIds }, null);
    } else if (fireTarget) finish({ type: 'fire', target: fireTarget, unitIds: batteries }, null);
    else if (sortieTarget) finish({ type: 'sortie', target: sortieTarget, unitIds: planesPicked }, null);
    else if (duelTarget && act({ type: 'patrol', unitId: picked[0], at: duelTarget })) resetSelection();
  }

  /** Разыграть тактику на клетку. Роты, которым карта вернула ход, сразу выбраны. */
  function playOn(c: CardInst, key: string) {
    const next = act({ type: 'play', uid: c.uid, target: key });
    if (!next) return;
    resetSelection();
    const again = c.cardId === 'breakthrough' || c.cardId === 'shootAndScoot';
    setTileKey(again ? key : null);
    if (again)
      setPicked(
        groundAt(next, key)
          .filter((u) => u.side === side && !u.acted)
          .map((u) => u.id),
      );
  }

  /** Карта на клетку: рота встаёт сразу, тактика сначала показывает, что именно даст здесь. */
  function playCardAt(c: CardInst, key: string) {
    if (CARDS[c.cardId].type === 'unit') {
      if (act({ type: 'deploy', uid: c.uid, at: key })) clearAll();
      return;
    }
    setDrawer(null);
    aimedAt.current = performance.now();
    setCardTarget(key);
    lookAt(key, 0.6);
  }

  /** Приказ на клетку: движение — сразу, удар — сначала прогноз. */
  function giveOrder(key: string, kind: DragTone, ids: string[]) {
    setDrawer(null);
    if (kind === 'move') {
      // Приказ отдан — экран снова свободен.
      const go = moveOptions(game, ids).get(key) ?? ids;
      const next = act({ type: 'move', unitIds: go, to: key });
      if (!next) return;
      clearAll();
      // Командующий-танкист: танки доехали до противника — сразу выбраны для удара.
      const dash = next.units.filter((u) => go.includes(u.id) && dashed(next, u) && !u.acted).map((u) => u.id);
      if (attackTargets(next, dash).size > 0) {
        setTileKey(next.units.find((u) => u.id === dash[0])!.at);
        setPicked(dash);
      }
      const stop = next.units.find((u) => go.includes(u.id))?.at;
      if (stop && stop !== key) setError(`Наткнулись на противника: остановка на ${stop}`);
      return;
    }
    if (kind === 'patrol') {
      // Там кружит чужой истребитель: сначала прогноз боя, а не сам бой.
      if (patrolRivals(game, side, key).length > 0) {
        aimedAt.current = performance.now();
        setPatrolHover(null);
        setDuelTarget(key);
        lookAt(key, 0.6);
        return;
      }
      // Зона назначена: дальше нажатия на карту снова выбирают клетки, а аэродром остаётся открытым.
      if (act({ type: 'patrol', unitId: ids[0], at: key })) resetSelection();
      return;
    }
    aimedAt.current = performance.now();
    if (kind === 'air') setSortieTarget(key);
    else if (kind === 'fire') setFireTarget(key);
    else {
      setAttackTarget(key);
      setAttackIds(
        ids.filter((id) => {
          const u = game.units.find((x) => x.id === id);
          return u && canAttack(game, u) && neighbors(keyToCoord(key)).some((n) => coordToKey(n) === u.at);
        }),
      );
    }
    lookAt(key, 0.6);
  }

  function onToggleUnit(unit: ViewUnit) {
    setCardUid(null);
    const plane = (id: string) => {
      const u = game.units.find((x) => x.id === id);
      return !!u && isAircraft(game, u);
    };
    setPatrolHover(null);
    setStrafing(false);
    setPicked((p) => {
      if (p.includes(unit.id)) return p.filter((id) => id !== unit.id);
      const same = p.filter((id) => game.units.find((u) => u.id === id)?.at === unit.at && plane(id) === plane(unit.id));
      // Истребитель выбирается один: у него свои приказы — патруль и штурмовка. Ударные к нему можно добавить потом, он их прикроет.
      return isFighter(game, unit.id) && !same.some((id) => isFighter(game, id)) ? [unit.id] : [...same, unit.id];
    });
  }

  function finish(action: Action, target: string | null) {
    const next = act(action);
    if (!next) return;
    resetSelection();
    setTileKey(target);
    if (next.pending) setReactReady(false);
  }

  function onEndTurn() {
    if (game.phase === 'setup') {
      const was = game.active;
      if (!act({ type: 'ready' })) return;
      resetSelection();
      setFortsOpen(false);
      setFortTool(null);
      setTileKey(null);
      if (was === 'defender' && hotseat) {
        setHandover({
          title: 'Подготовка: Атакующий',
          text: 'Оборона закончила расстановку. Передайте экран Атакующему.',
        });
      }
      return;
    }
    if (game.phase === 'prep') {
      if (act({ type: 'ready' })) resetSelection();
      return;
    }
    const next = act({ type: 'endTurn' });
    if (next) {
      resetSelection();
      setTileKey(null);
      if (!next.winner && hotseat)
        setHandover({
          title: `Ход: ${SIDE_NAMES[next.active]}`,
          text: 'Передайте экран сопернику. Карта откроется в его тумане войны.',
        });
    }
  }

  function onReact(uid: string | null) {
    const next = act({ type: 'react', uid });
    if (!next) return;
    setReactReady(false);
    if (!next.winner && hotseat) {
      setHandover({
        title: `Ход: ${SIDE_NAMES[next.active]}`,
        text: 'Ответ на атаку дан. Передайте экран обратно: итог боя — в журнале.',
      });
    }
  }

  // Клетки, где ещё есть кому отдать приказ: кнопка «Готовы» перебирает их по кругу.
  const readyTiles = useMemo(() => {
    if (!playing || botTurn || game.pending) return [];
    const at = new Map<string, string[]>();
    for (const u of game.units) {
      if (u.side !== side || u.acted || isFighter(game, u.id)) continue;
      const slot = `${u.at}:${isAircraft(game, u) ? 'air' : 'ground'}`;
      at.set(slot, [...(at.get(slot) ?? []), u.id]);
    }
    const out = new Set<string>();
    for (const [slot, ids] of at) {
      const key = slot.slice(0, 2);
      if (slot.endsWith('air')) {
        if (sortieTargets(game, ids, pv.visible).size > 0) out.add(key);
        continue;
      }
      const guns = ids.filter((id) => fireBlock(game, game.units.find((u) => u.id === id)!) === null);
      const some = attackTargets(game, ids).size > 0 || ids.some((id) => moveTargets(game, [id]).size > 0);
      if (some || (guns.length > 0 && fireTargets(game, guns, pv.visible).size > 0)) out.add(key);
    }
    return [...out].sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]));
  }, [game, playing, botTurn, side, pv]);

  function nextReady() {
    if (readyTiles.length === 0) return;
    pickTile(readyTiles[(readyTiles.indexOf(tileKey ?? '') + 1) % readyTiles.length]);
  }

  /* — Карту взяли из руки (или роту из резерва) и несут на поле — */

  const benchUnitOf = (key: string) => bench?.units.find((u) => benchKeyOf(u) === key) ?? null;
  const cardOf = (uid: string) => game.cards[side].hand.find((c) => c.uid === uid) ?? null;
  const tileAtPoint = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile')?.dataset.key ?? null;

  const { drag, ghost } = useCardDrag({
    onLift: (id, source) => {
      if (film && !showing) closeFilm();
      setError(null);
      setCarrying(source);
      if (bench) selectBench(id);
      else if (!botTurn && !(card?.uid === id)) selectCard(id);
      // Клетки, куда её можно положить, должны быть на экране; потом камера вернётся сама.
      const c = bench ? null : cardOf(id);
      const unit = bench ? benchUnitOf(id) : null;
      const keys = unit ? [...relocateTargets(game, unit.id)] : c && !botTurn && !cardBlock(c) ? [...cardTiles(c)] : [];
      if (keys.length > 0) setFocus((f) => ({ keys, hiddenOnly: true, n: (f?.n ?? 0) + 1 }));
    },
    onMove: (_, x, y) => setDropKey(tileAtPoint(x, y)),
    onDrop: (id, point, source) => {
      setCarrying(null);
      setDropKey(null);
      setFocus((f) => (f?.keys ? null : f));
      const key = point && tileAtPoint(point.x, point.y);
      if (bench) {
        const unit = benchUnitOf(id);
        if (key && unit) placeUnit(unit, key);
        return;
      }
      const c = hotseat || !botTurn ? cardOf(id) : null;
      // Не вышло — карта возвращается туда, откуда её взяли.
      const back = (why: string | null) => {
        if (source === 'hand') selectCard(null);
        setError(why);
      };
      if (!c) return back(key && botTurn ? 'Сейчас ход противника' : null);
      if (!key) return back(null);
      const block = cardBlock(c);
      if (block) return back(`${cardInfo(pv, side, c).title}: ${block[0].toLowerCase()}${block.slice(1)}`);
      // Карту сами донесли до клетки — это и есть подтверждение.
      if (CARDS[c.cardId].type === 'tactic' && !TARGETED_TACTICS.includes(c.cardId)) finish({ type: 'play', uid: c.uid }, null);
      else if (!cardTiles(c).has(key)) back(`${cardInfo(pv, side, c).title}: на ${key} нельзя, только на подсвеченные клетки`);
      else if (CARDS[c.cardId].type === 'tactic') playOn(c, key);
      else playCardAt(c, key);
    },
  });

  function selectCard(uid: string | null) {
    resetSelection();
    setFortTool(null);
    setTileKey(null);
    setError(null);
    setCardUid(uid);
  }

  function selectBench(key: string | null) {
    clearAll();
    setFortTool(null);
    setFortsOpen(false);
    setBenchKey(key);
  }

  // Выбрана карта, а карта местности приближена — показать ближайший к своему краю ряд, куда её можно положить.
  useEffect(() => {
    if (!(cardUid || benchKey) || carrying || targets.size === 0) return;
    const rows = [...targets].sort((a, b) => Number(a[1]) - Number(b[1]));
    lookAt(rows[side === 'attacker' ? 0 : rows.length - 1], 0.1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardUid, benchKey, carrying]);

  function openLog() {
    closeFilm();
    clearAll();
    setDrawer(drawer === 'log' ? null : 'log');
  }

  const setupHere = game.phase === 'setup' && !botTurn;
  // При ручной расстановке нужнее роты: панель открывается только по делу.
  const setupPanel = setupHere && (!bench || fortsOpen);
  // Пока роту тянут по карте, под картой остаётся резерв: в него её можно вернуть.
  const ordersOpen = carrying !== 'hand' && !!(drawer || setupPanel || busy || card || (tileKey && !benchUnit && !(bench && pulling)));
  const panelOpen = !!scene || ordersOpen;
  // В тесном блоке рука и панель занимают одно место; прогнозу и показу удара место нужно и в просторном.
  const plainTile = !layout.stack && !layout.low && !scene && !drawer && !busy && !card && !!tileKey && playing && !airfieldAt(game, tileKey);
  const handOpen = !showing && (!panelOpen || plainTile || !(layout.compact || (!layout.stack && (busy || scene))));
  // Пока идёт показ удара, кнопки хода не нужны; прогнозу боя на невысоком блоке важнее место.
  const barOpen = !showing && !scene && !(busy && (layout.stack || layout.low));
  const placed = bench ? fieldCount(game, side) : 0;
  const confirmText =
    playing && readyTiles.length > 0
      ? 'Точно? Есть готовые'
      : bench && placed > 0 && bench.units.length > 0 && placed < bench.limit
        ? `Точно? На поле ${placed} из ${bench.limit}`
        : null;
  const advice = playing && !botTurn && !game.winner ? adviceFor(game, pv, unsupplied) : null;
  const hint =
    !hints || game.pending
      ? null
      : game.phase === 'setup'
        ? botTurn
          ? 'Бот расставляет роты. Как закончит — ваша очередь.'
          : bench
            ? benchNote(game)
            : null
        : game.phase === 'prep' && !botTurn
          ? 'Артподготовка: нажмите на батарею, потом на цель. Каждая стреляет один раз, приказы не тратятся.'
          : (advice?.main ?? null);

  // Пока Оборона решает про реакцию, атакованная клетка подсвечена на карте.
  const pendingTarget = game.pending ? new Set([game.pending.action.target]) : undefined;

  let overlay: React.ReactNode = null;
  // Окна ждут, пока показ не дойдёт до них.
  if (scene && !(awaiting && hit)) overlay = null;
  else if (game.winner) {
    if (!winnerSeen)
      overlay = (
        <VictoryDialog
          game={game}
          onMenu={extras ? () => extras.onFinish(game) : onMenu}
          next={extras ? 'К карте операции' : undefined}
          onRestart={extras?.onRestart}
          onClose={() => setWinnerSeen(true)}
        />
      );
  } else if (game.pending && !bots[actor]) {
    overlay =
      reactReady || !hotseat ? (
        <ReactionDialog game={game} view={pv} onReact={onReact} />
      ) : (
        <Handover
          title={`${SIDE_NAMES[actor]}: атака на ${game.pending.action.target}`}
          text={`${SIDE_NAMES[actor]}: возьмите экран, у вас есть реакция на этот бой.`}
          button={`Я — ${SIDE_NAMES[actor]}`}
          onDone={() => setReactReady(true)}
        />
      );
  } else if (handover) {
    overlay = <Handover title={handover.title} text={handover.text} onDone={() => setHandover(null)} />;
  }

  const who = game.winner
    ? 'Партия окончена'
    : botTurn
      ? watching
        ? `Бот: ${SIDE_NAMES[actor]}`
        : 'Ходит бот'
      : hotseat
        ? `Ход: ${SIDE_NAMES[actor]}`
        : 'Ваш ход';

  // Свои цвета у стран, а не у ролей: СССР красный и в наступлении, и в обороне.
  const colors =
    extras && game.sides.attacker.nation === 'de'
      ? ({
          '--side-attacker': 'var(--germany)',
          '--side-defender': 'var(--soviet)',
          '--attacker-text': 'var(--germany-text)',
          '--defender-text': 'var(--soviet-text)',
        } as CSSProperties)
      : undefined;
  const smolder = extras
    ? Object.entries(stage.scars ?? {})
        .filter(([key, s]) => s.wrecks.length > 0 && spv.visible.has(key))
        .map(([key]) => key)
        .slice(-6)
    : undefined;

  return (
    <Flipped value={flip}>
      <div
        style={colors}
        className={`shell ${layout.className}${botTurn ? ' is-bot-turn' : ''}${hints ? '' : ' hints-off'}${carrying ? ' is-carrying' : ''}${scene ? ' has-film' : ''}${scene && !filmPlaying ? ' is-still' : ''}`}
      >
        <div className="shell__top">
          {showing ? (
            <FilmBar scenes={scenes} index={film!.index} viewer={viewer} done={film!.done} onSeek={seek} />
          ) : (
            <Hud game={stage} view={spv} who={who} actor={actor} onMenu={() => setMenuOpen(true)} />
          )}
        </div>

        <div className="shell__map">
          <MapView
            focus={focus}
            anchor={pv.viewer === 'attacker' || flip ? 'end' : 'center'}
            onOrderStart={(key, x, y) => {
              const ok = onPull(key, x, y);
              setPulling(ok);
              return ok;
            }}
            orderTone={(key) => orderKind(key, pulled.current)}
            onOrderMove={(x, y) => {
              if (bench) setOverDock(inDock(x, y));
              else if (playing && zoning(pulled.current)) previewZone(pulled.current[0], tileAtPoint(x, y));
            }}
            onOrder={(key, point) => {
              setPulling(false);
              onPullEnd(key, point);
            }}
          >
            <MapBoard
              map={spv.map}
              selected={scene ? null : (cardTarget ?? sortieTarget ?? duelTarget ?? fireTarget ?? attackTarget ?? tileKey)}
              area={area}
              onSelect={onSelect}
              targets={scene ? undefined : targets}
              attackTargets={scene ? undefined : game.pending ? pendingTarget : attacks}
              fireTargets={scene ? undefined : fireTarget ? new Set([fireTarget]) : fires}
              airTargets={scene ? undefined : sorties}
              drop={dropKey}
              hatched={showSupply ? unsupplied : undefined}
              fogged={fogged}
              patrols={patrolZones}
              patrolsOn={!scene && planesPicked.length > 0}
              flak={scene ? undefined : flakZones}
              onHover={playing && !card && !busy && zoning(picked) ? (key) => previewZone(picked[0], key) : undefined}
              verdicts={scene ? undefined : verdicts}
              effects={scene ? undefined : fx}
              scars={scars}
              smolder={smolder}
              outside={extras?.outside}
              shots={extras ? shots : undefined}
              renderContent={(key) => {
                const here = mapUnits.filter((u) => u.at === key);
                const isPlaneV = (u: ViewUnit) => !!u.role && isAircraft(stage, { side: u.side, role: u.role });
                const units = here.filter((u) => !isPlaneV(u));
                const planes = here.filter(isPlaneV);
                const t = spv.map.tiles[keyToCoord(key).row * 8 + keyToCoord(key).col];
                const smoke = !!spv.smoke[key] && (spv.smoke[key].side === spv.viewer || spv.visible.has(key));
                return (
                  <>
                    {smoke && <span className="tile__smoke" aria-hidden="true" />}
                    {(t.forts.length > 0 || t.damaged || smoke || t.build || t.terrain === 'pontoon') && (
                      <span className="tile__badges">
                        {t.damaged && (
                          <span className="badge badge--damaged" title="Разрушен">
                            ✕
                          </span>
                        )}
                        {t.terrain === 'pontoon' && (
                          <span className="badge badge--pontoon" title="Понтонная переправа">
                            Понтон
                          </span>
                        )}
                        {t.build && (
                          <span className="badge badge--build" title={t.build.what === 'pontoon' ? 'Сапёры наводят понтон' : 'Сапёры строят полевой аэродром'}>
                            {t.build.what === 'pontoon' ? 'Понтон' : 'Аэр.'} {t.build.done}/
                            {t.build.what === 'pontoon' ? RULES.engineer.pontoonSteps : RULES.engineer.fieldAirfieldSteps}
                          </span>
                        )}
                        {smoke && (
                          <span className="badge badge--smoke" title="Дымовая завеса">
                            Дым
                          </span>
                        )}
                        {t.forts.map((f) => (
                          <span key={f} className={`badge badge--${f}`}>
                            {FORT_BADGES[f]}
                          </span>
                        ))}
                      </span>
                    )}
                    {planes.length > 0 && (
                      <span className="tile__air">
                        {planes.map((u) => (
                          <UnitToken key={u.id} sides={spv.sides} unit={u} picked={picked.includes(u.id)} air move={moves[u.id]} />
                        ))}
                      </span>
                    )}
                    {units.length > 0 && (
                      <span className="tile__units">
                        {units.map((u) => (
                          <UnitToken key={u.id} sides={spv.sides} unit={u} picked={picked.includes(u.id) || attackIds.includes(u.id)} move={moves[u.id]} />
                        ))}
                      </span>
                    )}
                  </>
                );
              }}
            />
            {scene && <FilmOverlay key={sceneId} scene={scene} hit={hit} solo={solo} />}
            {scene && scene.type !== 'summary' && (
              <canvas key={`c${sceneId}`} ref={canvas} className="cinema" width={CINEMA_SIZE} height={CINEMA_SIZE} aria-hidden="true" />
            )}
          </MapView>

          {flash && (
            <div key={flash.id} className={`cardflash${flash.own ? ' cardflash--own' : ''}`} role="status">
              <b>{flash.label}</b>
              <PlayCard cardId={flash.cardId} />
            </div>
          )}
          {banner && (
            <div key={banner.id} className={`fxbanner fxbanner--${banner.tone}`} role="status">
              <b>{banner.text}</b>
              {banner.detail && <span>{banner.detail}</span>}
            </div>
          )}
          {error && (
            <p className="toast" role="alert">
              {error}
            </p>
          )}
        </div>

        <section className={`shell__dock${overDock ? ' is-drop' : ''}`} ref={dock} aria-label="Приказы и рука">
          {game.winner && winnerSeen && (
            <p className="final-banner">
              Победа: {SIDE_NAMES[game.winner.side]} — {game.winner.reason}.{' '}
              <button className="btn btn--link" onClick={extras ? () => extras.onFinish(game) : onMenu}>
                {extras ? 'К карте операции' : 'Новая партия'}
              </button>
              {extras && (
                <>
                  {' '}
                  <button className="btn btn--link" onClick={extras.onRestart}>
                    Переиграть бой
                  </button>
                </>
              )}
            </p>
          )}
          {!layout.brief && !panelOpen && <Ticker log={spv.log} hint={hint} onOpen={openLog} />}
          <div className="dock__main">
            {!panelOpen && layout.brief && <Brief log={spv.log} hint={hint} tips={hints && advice ? advice.tips : []} onOpen={openLog} />}
            {scene && (
              <FilmPanel
                scenes={scenes}
                index={film!.index}
                viewer={viewer}
                first={film!.steps[0].prev}
                hit={hit}
                short={!showing}
                playing={filmPlaying}
                speed={rateLabel}
                solo={solo}
                onSolo={setSolo}
                onSeek={seek}
                onPlay={() => {
                  setSolo(null);
                  setPaused(solo ? false : !paused);
                }}
                onSpeed={() => setSpeed(SPEEDS[(SPEEDS.findIndex((x) => x.id === speed) + 1) % SPEEDS.length].id)}
                onClose={closeFilm}
              />
            )}
            {!scene && ordersOpen && (
              <GamePanel
                game={game}
                drawer={drawer}
                view={pv}
                tileKey={tileKey}
                unsupplied={unsupplied}
                picked={picked}
                moveCount={card ? 0 : targets.size}
                attackCount={attacks.size}
                cardUid={card?.uid ?? null}
                cardTarget={cardTarget}
                cardTargets={targets.size}
                cardBlock={card ? cardBlock(card) : null}
                drag={drag}
                onPlayCard={() => card && (cardTarget ? playOn(card, cardTarget) : finish({ type: 'play', uid: card.uid }, tileKey))}
                onDiscardCard={() => card && finish({ type: 'discard', uid: card.uid }, tileKey)}
                fortTool={fortTool}
                onFortTool={(f) => {
                  resetSelection();
                  setFortTool(f);
                }}
                onAutoSetup={autoSetup}
                onRecall={bench ? () => recall(picked) : null}
                onBoost={(action) => {
                  const next = act(action);
                  // Усиление само выбило всех: атаковать некого, роты остаются выбранными и могут просто войти.
                  if (next && attackTarget && !attackTargets(next, attackIds).has(attackTarget)) cancelOrder();
                }}
                attackTarget={attackTarget}
                attackIds={attackIds}
                fireTarget={fireTarget}
                fireIds={batteries}
                sortieTarget={sortieTarget}
                duelTarget={duelTarget}
                onSortie={confirmOrder}
                strafing={strafing}
                onStrafing={(on) => {
                  cancelOrder();
                  setStrafing(on);
                }}
                onRebase={(to) => finish({ type: 'rebase', unitIds: planesPicked, to }, to)}
                onEngineer={(unitId, o) => finish({ type: 'engineer', unitId, task: o.task, at: o.at }, tileKey)}
                canFireAtAttack={!!attackTarget && batteries.length > 0 && fireTargets(game, batteries, pv.visible).has(attackTarget)}
                onClear={() => {
                  clearAll();
                  setFortsOpen(false);
                  setFortTool(null);
                }}
                showSupply={showSupply}
                onToggleUnit={onToggleUnit}
                onToggleAttacker={(u) => setAttackIds((ids) => (ids.includes(u.id) ? ids.filter((id) => id !== u.id) : [...ids, u.id]))}
                onAttack={confirmOrder}
                onCancelAttack={cancelOrder}
                onFire={confirmOrder}
                onSwitchToFire={() => {
                  setFireTarget(attackTarget);
                  setAttackTarget(null);
                  setAttackIds([]);
                }}
                onToggleSupply={() => setShowSupply((v) => !v)}
                locked={botTurn}
              />
            )}
            {handOpen &&
              (bench ? (
                <BenchHand
                  game={game}
                  selected={benchUnit ? benchKey : null}
                  onSelect={selectBench}
                  drag={drag}
                  onAuto={autoSetup}
                  onRecallAll={() => recall(game.units.filter((u) => u.side === side && !isAircraft(game, u)).map((u) => u.id))}
                />
              ) : (
                <Hand view={pv} selected={card?.uid ?? null} blockOf={cardBlock} onSelect={selectCard} drag={drag} />
              ))}
          </div>
          {barOpen && (
            <TurnBar
              view={pv}
              locked={botTurn || !!game.winner}
              over={!!game.winner}
              ready={readyTiles.length}
              confirm={confirmText}
              tips={hints && advice ? advice.tips.length : 0}
              onNext={nextReady}
              onAdvice={
                layout.brief || !playing
                  ? undefined
                  : () => {
                      clearAll();
                      setDrawer(drawer === 'advice' ? null : 'advice');
                    }
              }
              cards={bench ? bench.units.length : pv.hand.length}
              onCards={
                panelOpen && !handOpen
                  ? () => {
                      closeFilm();
                      clearAll();
                      setFortsOpen(false);
                      setFortTool(null);
                    }
                  : undefined
              }
              forts={
                bench && side === 'defender'
                  ? {
                      points: fortPointsOf(game) - fortPointsUsed(game),
                      open: fortsOpen,
                      onToggle: () => {
                        clearAll();
                        setFortTool(null);
                        setFortsOpen(!fortsOpen);
                      },
                    }
                  : undefined
              }
              onEndTurn={onEndTurn}
              onUndo={extras ? (past.length > 0 && !botTurn && !game.pending ? undo : null) : undefined}
              onReplay={
                cinema && game.phase === 'play'
                  ? lastTurn && !botTurn
                    ? () => {
                        clearAll();
                        setPaused(false);
                        const list = scenesOf(lastTurn, viewer, true);
                        const enemy = list.findIndex((s) => s.type !== 'summary' && s.side !== viewer);
                        setFilm({ mode: 'replay', steps: lastTurn, done: true, index: Math.max(0, enemy), n: ++filmNo.current });
                      }
                    : null
                  : undefined
              }
            />
          )}
        </section>
        {ghost}
        {menuOpen && (
          <BattleMenu
            game={game}
            viewer={pv.viewer}
            withBot={!hotseat}
            speed={speed}
            onSpeed={setSpeed}
            paused={paused}
            onPause={cinema ? undefined : () => setPaused((x) => !x)}
            hints={hints}
            onHints={onHints}
            showSupply={showSupply}
            onToggleSupply={() => setShowSupply((v) => !v)}
            onSave={extras ? undefined : () => downloadSave(game, bots)}
            onAuto={extras && !game.winner ? () => extras.onAuto(game) : undefined}
            onRestart={extras?.onRestart}
            exitLabel={extras && 'К карте операции'}
            sound={sound}
            onSound={
              extras &&
              (() => {
                setSoundOn(!sound);
                setSound(!sound);
              })
            }
            onCards={() => {
              setMenuOpen(false);
              setPaused(!!film);
              onView('cards');
            }}
            onRules={() => {
              setMenuOpen(false);
              setPaused(!!film);
              onView('rules');
            }}
            onExit={onMenu}
            onClose={() => setMenuOpen(false)}
          />
        )}
        {overlay}
      </div>
    </Flipped>
  );
}
