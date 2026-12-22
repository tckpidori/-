import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { botAction } from '../bot/bot';
import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  applyAction,
  attackTargets,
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
  groundAt,
  isAircraft,
  isSuppressed,
  moveTargets,
  newGame,
  outcomeOf,
  patrolsOf,
  supportUnits,
  unitDef,
  relocateTargets,
  scootTargets,
  SIDE_NAMES,
  sortieTargets,
  tacticTargets,
  TARGETED_TACTICS,
  tileOf,
  type Action,
  type CardInst,
  type GameState,
  type NewGameOptions,
  type Patrol,
  type Scar,
} from '../engine/game';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import { suppliedTiles } from '../engine/supply';
import type { FortId, TerrainId, Tile } from '../engine/types';
import { getPlayerView, hiddenRoles, previewCombat, type PlayerView, type ViewUnit } from '../engine/vision';
import { art } from './art';
import type { Shot } from './BattleFx';
import { MapBoard, type PatrolLine, type Verdict } from './MapBoard';
import { MapView, type DragTone, type Focus } from './MapView';
import { diffFx, type Fx, type FxBanner } from './fx';
import { adviceFor, GamePanel } from './GamePanel';
import { Flipped } from './orient';
import { shotOf } from './shots';
import { play, setSoundOn, soundOn } from './sound';
import { Ticker } from './Log';
import { BattleMenu, Hud, SPEEDS, TurnBar, type SpeedId } from './Hud';
import { UnitToken, type TokenMove } from './UnitToken';
import { CardGallery } from './CardGallery';
import { Hand } from './Hand';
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
}

function mergeScars(old: Record<string, Scar>, fresh: Record<string, Scar> | undefined): Record<string, Scar> {
  const out = { ...old };
  for (const [key, s] of Object.entries(fresh ?? {})) {
    const was = old[key];
    out[key] = was ? { craters: was.craters + s.craters, burnt: was.burnt + s.burnt, wrecks: [...was.wrecks, ...s.wrecks].slice(-3) } : s;
  }
  return out;
}

