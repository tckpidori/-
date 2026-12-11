import { useMemo, useState } from 'react';
import { STANDARD } from '../data/scenarios/standard';
import {
  applyAction,
  attackTargets,
  canAttack,
  deployTargets,
  fireBlock,
  fireTargets,
  isAircraft,
  sortieTargets,
  isSuppressed,
  moveTargets,
  newGame,
  SIDE_NAMES,
  type Action,
  type GameState,
} from '../engine/game';
import { coordToKey, keyToCoord, neighbors } from '../engine/map';
import { suppliedTiles } from '../engine/supply';
import type { Tile } from '../engine/types';
import { getPlayerView, type ViewUnit } from '../engine/vision';
import { MapBoard } from './MapBoard';
import { GamePanel } from './GamePanel';
import { UnitToken } from './UnitToken';
import { CardGallery } from './CardGallery';
import './app.css';
import './game.css';

type View = 'map' | 'cards';

const FORT_BADGES = { trench: 'Ок', bunker: 'ДОТ', mines: 'Мн', obstacle: 'Заг' } as const;

export function App() {
  const [view, setView] = useState<View>('map');
  const [game, setGame] = useState<GameState>(() => newGame());
  const [tileKey, setTileKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [deployRole, setDeployRole] = useState<string | null>(null);
  const [attackTarget, setAttackTarget] = useState<string | null>(null);
  const [attackIds, setAttackIds] = useState<string[]>([]);
  const [fireTarget, setFireTarget] = useState<string | null>(null);
  const [sortieTarget, setSortieTarget] = useState<string | null>(null);
  const [showSupply, setShowSupply] = useState(false);
  const [handover, setHandover] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // UI показывает только то, что видит ходящая сторона.
  const pv = useMemo(() => getPlayerView(game, game.active), [game]);

  const unsupplied = useMemo(() => {
    const out = new Set<string>();
    for (const side of ['attacker', 'defender'] as const) {
      const ok = suppliedTiles(game.map, side);
      for (const t of game.map.tiles) {
        const key = coordToKey(t.coord);
        if (t.owner === side && !ok.has(key)) out.add(key);
      }
    }
    return out;
  }, [game]);

  const fogged = useMemo(
    () => new Set(game.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => !pv.visible.has(k))),
    [game, pv],
  );

  // Готовые батареи среди выбранных: они стреляют все вместе по одной цели.
  const batteries = useMemo(
    () => picked.filter((id) => {
      const u = game.units.find((x) => x.id === id);
      return u && fireBlock(game, u) === null;
    }),
    [game, picked],
  );
  const planesPicked = useMemo(() => picked.filter((id) => {
    const u = game.units.find((x) => x.id === id);
    return u && isAircraft(game, u);
  }), [game, picked]);
  const sorties = useMemo(() => {
    if (sortieTarget) return new Set([sortieTarget]);
    if (planesPicked.length === 0 || deployRole) return new Set<string>();
    return sortieTargets(game, planesPicked, pv.visible);
  }, [game, planesPicked, deployRole, sortieTarget, pv]);
  const busy = !!(attackTarget || fireTarget || sortieTarget);

  const fires = useMemo(() => {
    if (deployRole || busy || batteries.length === 0) return new Set<string>();
    return fireTargets(game, batteries, pv.visible);
  }, [game, batteries, deployRole, busy, pv]);

  const targets = useMemo(() => {
    if (busy || planesPicked.length > 0) return new Set<string>();
    if (deployRole) return deployTargets(game, game.active, deployRole);
    if (picked.length > 0 && game.sides[game.active].orders > 0) return moveTargets(game, picked);
    return new Set<string>();
  }, [game, picked, deployRole, busy, planesPicked]);

  const attacks = useMemo(() => {
    if (deployRole || picked.length === 0) return new Set<string>();
    if (attackTarget) return new Set([attackTarget]);
    if (busy) return new Set<string>();
    return attackTargets(game, picked);
  }, [game, picked, deployRole, attackTarget, busy]);

  function act(action: Action) {
    try {
      setGame(applyAction(game, action));
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  function resetSelection() {
    setPicked([]);
    setDeployRole(null);
    setAttackTarget(null);
    setAttackIds([]);
    setFireTarget(null);
    setSortieTarget(null);
  }

  function onSelect(tile: Tile) {
    const key = coordToKey(tile.coord);
    if (busy) return;
    if (sorties.has(key)) {
      setSortieTarget(key);
      return;
    }
    if (attacks.has(key)) {
      setAttackTarget(key);
      setAttackIds(picked.filter((id) => {
        const u = game.units.find((x) => x.id === id);
        return u && canAttack(game, u) && neighbors(keyToCoord(key)).some((n) => coordToKey(n) === u.at);
      }));
      return;
    }
    if (fires.has(key)) {
      setFireTarget(key);
      return;
    }
    if (targets.has(key)) {
      const ok = deployRole ? act({ type: 'deploy', role: deployRole, at: key }) : act({ type: 'move', unitIds: picked, to: key });
      if (ok) {
        resetSelection();
        setTileKey(key);
      }
      return;
    }
    resetSelection();
    setTileKey(key);
    // Свои готовые роты на клетке выбираются сразу все — лишние можно снять кликом в панели.
    if (!isSuppressed(game, key)) {
      setPicked(
        pv.units
          .filter((u) => u.at === key && u.side === game.active && !u.acted && u.role && !isAircraft(game, { side: u.side, role: u.role }))
          .map((u) => u.id),
      );
    }
  }

  function onToggleUnit(unit: ViewUnit) {
    setDeployRole(null);
    const plane = (id: string) => {
      const u = game.units.find((x) => x.id === id);
      return !!u && isAircraft(game, u);
    };
    setPicked((p) =>
      p.includes(unit.id)
        ? p.filter((id) => id !== unit.id)
        : [...p.filter((id) => game.units.find((u) => u.id === id)?.at === unit.at && plane(id) === plane(unit.id)), unit.id],
    );
  }

  function onSortie() {
    if (!sortieTarget) return;
    if (act({ type: 'sortie', target: sortieTarget, unitIds: planesPicked })) {
      const target = sortieTarget;
      resetSelection();
      setTileKey(target);
    }
  }

  function onRebase(to: string) {
    if (act({ type: 'rebase', unitIds: planesPicked, to })) {
      resetSelection();
      setTileKey(to);
    }
  }

  function onAttack() {
    if (!attackTarget) return;
    if (act({ type: 'attack', target: attackTarget, unitIds: attackIds })) {
      const target = attackTarget;
      resetSelection();
      setTileKey(target);
    }
  }

  function onFire() {
    if (!fireTarget) return;
    if (act({ type: 'fire', target: fireTarget, unitIds: batteries })) {
      const target = fireTarget;
      resetSelection();
      setTileKey(target);
    }
  }

  function onEndTurn() {
    if (act({ type: 'endTurn' })) {
      resetSelection();
      setTileKey(null);
      setHandover(true);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="topbar__title">Линия фронта</h1>
        <nav className="tabs" aria-label="Разделы">
          <button className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')} aria-current={view === 'map'}>
            Бой
          </button>
          <button className={view === 'cards' ? 'is-active' : ''} onClick={() => setView('cards')} aria-current={view === 'cards'}>
            Карточки
          </button>
        </nav>
        <p className="topbar__scenario">
          Сценарий «{STANDARD.name}», {STANDARD.days} суток
        </p>
      </header>

      {view === 'map' ? (
        <main className="board">
          <MapBoard
            map={pv.map}
            selected={sortieTarget ?? fireTarget ?? attackTarget ?? tileKey}
            onSelect={onSelect}
            targets={targets}
            attackTargets={attacks}
            fireTargets={fireTarget ? new Set([fireTarget]) : fires}
            airTargets={sorties}
            hatched={showSupply ? unsupplied : undefined}
            fogged={fogged}
            renderContent={(key) => {
              const here = pv.units.filter((u) => u.at === key);
              const isPlaneV = (u: ViewUnit) => !!u.role && isAircraft(game, { side: u.side, role: u.role });
              const units = here.filter((u) => !isPlaneV(u));
              const planes = here.filter(isPlaneV);
              const t = pv.map.tiles[keyToCoord(key).row * 8 + keyToCoord(key).col];
              const suppressed = isSuppressed(pv, key);
              return (
                <>
                  {(t.forts.length > 0 || suppressed || t.damaged) && (
                    <span className="tile__badges">
                      {suppressed && <span className="badge badge--suppressed" title="Подавлена">!</span>}
                      {t.damaged && <span className="badge badge--damaged" title="Разрушен">✕</span>}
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
                        <UnitToken key={u.id} sides={pv.sides} unit={u} picked={picked.includes(u.id)} air />
                      ))}
                    </span>
                  )}
                  {units.length > 0 && (
                    <span className="tile__units">
                      {units.map((u) => (
                        <UnitToken key={u.id} sides={pv.sides} unit={u} picked={picked.includes(u.id) || attackIds.includes(u.id)} />
                      ))}
                    </span>
                  )}
                </>
              );
            }}
          />
          <GamePanel
            game={game}
            view={pv}
            tileKey={tileKey}
            unsupplied={unsupplied}
            picked={picked}
            moveCount={deployRole ? 0 : targets.size}
            attackCount={attacks.size}
            deployRole={deployRole}
            attackTarget={attackTarget}
            attackIds={attackIds}
            fireTarget={fireTarget}
            fireIds={batteries}
            sortieTarget={sortieTarget}
            onSortie={onSortie}
            onRebase={onRebase}
            canFireAtAttack={!!attackTarget && batteries.length > 0 && fireTargets(game, batteries, pv.visible).has(attackTarget)}
            showSupply={showSupply}
            error={error}
            onToggleUnit={onToggleUnit}
            onToggleAttacker={(u) => setAttackIds((ids) => (ids.includes(u.id) ? ids.filter((id) => id !== u.id) : [...ids, u.id]))}
            onAttack={onAttack}
            onCancelAttack={() => {
              setAttackTarget(null);
              setAttackIds([]);
              setFireTarget(null);
              setSortieTarget(null);
            }}
            onFire={onFire}
            onSwitchToFire={() => {
              setFireTarget(attackTarget);
              setAttackTarget(null);
              setAttackIds([]);
            }}
            onDeployRole={(role) => {
              resetSelection();
              setDeployRole(role);
            }}
            onToggleSupply={() => setShowSupply((v) => !v)}
            onEndTurn={onEndTurn}
          />
        </main>
      ) : (
        <main>
          <CardGallery />
        </main>
      )}

      {handover && view === 'map' && (
        <div className="handover" role="dialog" aria-modal="true">
          <div className="handover__box">
            <h2>Ход: {SIDE_NAMES[game.active]}</h2>
            <p>Передайте экран сопернику. Карта откроется в его тумане войны.</p>
            <button className="btn" onClick={() => setHandover(false)} autoFocus>
              Я готов
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
