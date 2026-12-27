import { useContext, type ReactNode } from 'react';
import { CARDS } from '../data/cards';
import { NATIONS } from '../data/nations';
import { PHASE_NAMES } from '../data/rules';
import { airForce, enemyOf, timeOf, type GameState } from '../engine/game';
import { coordToKey, keyToCoord } from '../engine/map';
import type { Side } from '../engine/types';
import { art } from './art';
import { sceneTitle, type DuelScene, type Loss, type MarchScene, type Scene, type StrikeScene, type SummaryScene } from './film';
import { Flipped, screenX, screenY } from './orient';
import { PlayCard } from './PlayCard';
import './film.css';

/*
  Показ хода: полоса эпизодов сверху, разбор эпизода в панели и разметка поверх карты —
  кто стрелял, куда и что из этого вышло.
*/

/* — Полоса эпизодов — */

export function FilmBar({
  scenes,
  index,
  viewer,
  done,
  onSeek,
}: {
  scenes: Scene[];
  index: number;
  viewer: Side;
  done: boolean;
  onSeek: (index: number) => void;
}) {
  const scene = scenes[index];
  const { day, part } = timeOf(scenes[0].before);
  const last = scenes.length - 1;
  return (
    <header className="filmbar">
      <span className="filmbar__time">
        Сутки {day} · {PHASE_NAMES[part].toLowerCase()}
      </span>
      <b className="filmbar__title" role="status">
        {sceneTitle(scene, viewer)}
        <small>
          {index + 1}/{scenes.length}
        </small>
      </b>
      <button type="button" className="btn btn--small filmbar__skip" onClick={() => onSeek(last)} disabled={index === last}>
        {done ? 'К итогам' : 'К атаке'}
      </button>
      <div className="filmbar__ticks" role="group" aria-label="Эпизоды хода">
        {scenes.map((s, i) => (
          <button
            key={i}
            type="button"
            className={`tick tick--${s.type === 'summary' ? 'end' : s.side}${i === index ? ' is-now' : i < index ? ' is-past' : ''}`}
            onClick={() => onSeek(i)}
            aria-label={`Эпизод ${i + 1}: ${sceneTitle(s, viewer)}`}
            aria-current={i === index}
          >
            {/* Отрезок заполняют часы эпизода: cinema.ts. */}
            <i>{i === index && <b key={i} />}</i>
          </button>
        ))}
      </div>
    </header>
  );
}

/* — Панель эпизода — */

function Hp({ loss, hit, max }: { loss: Loss; hit: boolean; max: number }) {
  return (
    <span className="filmhp" aria-hidden="true">
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i >= loss.before ? 'is-gone' : i >= loss.after && hit ? 'is-hit' : ''} />
      ))}
    </span>
  );
}

function StrikeInfo({ scene, hit, solo, onSolo }: { scene: StrikeScene; hit: boolean; solo: string | null; onSolo: (id: string | null) => void }) {
  const picked = scene.shooters.find((s) => s.id === solo);
  return (
    <>
      <div className="film__head">
        <h2 className="panel__title">
          {scene.kind === 'attack' ? 'Штурм' : 'Удар по'} {scene.at}
        </h2>
        {hit ? <b className={`film__tag film__tag--${scene.tone}`}>{scene.tag}</b> : <b className="film__phase" />}
      </div>
      {scene.hits.length > 0 && (
        <ul className="film__hits">
          {scene.hits.map((l) => (
            <li key={l.id} className={`filmunit filmunit--${l.side}${hit && l.after === 0 ? ' is-dead' : ''}`}>
              <img src={l.art} alt="" />
              <span>
                <b>{l.title}</b>
                <Hp loss={l} hit={hit} max={Math.max(l.before, 1)} />
              </span>
              <em>{hit ? (l.after === 0 ? 'разбита' : `${l.before} → ${l.after}`) : l.before}</em>
            </li>
          ))}
        </ul>
      )}
      {scene.reply && (
        <p className="film__reply">
          <img src={art(`cards/tac_${scene.reply}.webp`)} alt="" />
          <span>
            <b>Ответ: {CARDS[scene.reply].name}</b>
            {CARDS[scene.reply].short}
          </span>
        </p>
      )}
      <p className="film__why">{picked ? picked.detail : hit ? scene.caption : 'Кто бьёт — ниже, номера те же, что на карте.'}</p>
      <div className="film__from">
        <h3>{scene.kind === 'attack' ? 'Атакуют' : scene.kind === 'air' ? 'Вылетели' : 'Стреляли'}</h3>
        {picked && (
          <button type="button" className="btn btn--link" onClick={() => onSolo(null)}>
            Показать всех
          </button>
        )}
      </div>
      <ul className="film__guns">
        {scene.shooters.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className={`filmunit filmunit--${s.side}${solo === s.id ? ' is-solo' : ''}${hit && s.dead ? ' is-dead' : ''}`}
              onClick={() => onSolo(solo === s.id ? null : s.id)}
              aria-pressed={solo === s.id}
            >
              {s.art ? <img src={s.art} alt="" /> : <span className="filmunit__fog">?</span>}
              <i className="filmunit__no">{i + 1}</i>
              <span>
                <b>{s.title}</b>
                <small>{s.note}</small>
              </span>
              <em>
                {!hit && scene.kind === 'air' ? 'в пути' : s.value}
                {s.label && (hit || scene.kind !== 'air') && <small>{s.label}</small>}
                {hit && s.lost > 0 && <small className="is-loss">{s.dead ? 'погибла' : `потери −${s.lost}`}</small>}
              </em>
            </button>
          </li>
        ))}
      </ul>
      {scene.fogNote && <p className="film__fog">{scene.fogNote}</p>}
    </>
  );
}

