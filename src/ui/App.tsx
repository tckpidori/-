import { useMemo, useState } from 'react';
import { STANDARD } from '../data/scenarios/standard';
import { applyAction, deployTargets, moveTargets, newGame, unitsAt, type Action, type GameState, type Unit } from '../engine/game';
import { suppliedTiles } from '../engine/supply';
import type { Tile } from '../engine/types';
import { coordToKey } from '../engine/map';
import { MapBoard } from './MapBoard';
import { GamePanel } from './GamePanel';
import { UnitToken } from './UnitToken';
import { CardGallery } from './CardGallery';
import './app.css';
import './game.css';

type View = 'map' | 'cards';

export function App() {
  const [view, setView] = useState<View>('map');
  const [game, setGame] = useState<GameState>(() => newGame());
  const [tileKey, setTileKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [deployRole, setDeployRole] = useState<string | null>(null);
  const [showSupply, setShowSupply] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const targets = useMemo(() => {
    if (deployRole) return deployTargets(game, game.active, deployRole);
    if (picked.length > 0 && game.sides[game.active].orders > 0) return moveTargets(game, picked);
    return new Set<string>();
  }, [game, picked, deployRole]);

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

  function onSelect(tile: Tile) {
    const key = coordToKey(tile.coord);
    if (targets.has(key)) {
      const ok = deployRole ? act({ type: 'deploy', role: deployRole, at: key }) : act({ type: 'move', unitIds: picked, to: key });
      if (ok) {
        setDeployRole(null);
        setPicked([]);
        setTileKey(key);
      }
      return;
    }
    setDeployRole(null);
    setTileKey(key);
    // Свои готовые роты на клетке выбираются сразу все — их можно снять кликом в панели.
    setPicked(unitsAt(game, key).filter((u) => u.side === game.active && !u.acted).map((u) => u.id));
  }

  function onToggleUnit(unit: Unit) {
    setDeployRole(null);
    setPicked((p) => (p.includes(unit.id) ? p.filter((id) => id !== unit.id) : [...p.filter((id) => game.units.find((u) => u.id === id)?.at === unit.at), unit.id]));
  }

  function onEndTurn() {
    if (act({ type: 'endTurn' })) {
      setPicked([]);
      setDeployRole(null);
      setTileKey(null);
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
            map={game.map}
            selected={tileKey}
            onSelect={onSelect}
            targets={targets}
            hatched={showSupply ? unsupplied : undefined}
            renderContent={(key) => {
              const units = unitsAt(game, key);
              if (units.length === 0) return null;
              return (
                <span className="tile__units">
                  {units.map((u) => (
                    <UnitToken key={u.id} game={game} unit={u} picked={picked.includes(u.id)} />
                  ))}
                </span>
              );
            }}
          />
          <GamePanel
            game={game}
            tileKey={tileKey}
            unsupplied={unsupplied}
            picked={picked}
            moveCount={deployRole ? 0 : targets.size}
            deployRole={deployRole}
            showSupply={showSupply}
            error={error}
            onToggleUnit={onToggleUnit}
            onDeployRole={(role) => {
              setDeployRole(role);
              setPicked([]);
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
    </div>
  );
}
