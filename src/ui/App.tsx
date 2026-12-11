import { useMemo, useState } from 'react';
import { STANDARD } from '../data/scenarios/standard';
import { coordToKey, parseScenarioMap } from '../engine/map';
import type { Tile } from '../engine/types';
import { MapBoard } from './MapBoard';
import { TilePanel } from './TilePanel';
import { CardGallery } from './CardGallery';
import './app.css';

type View = 'map' | 'cards';

export function App() {
  const [view, setView] = useState<View>('map');
  const map = useMemo(() => parseScenarioMap(STANDARD), []);
  const [selected, setSelected] = useState<Tile | null>(null);

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="topbar__title">Линия фронта</h1>
        <nav className="tabs" aria-label="Разделы">
          <button className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')} aria-current={view === 'map'}>
            Карта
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
          <MapBoard map={map} selected={selected ? coordToKey(selected.coord) : null} onSelect={setSelected} />
          <TilePanel tile={selected} />
        </main>
      ) : (
        <main>
          <CardGallery />
        </main>
      )}
    </div>
  );
}