function DuelInfo({ scene, viewer, hit }: { scene: DuelScene; viewer: Side; hit: boolean }) {
  const list = [scene.own, scene.foe].sort((a, b) => Number(b.side === viewer) - Number(a.side === viewer));
  const { own, foe } = scene.clash;
  const force = (l: Loss) => (l === scene.own ? own : foe);
  // Из чего сложилась сила: «Як-9 — прочность 3, своя земля +1».
  const why = (l: Loss) =>
    `${l.title} — ${airForce(scene.before, scene.before.units.find((u) => u.id === l.id)!, scene.at)
      .map((p, i) => `${p.label} ${i ? '+' : ''}${p.value}`)
      .join(', ')}`;
  const [winner, loser] = own > foe ? [scene.own, scene.foe] : [scene.foe, scene.own];
  const verdict =
    own === foe
      ? 'Силы равны: оба теряют 1.'
      : `${winner.title} сильнее на ${Math.abs(own - foe)}: он остаётся в небе цел, ${loser.title} ${loser.after ? `теряет ${loser.before - loser.after} и садится` : 'сбит'}.`;
  return (
    <>
      <div className="film__head">
        <h2 className="panel__title">Воздушный бой над {scene.at}</h2>
      </div>
      <ul className="film__hits">
        {list.map((l) => (
          <li key={l.id} className={`filmunit filmunit--${l.side}${hit && l.after === 0 ? ' is-dead' : ''}`}>
            <img src={l.art} alt="" />
            <span>
              <b>{l.title}</b>
              <Hp loss={l} hit={hit} max={Math.max(l.before, 1)} />
              {hit && l.after > 0 && scene.landed.includes(l.id) && <small>садится на ремонт</small>}
            </span>
            <em>{!hit || l.after === l.before ? l.before : l.after === 0 ? 'сбит' : `${l.before} → ${l.after}`}</em>
          </li>
        ))}
      </ul>
      <p className="film__why">{hit ? verdict : `Силы ${list.map((l) => `${force(l)}`).join(' против ')}. ${list.map(why).join('. ')}.`}</p>
    </>
  );
}