/** Приказ не открыл ни одной новой роты противника и ничего не решил случаем — его можно взять назад. */
function undoable(prev: GameState, next: GameState, before: PlayerView): boolean {
  if (next.pending || next.winner || next.active !== prev.active || next.phase !== prev.phase || next.rng !== prev.rng) return false;
  const known = (v: PlayerView) => v.units.filter((u) => u.side !== v.viewer).map((u) => `${u.id}:${u.role ?? ''}:${u.hp ?? ''}`);
  const old = new Set(known(before));
  return (
    known(getPlayerView(next, before.viewer)).every((k) => old.has(k)) && next.units.reduce((n, u) => n + u.hp, 0) >= prev.units.reduce((n, u) => n + u.hp, 0)
  );
}
const UNDO_ACTIONS: Action['type'][] = ['move', 'deploy', 'patrol', 'rebase', 'scoot', 'relocate', 'fortify', 'unfortify', 'autoSetup'];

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
  const [fortTool, setFortTool] = useState<FortId | null>(null);
  const [attackTarget, setAttackTarget] = useState<string | null>(null);
  const [attackIds, setAttackIds] = useState<string[]>([]);
  const [fireTarget, setFireTarget] = useState<string | null>(null);
  const [sortieTarget, setSortieTarget] = useState<string | null>(null);
  const [patrolHover, setPatrolHover] = useState<Patrol | null>(null);
  const [drawer, setDrawer] = useState<'log' | 'advice' | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  /** Карту из руки сейчас несут на поле: панель не должна закрывать клетки. */
  const [carrying, setCarrying] = useState(false);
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
  const [shots, setShots] = useState<Shot[]>([]);
  const lastAction = useRef<Action | null>(null);
  const [past, setPast] = useState<GameState[]>([]);
  const [sound, setSound] = useState(soundOn);
  const scars = useMemo(() => (extras ? mergeScars(extras.scars, game.scars) : undefined), [extras, game.scars]);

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
  const prevGame = useRef(game);
  useEffect(() => {
    const prev = prevGame.current;
    prevGame.current = game;
    if (prev === game) return;
    if (prev.seed === game.seed && prev.phase !== 'setup') {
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
        lookAt(game.units.find((u) => u.id === ids[0])!.at);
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
    if (game.log.length <= prev.log.length) return;
    const { fx: fresh, banner: b } = diffFx(prev, game, viewer, pv.visible);
    const shot = extras ? shotOf(prev, lastAction.current, fresh, viewer, pv.visible, flip) : null;
    if (shot) setShots((list) => [...list.slice(-6), shot]);
    if (extras && game.winner) play(game.winner.side === viewer ? 'win' : 'lose', 1200);
    if (fresh.length) {
      lookAt(fresh[fresh.length - 1].at);
      setFx((list) => [...list, ...fresh]);
      const ids = new Set(fresh.map((f) => f.id));
      setTimeout(() => setFx((list) => list.filter((f) => !ids.has(f.id))), 1800 + (fresh[0].delay ?? 0));
    }
    if (b) {
      setBanner(b);
      setTimeout(() => setBanner((cur) => (cur?.id === b.id ? null : cur)), b.detail && /атака/.test(b.detail) ? 3200 : 2000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game]);

  // Ход бота: по одному действию с паузой, чтобы было видно, что он делает.
  useEffect(() => {
    if (!botTurn || paused) return;
    // Ответ на атаку не тянем: игрок ждёт, чем она кончится.
    const delay = game.pending ? 250 : SPEEDS.find((x) => x.id === speed)!.delay;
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

  const fogged = useMemo(() => new Set(game.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => !pv.visible.has(k))), [game, pv]);

  const card = cardUid ? (game.cards[side].hand.find((c) => c.uid === cardUid) ?? null) : null;

  function cardBlock(c: CardInst): string | null {
    if (game.phase !== 'play') return 'Карты разыгрываются, когда начнётся бой';
    const def = CARDS[c.cardId];
    if (def.type === 'reaction') return 'Играется в ответ на атаку противника';
    const cost = cardCost(game, side, c);
    if (cost > game.sides[side].supply) return `Нужно ${cost} ⛽, есть ${game.sides[side].supply}`;
    if (def.type === 'unit' && !c.free && deploysSpent(game, side)) return `Лимит выкладки на этот ход исчерпан: ${deployLimit(game, side)}`;
    if (def.type === 'unit' && deployTargets(game, side, def.unitId!).size === 0) return 'Некуда выложить';
    if (def.type === 'unit' && !c.free && game.sides[side].orders + game.effects.flankOrders < 1) return 'Нужен приказ: выложить роту стоит 1 приказ';
    if (TARGETED_TACTICS.includes(c.cardId) && tacticTargets(game, c.cardId).size === 0) return 'Нет подходящей своей клетки';
    return null;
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
  // В налёт летят ударные и разведчики; истребители стоят на патруле.
  const strikersPicked = useMemo(() => planesPicked.filter((id) => !isFighter(game, id)), [game, planesPicked]);
  const patrolLines = useMemo(() => {
    if (game.phase !== 'play') return [];
    const lines: PatrolLine[] = (['attacker', 'defender'] as const).flatMap((s) =>
      patrolsOf(game, s).map((u) => ({ side: s, ...u.patrol!, plane: extras && art(`planes/${game.sides[s].nation}_fighter.webp`) })),
    );
    if (patrolHover) lines.push({ side, ...patrolHover, preview: true });
    return lines;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, patrolHover, side]);
  const busy = !!(attackTarget || fireTarget || sortieTarget);

  const sorties = useMemo(() => {
    if (sortieTarget) return new Set([sortieTarget]);
    if (!playing || strikersPicked.length === 0 || card) return new Set<string>();
    return sortieTargets(game, strikersPicked, pv.visible);
  }, [game, strikersPicked, card, sortieTarget, pv, playing]);

  const fires = useMemo(() => {
    if (card || busy || batteries.length === 0 || game.phase === 'setup') return new Set<string>();
    return fireTargets(game, batteries, pv.visible);
  }, [game, batteries, card, busy, pv]);

  const scoots = useMemo(
    () => (playing && picked.length === 1 && !card && !busy ? scootTargets(game, picked[0]) : new Set<string>()),
    [game, picked, card, busy, playing],
  );

  const targets = useMemo(() => {
    if (busy || planesPicked.length > 0) return new Set<string>();
    if (game.phase === 'setup') {
      if (fortTool) {
        return new Set(
          game.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => tileOf(game, k).forts.includes(fortTool) || fortBlock(game, k, fortTool) === null),
        );
      }
      if (picked.length === 0) return new Set<string>();
      // Куда можно переставить всю выбранную группу.
      const sets = picked.map((id) => relocateTargets(game, id));
      return new Set(
        [...sets[0]].filter((k) => sets.every((s) => s.has(k)) && TERRAIN[tileOf(game, k).terrain].capacity - groundAt(game, k).length >= picked.length),
      );
    }
    if (!playing) return new Set<string>();
    if (card) {
      if (cardBlock(card)) return new Set<string>();
      const def = CARDS[card.cardId];
      if (def.type === 'unit') return deployTargets(game, side, def.unitId!);
      if (TARGETED_TACTICS.includes(card.cardId)) return tacticTargets(game, card.cardId);
      return new Set<string>();
    }
    if (scoots.size > 0) return scoots;
    if (picked.length > 0) return moveTargets(game, picked);
    return new Set<string>();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, picked, card, busy, planesPicked, fortTool, scoots, playing]);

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
      const p = previewCombat(pv, ids, key, own, pool);
      const best = outcomeOf(p.attack - p.defenseMin);
      const worst = outcomeOf(p.attack - p.defenseMax);
      const wins = (o: string) => o === 'broken' || o === 'rout';
      out.set(key, wins(worst) ? 'win' : wins(best) ? 'risk' : 'lose');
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
    setGame(past[past.length - 1]);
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
    setPatrolHover(null);
    setDrawer(null);
  }

  function clearAll() {
    resetSelection();
    setTileKey(null);
    setError(null);
  }

  /** Чем станет приказ выбранным ротам или карте на этой клетке. */
  function orderKind(key: string): DragTone | null {
    if (!playing && game.phase !== 'prep') return null;
    if (card) return targets.has(key) ? 'move' : null;
    if (picked.length === 0) return null;
    if (playing && strikersPicked.length > 0 && sortieTargets(game, strikersPicked, pv.visible).has(key)) return 'air';
    if (playing && planesPicked.length === 0 && attackTargets(game, picked).has(key)) return 'attack';
    if (batteries.length > 0 && fireTargets(game, batteries, pv.visible).has(key)) return 'fire';
    if (!playing || planesPicked.length > 0) return null;
    const steps = picked.length === 1 ? scootTargets(game, picked[0]) : new Set<string>();
    return (steps.size > 0 ? steps : moveTargets(game, picked)).has(key) ? 'move' : null;
  }

  function pickTile(key: string) {
    resetSelection();
    setTileKey(key);
    lookAt(key, 1);
    // Свои готовые роты на клетке выбираются сразу все — лишние можно снять кликом в панели.
    const ready = pv.units.filter((u) => u.at === key && u.side === side && !u.acted && u.role);
    const ground = ready.filter((u) => !isAircraft(game, { side: u.side, role: u.role! }));
    // На аэродроме без готовых рот сразу выбираются ударные самолёты — голубые цели видны с первого клика.
    const strikers = game.phase === 'play' ? ready.filter((u) => isAircraft(game, { side: u.side, role: u.role! }) && !isFighter(game, u.id)) : [];
    setPicked((ground.length > 0 ? ground : strikers).map((u) => u.id));
  }

  function onSelect(tile: Tile) {
    const key = coordToKey(tile.coord);
    setError(null);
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
        setTileKey(key);
        return;
      }
      if (targets.has(key)) {
        let next: GameState = game;
        try {
          for (const id of picked) next = applyAction(next, { type: 'relocate', unitId: id, to: key });
          remember('relocate', next);
          setGame(next);
          setError(null);
        } catch (e) {
          setError((e as Error).message);
        }
        resetSelection();
        setTileKey(key);
        return;
      }
      pickTile(key);
      return;
    }

    // Прогноз уже открыт: второе нажатие по цели подтверждает приказ, нажатие мимо — отменяет или меняет цель.
    if (busy && key === (attackTarget ?? fireTarget ?? sortieTarget)) {
      if (performance.now() - aimedAt.current > 350) confirmOrder();
      return;
    }
    if (busy) cancelOrder();

    const kind = orderKind(key);
    if (kind) {
      giveOrder(key, kind);
      return;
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
  }

  function confirmOrder() {
    if (attackTarget) {
      if (attackIds.length > 0) finish({ type: 'attack', target: attackTarget, unitIds: attackIds }, null);
    } else if (fireTarget) finish({ type: 'fire', target: fireTarget, unitIds: batteries }, null);
    else if (sortieTarget) finish({ type: 'sortie', target: sortieTarget, unitIds: strikersPicked }, null);
  }

  /** Приказ на клетку: движение и карта — сразу, удар — сначала прогноз. */
  function giveOrder(key: string, kind: DragTone) {
    setDrawer(null);
    aimedAt.current = performance.now();
    if (kind === 'air') setSortieTarget(key);
    else if (kind === 'fire') setFireTarget(key);
    else if (kind === 'attack') {
      setAttackTarget(key);
      setAttackIds(
        picked.filter((id) => {
          const u = game.units.find((x) => x.id === id);
          return u && canAttack(game, u) && neighbors(keyToCoord(key)).some((n) => coordToKey(n) === u.at);
        }),
      );
    } else {
      let ok: GameState | null;
      if (card) {
        ok = CARDS[card.cardId].type === 'unit' ? act({ type: 'deploy', uid: card.uid, at: key }) : act({ type: 'play', uid: card.uid, target: key });
      } else if (picked.length === 1 && scootTargets(game, picked[0]).has(key)) {
        ok = act({ type: 'scoot', unitId: picked[0], to: key });
      } else {
        ok = act({ type: 'move', unitIds: picked, to: key });
      }
      // Приказ отдан — карта снова свободна.
      if (ok) clearAll();
      return;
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
    // Истребитель выбирается один: ему назначают линию патруля, в налёт он не летит.
    setPicked((p) =>
      p.includes(unit.id)
        ? p.filter((id) => id !== unit.id)
        : isFighter(game, unit.id)
          ? [unit.id]
          : [...p.filter((id) => game.units.find((u) => u.id === id)?.at === unit.at && plane(id) === plane(unit.id) && !isFighter(game, id)), unit.id],
    );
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

  /** Карту из руки отпустили над полем. */
  function onDropCard(x: number, y: number) {
    const key = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile')?.dataset.key;
    if (!card) return;
    const targeted = CARDS[card.cardId].type === 'unit' || TARGETED_TACTICS.includes(card.cardId);
    if (!targeted) return;
    if (key && targets.has(key)) giveOrder(key, 'move');
    else {
      resetSelection();
      if (key) setError(`Сюда эту карту положить нельзя: ${key}`);
    }
  }

  // Выбрана карта — показать ближайший к своему краю ряд, куда её можно положить: он бывает под панелью.
  useEffect(() => {
    if (!cardUid || carrying || targets.size === 0) return;
    const rows = [...targets].sort((a, b) => Number(a[1]) - Number(b[1]));
    lookAt(rows[side === 'attacker' ? 0 : rows.length - 1], 0.1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardUid, carrying]);

  const setupHere = game.phase === 'setup' && !botTurn;
  const panelOpen = !carrying && !!(drawer || setupHere || busy || card || tileKey);
  const advice = playing && !botTurn && !game.winner ? adviceFor(game, pv, unsupplied) : null;
  const hint =
    !hints || game.pending
      ? null
      : game.phase === 'setup'
        ? botTurn
          ? 'Бот расставляет роты. Как закончит — ваша очередь.'
          : null
        : game.phase === 'prep' && !botTurn
          ? 'Артподготовка: нажмите на батарею, потом на цель. Каждая стреляет один раз, приказы не тратятся.'
          : (advice?.main ?? null);

  // Пока Оборона решает про реакцию, атакованная клетка подсвечена на карте.
  const pendingTarget = game.pending ? new Set([game.pending.action.target]) : undefined;

  let overlay: React.ReactNode = null;
  if (game.winner) {
    if (!winnerSeen)
      overlay = (
        <VictoryDialog
          game={game}
          onMenu={extras ? () => extras.onFinish(game) : onMenu}
          next={extras ? 'К карте операции' : undefined}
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
    ? Object.entries(game.scars ?? {})
        .filter(([key, s]) => s.wrecks.length > 0 && pv.visible.has(key))
        .map(([key]) => key)
        .slice(-6)
    : undefined;

  return (
    <Flipped value={flip}>
      <div
        style={colors}
        className={`shell${botTurn ? ' is-bot-turn' : ''}${hints ? '' : ' hints-off'}${panelOpen ? ' has-panel' : ''}${setupHere ? ' is-setup' : ''}`}
      >
        <MapView
          focus={focus}
          anchor={pv.viewer === 'attacker' || flip ? 'end' : 'center'}
          orderFrom={!botTurn && !card && !busy && picked.length > 0 && game.phase !== 'setup' ? tileKey : null}
          orderTone={orderKind}
          onOrder={(key) => {
            const kind = orderKind(key);
            if (kind) giveOrder(key, kind);
          }}
          panel={panelOpen}
          fitRequest={fitRequest}
        >
          <MapBoard
            map={pv.map}
            selected={sortieTarget ?? fireTarget ?? attackTarget ?? tileKey}
            onSelect={onSelect}
            targets={targets}
            attackTargets={game.pending ? pendingTarget : attacks}
            fireTargets={fireTarget ? new Set([fireTarget]) : fires}
            airTargets={sorties}
            hatched={showSupply ? unsupplied : undefined}
            fogged={fogged}
            patrols={patrolLines}
            verdicts={verdicts}
            effects={fx}
            scars={scars}
            smolder={smolder}
            outside={extras?.outside}
            shots={extras ? shots : undefined}
            renderContent={(key) => {
              const here = pv.units.filter((u) => u.at === key);
              const isPlaneV = (u: ViewUnit) => !!u.role && isAircraft(game, { side: u.side, role: u.role });
              const units = here.filter((u) => !isPlaneV(u));
              const planes = here.filter(isPlaneV);
              const t = pv.map.tiles[keyToCoord(key).row * 8 + keyToCoord(key).col];
              const suppressed = isSuppressed(pv, key);
              const smoke = !!pv.smoke[key] && (pv.smoke[key].side === pv.viewer || pv.visible.has(key));
              return (
                <>
                  {(t.forts.length > 0 || suppressed || t.damaged || smoke || t.build || t.terrain === 'pontoon') && (
                    <span className="tile__badges">
                      {suppressed && (
                        <span className="badge badge--suppressed" title="Подавлена">
                          !
                        </span>
                      )}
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
                        <UnitToken key={u.id} sides={pv.sides} unit={u} picked={picked.includes(u.id)} air move={moves[u.id]} />
                      ))}
                    </span>
                  )}
                  {units.length > 0 && (
                    <span className="tile__units">
                      {units.map((u) => (
                        <UnitToken key={u.id} sides={pv.sides} unit={u} picked={picked.includes(u.id) || attackIds.includes(u.id)} move={moves[u.id]} />
                      ))}
                    </span>
                  )}
                </>
              );
            }}
          />
        </MapView>

        <div className="overlay">
          <Hud game={game} view={pv} who={who} actor={actor} onMenu={() => setMenuOpen(true)} />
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
          <Ticker
            log={pv.log}
            hint={hint}
            onOpen={() => {
              clearAll();
              setDrawer(drawer === 'log' ? null : 'log');
            }}
          />
          {game.winner && winnerSeen && (
            <p className="final-banner">
              Победа: {SIDE_NAMES[game.winner.side]} — {game.winner.reason}.{' '}
              <button className="btn btn--link" onClick={extras ? () => extras.onFinish(game) : onMenu}>
                {extras ? 'К карте операции' : 'Новая партия'}
              </button>
            </p>
          )}
          {panelOpen && (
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
              cardTargets={targets.size}
              cardBlock={card ? cardBlock(card) : null}
              onPlayCard={() => card && finish({ type: 'play', uid: card.uid }, tileKey)}
              onDiscardCard={() => card && finish({ type: 'discard', uid: card.uid }, tileKey)}
              fortTool={fortTool}
              onFortTool={(f) => {
                resetSelection();
                setFortTool(f);
              }}
              onAutoSetup={() => {
                resetSelection();
                act({ type: 'autoSetup' });
              }}
              attackTarget={attackTarget}
              attackIds={attackIds}
              fireTarget={fireTarget}
              fireIds={batteries}
              sortieTarget={sortieTarget}
              onSortie={confirmOrder}
              onPatrol={(unitId, p) => {
                setPatrolHover(null);
                if (act({ type: 'patrol', unitId, ...p })) setPicked([]);
              }}
              onPatrolHover={setPatrolHover}
              onRebase={(to) => finish({ type: 'rebase', unitIds: planesPicked, to }, to)}
              onEngineer={(unitId, o) => finish({ type: 'engineer', unitId, task: o.task, at: o.at }, tileKey)}
              canFireAtAttack={!!attackTarget && batteries.length > 0 && fireTargets(game, batteries, pv.visible).has(attackTarget)}
              onClear={clearAll}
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
          <div className="tray" data-inset="bottom">
            <Hand
              view={pv}
              selected={card?.uid ?? null}
              blockOf={cardBlock}
              onSelect={(uid) => {
                resetSelection();
                setFortTool(null);
                setTileKey(null);
                setError(null);
                setCardUid(uid);
              }}
              onCarry={setCarrying}
              onDrop={onDropCard}
            />
            <TurnBar
              view={pv}
              locked={botTurn || !!game.winner}
              over={!!game.winner}
              ready={readyTiles.length}
              tips={hints && advice ? advice.tips.length : 0}
              onNext={nextReady}
              onFit={() => setFitRequest((n) => n + 1)}
              onAdvice={() => {
                clearAll();
                setDrawer(drawer === 'advice' ? null : 'advice');
              }}
              onEndTurn={onEndTurn}
              onUndo={extras ? (past.length > 0 && !botTurn && !game.pending ? undo : null) : undefined}
            />
          </div>
        </div>
        {menuOpen && (
          <BattleMenu
            game={game}
            viewer={pv.viewer}
            withBot={!hotseat}
            speed={speed}
            onSpeed={setSpeed}
            paused={paused}
            onPause={() => setPaused((x) => !x)}
            hints={hints}
            onHints={onHints}
            showSupply={showSupply}
            onToggleSupply={() => setShowSupply((v) => !v)}
            onSave={extras ? undefined : () => downloadSave(game, bots)}
            onAuto={extras && !game.winner ? () => extras.onAuto(game) : undefined}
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
              onView('cards');
            }}
            onRules={() => {
              setMenuOpen(false);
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