function MarchInfo({ scene, viewer }: { scene: MarchScene; viewer: Side }) {
  return (
    <>
      <h2 className="panel__title">{sceneTitle(scene, viewer)}</h2>
      {scene.losses.length > 0 && (
        <p className="film__why">
          Потери: {scene.losses.map((l) => `${l.title} на ${l.at} −${l.before - l.after}${l.after ? '' : ', рота погибла'}`).join('; ')}.
        </p>
      )}
      <ul className="film__guns">
        {scene.items.map((i) => (
          <li key={i.id}>
            <span className={`filmunit filmunit--${i.side}`}>
              {i.art ? <img src={i.art} alt="" /> : <span className="filmunit__fog">{i.title === 'Скрытая рота' ? '?' : '⚒'}</span>}
              <span>
                <b>{i.title}</b>
                <small>{i.text}</small>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function SummaryInfo({ scene, first, viewer }: { scene: SummaryScene; first: GameState; viewer: Side }) {
  const now = scene.after;
  const total = (side: Side) => {
    const list = scene.losses.filter((l) => l.side === side);
    return { hp: list.reduce((n, l) => n + l.before - l.after, 0), dead: list.filter((l) => l.after === 0).length };
  };
  const block = (side: Side, title: string) => {
    const t = total(side);
    return (
      <div className={`filmsum filmsum--${side}`}>
        <b>{title}</b>
        <strong>
          {t.hp ? `−${t.hp}` : '0'} <small>прочности</small>
        </strong>
        <span>{t.dead ? `погибло рот: ${t.dead}` : t.hp ? 'все роты живы' : 'без потерь'}</span>
        <span>дух {first.morale[side] === now.morale[side] ? now.morale[side] : `${first.morale[side]} → ${now.morale[side]}`}</span>
      </div>
    );
  };
  return (
    <>
      <h2 className="panel__title">Итоги хода</h2>
      <div className="film__sums">
        {block(viewer, 'Наши потери')}
        {block(enemyOf(viewer), 'Потери врага, видимые')}
      </div>
      <ul className="film__points">
        {now.map.tiles.flatMap((t, i) => {
          if (!t.keyPoint || !t.owner) return [];
          const was = first.map.tiles[i].owner;
          return (
            <li key={i} className={`filmpoint filmpoint--${t.owner}`}>
              <b>{coordToKey(t.coord)}</b> {NATIONS[now.sides[t.owner].nation].name}
              {was !== t.owner && <small>{t.owner === viewer ? 'взят' : 'потерян'}</small>}
            </li>
          );
        })}
      </ul>
      <p className="film__why">
        {scene.marks.length > 0
          ? 'Нажмите на отметку на карте, чтобы увидеть, кто нанёс урон.'
          : scene.step === 0
            ? 'Противник ничего не сделал.'
            : 'Боёв не было, либо они прошли вне вашего обзора.'}
      </p>
    </>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

export interface FilmPanelProps {
  scenes: Scene[];
  index: number;
  viewer: Side;
  /** Состояние до первого действия записи: с ним сравниваются итоги. */
  first: GameState;
  /** Удар уже дошёл до цели. */
  hit: boolean;
  /** Показ собственного удара посреди хода: без перемотки. */
  short: boolean;
  playing: boolean;
  speed: string;
  /** Показательный ролик из меню: идёт по кругу, без итогов. */
  demo?: boolean;
  solo: string | null;
  onSolo: (id: string | null) => void;
  onSeek: (index: number) => void;
  onPlay: () => void;
  onSpeed: () => void;
  onClose: () => void;
}

export function FilmPanel({
  scenes,
  index,
  viewer,
  first,
  hit,
  short,
  playing,
  speed,
  demo = false,
  solo,
  onSolo,
  onSeek,
  onPlay,
  onSpeed,
  onClose,
}: FilmPanelProps) {
  const scene = scenes[index];
  const last = !demo && index === scenes.length - 1;
  const awaiting = scene.type === 'strike' && scene.awaiting;
  let body: ReactNode;
  if (scene.type === 'strike') body = <StrikeInfo scene={scene} hit={hit} solo={solo} onSolo={onSolo} />;
  else if (scene.type === 'march') body = <MarchInfo scene={scene} viewer={viewer} />;
  else if (scene.type === 'duel') body = <DuelInfo scene={scene} viewer={viewer} hit={hit} />;
  else if (scene.type === 'summary') body = <SummaryInfo scene={scene} first={first} viewer={viewer} />;
  else
    body = (
      <div className="film__card">
        <PlayCard cardId={scene.cardId} />
        <div>
          <h2 className="panel__title">{sceneTitle(scene, viewer)}</h2>
          <p className="film__why">{CARDS[scene.cardId].text}</p>
          {scene.cells.length > 0 && <p className="film__why">Клетки: {scene.cells.join(', ')}.</p>}
        </div>
      </div>
    );
  return (
    <section className={`gpanel film${short ? ' film--short' : ''}`} aria-label="Показ хода">
      <div className="film__body" key={index}>
        {body}
      </div>
      {short ? (
        <div className="film__transport">
          <button type="button" className="btn film__pause" onClick={onPlay}>
            {playing ? 'Пауза' : 'Пуск'}
          </button>
          <button type="button" className="btn film__rate" onClick={onSpeed} aria-label={`Скорость показа: ${speed}`}>
            {speed}
          </button>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Дальше
          </button>
        </div>
      ) : (
        <div className="film__transport">
          <button type="button" className="iconbtn" onClick={() => onSeek(index - 1)} disabled={index === 0} aria-label="Предыдущий эпизод">
            <Icon d="M6 5v14M19 5L9 12l10 7z" />
          </button>
          <button type="button" className="iconbtn film__play" onClick={last ? () => onSeek(0) : onPlay} disabled={awaiting}>
            {last && !awaiting ? (
              <>
                <Icon d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" /> <span>Сначала</span>
              </>
            ) : playing ? (
              <>
                <Icon d="M8 5v14M16 5v14" /> <span>Пауза</span>
              </>
            ) : (
              <>
                <Icon d="M7 4l13 8-13 8z" /> <span>Пуск</span>
              </>
            )}
          </button>
          <button
            type="button"
            className="iconbtn"
            onClick={() => onSeek(demo ? (index + 1) % scenes.length : index + 1)}
            disabled={last}
            aria-label="Следующий эпизод"
          >
            <Icon d="M18 5v14M5 5l10 7-10 7z" />
          </button>
          <button type="button" className="iconbtn" onClick={onSpeed} aria-label={`Скорость показа: ${speed}`}>
            {speed}
          </button>
          <button type="button" className="btn btn--primary film__leave" onClick={onClose}>
            {demo ? 'В меню' : awaiting ? 'Ответить' : 'К приказам'}
          </button>
        </div>
      )}
    </section>
  );
}

/* — Разметка поверх карты. Поле 800×800, клетка 100 — */

type P = [number, number];

function Arrow({ from, to, side, dashed, faint }: { from: P; to: P; side: Side; dashed?: boolean; faint?: boolean }) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const [ux, uy] = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
  // Соседние клетки: стрелка короткая, поэтому начинается у самой середины и заходит глубже.
  const near = len < 150;
  const gap = near ? 24 : 40;
  const start: P = [from[0] + ux * (near ? 12 : 24), from[1] + uy * (near ? 12 : 24)];
  const tip: P = [to[0] - ux * gap, to[1] - uy * gap];
  const neck: P = [tip[0] - ux * 17, tip[1] - uy * 17];
  const d = `M${start[0]} ${start[1]}L${neck[0]} ${neck[1]}`;
  const head = `M${tip[0]} ${tip[1]}L${neck[0] - uy * 13} ${neck[1] + ux * 13}L${neck[0] + uy * 13} ${neck[1] - ux * 13}Z`;
  return (
    <g className={`farrow farrow--${side}${dashed ? ' farrow--dashed' : ''}${faint ? ' is-faint' : ''}`}>
      <path className="farrow__halo" d={`${d}${head}`} />
      <path className="farrow__line" d={d} />
      <path className="farrow__head" d={head} />
      <path className="farrow__run" d={d} pathLength={100} />
    </g>
  );
}

function Tag({ x, y, text, tone, size = 26 }: { x: number; y: number; text: string; tone: string; size?: number }) {
  const w = text.length * size * 0.5 + size * 0.7;
  return (
    <g className={`ftag ftag--${tone}`} transform={`translate(${x} ${y})`}>
      <g className="ftag__in">
        <rect x={-w / 2} y={-size * 0.66} width={w} height={size * 1.32} rx={size * 0.2} />
        <text y={size * 0.36} fontSize={size} textAnchor="middle">
          {text}
        </text>
      </g>
    </g>
  );
}

export function FilmOverlay({ scene, hit, solo }: { scene: Scene; hit: boolean; solo: string | null }) {
  const flip = useContext(Flipped);
  const corner = (key: string): P => {
    const c = keyToCoord(key);
    return [screenX(flip, c.col) * 100, screenY(flip, c.row) * 100];
  };
  const center = (key: string): P => {
    const [x, y] = corner(key);
    return [x + 50, y + 50];
  };
  const box = (key: string, tone: string) => {
    const [x, y] = corner(key);
    return <rect key={`${tone}${key}`} className={`fcell fcell--${tone}`} x={x + 2} y={y + 2} width={96} height={96} rx={5} />;
  };
  /** Плашка на верхнем крае клетки; у верхнего ряда — на нижнем, чтобы не уехала под полосу эпизодов. */
  const above = (key: string, text: string, tone: string, size?: number, low = false) => {
    const [x, y] = corner(key);
    return <Tag key={`t${key}${text}`} x={x + 50} y={low || y === 0 ? y + 100 : y + 2} text={text} tone={tone} size={size} />;
  };
  const dim = (lit: string[]) => (
    <path
      className="fdim"
      fillRule="evenodd"
      d={`M-100 -100H900V900H-100Z${[...new Set(lit)]
        .map(corner)
        .map(([x, y]) => `M${x} ${y}h100v100h-100Z`)
        .join('')}`}
    />
  );
  /** Потери по клеткам. */
  const losses = (skip?: string) => {
    const by = new Map<string, { n: number; dead: number; side: Side }>();
    for (const l of scene.losses) {
      if (l.at === skip) continue;
      const m = by.get(l.at) ?? { n: 0, dead: 0, side: l.side };
      m.n += l.before - l.after;
      m.dead += Number(l.after === 0);
      by.set(l.at, m);
    }
    return [...by].map(([at, m]) => above(at, `${m.dead ? '✕ ' : ''}−${m.n}`, m.side, 24));
  };

  let marks: ReactNode = null;
  let shade: ReactNode = null;
  if (scene.type === 'strike') {
    const to = center(scene.at);
    const fog = scene.fog ? center(scene.fog) : to;
    // Плашка — с той стороны клетки, куда не упираются стрелки.
    const under = scene.shooters.some((s) => (s.from ? center(s.from) : fog)[1] < to[1] - 20);
    const groups = new Map<string, { ids: string[]; nos: number[] }>();
    scene.shooters.forEach((s, i) => {
      const key = s.from ?? '';
      const g = groups.get(key) ?? { ids: [], nos: [] };
      g.ids.push(s.id);
      g.nos.push(i + 1);
      groups.set(key, g);
    });
    const list = [...groups];
    shade = dim([...scene.cells, ...scene.flak]);
    marks = (
      <>
        {list.map(([key]) => key && key !== scene.at && box(key, scene.side))}
        {scene.flak.map((k) => box(k, enemyOf(scene.side)))}
        {box(scene.at, 'target')}
        {list.map(([key, g]) => (
          <Arrow
            key={key}
            from={key ? center(key) : fog}
            to={to}
            side={scene.side}
            dashed={!key || scene.kind === 'air'}
            faint={!!solo && !g.ids.includes(solo)}
          />
        ))}
        {list.map(([key, g]) => {
          if (!key)
            return (
              <g key="fog" className={`ffog ffog--${scene.side}`} transform={`translate(${fog[0]} ${fog[1]})`}>
                <circle r={26} />
                <text y={12} fontSize={34} textAnchor="middle">
                  {scene.kind === 'raid' ? '✹' : '?'}
                </text>
              </g>
            );
          const [x, y] = corner(key);
          return (
            <Tag key={`n${key}`} x={x + 6 + g.nos.length * 7} y={to[1] > y + 60 ? y + 10 : y + 90} text={g.nos.join('·')} tone={`no-${scene.side}`} size={24} />
          );
        })}
        {hit && losses(scene.at)}
        {(hit || scene.awaiting) && above(scene.at, scene.tag, scene.awaiting ? 'bad' : scene.tone, scene.tag.length > 4 ? 26 : 38, under)}
      </>
    );
  } else if (scene.type === 'duel') {
    const tag = (l: Loss, low: boolean) => above(scene.at, !l.after ? 'сбит' : l.after < l.before ? `−${l.before - l.after}` : 'цел', l.side, 30, low);
    marks = (
      <>
        {box(scene.at, 'target')}
        {hit && tag(scene.own, true)}
        {hit && tag(scene.foe, false)}
      </>
    );
  } else if (scene.type === 'march') {
    marks = (
      <>
        {scene.items.map((i) => i.to && box(i.to, i.side))}
        {scene.items.map((i) => i.from && !i.to && box(i.from, i.side))}
        {[...new Map(scene.items.map((i) => [`${i.from}${i.to}`, i])).values()].map(
          (i) => i.from && i.to && <Arrow key={i.id} from={center(i.from)} to={center(i.to)} side={i.side} dashed />,
        )}
        {scene.items.map((i) => i.to && i.tag && above(i.to, i.tag, i.side, 18))}
        {hit && losses()}
      </>
    );
  } else if (scene.type === 'card') {
    shade = scene.cells.length > 0 && dim(scene.cells);
    marks = (
      <>
        {scene.cells.map((k) => box(k, 'target'))}
        {hit && losses()}
      </>
    );
  } else {
    marks = (
      <>
        {scene.marks.map((m) => box(m.at, m.side))}
        {scene.marks.map((m) => above(m.at, m.text, m.side, 26))}
      </>
    );
  }
  return (
    <>
      <svg className="filmlayer filmlayer--shade" viewBox="0 0 800 800" aria-hidden="true">
        {shade}
      </svg>
      <svg className="filmlayer" viewBox="0 0 800 800" aria-hidden="true">
        {marks}
      </svg>
    </>
  );
}
