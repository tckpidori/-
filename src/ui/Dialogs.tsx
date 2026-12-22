import { CARDS } from '../data/cards';
import { art } from './art';
import { cardCost, objectiveStatus, reactionOptions, SIDE_NAMES, timeOf, unitDef, type GameState } from '../engine/game';
import type { PlayerView } from '../engine/vision';

/** Передача экрана в игре вдвоём: прячет карту, пока к экрану не сядет нужный игрок. */
export function Handover({ title, text, button = 'Я готов', onDone }: { title: string; text: string; button?: string; onDone: () => void }) {
  return (
    <div className="handover" role="dialog" aria-modal="true">
      <div className="handover__box">
        <h2>{title}</h2>
        <p>{text}</p>
        <button className="btn" onClick={onDone} autoFocus>
          {button}
        </button>
      </div>
    </div>
  );
}

/** Окно реакции: Оборона видит, кто и куда атакует, и решает, сыграть ли реакцию. */
export function ReactionDialog({ game, view, onReact }: { game: GameState; view: PlayerView; onReact: (uid: string | null) => void }) {
  const action = game.pending!.action;
  const side = view.viewer;
  const attackers = action.unitIds.map((id) => view.units.find((u) => u.id === id));
  const names = attackers.map((u) => (u?.role ? unitDef(view, { side: u.side, role: u.role }).title : 'скрытая рота'));
  const defenders = view.units.filter((u) => u.at === action.target && u.side === side && u.role);
  const options = reactionOptions(game);

  return (
    <div className="handover handover--react" role="dialog" aria-modal="true" aria-labelledby="react-title">
      <div className="react">
        <p className="react__kicker">
          {SIDE_NAMES[side]} · {view.sides[side].supply} ⛽
        </p>
        <h2 id="react-title">Атака на {action.target}</h2>
        <p className="react__who">
          Атакуют: {names.join(', ')}.<br />
          Держат клетку: {defenders.map((u) => unitDef(view, { side, role: u.role! }).title).join(', ')}.
        </p>
        <p className="react__hint">Можно сыграть одну реакцию на этот бой.</p>
        <ul className="react__cards">
          {options.map(({ card, block }) => (
            <li key={card.uid}>
              <button className="rcard" disabled={!!block} onClick={() => onReact(card.uid)}>
                <img className="rcard__art" src={art(`cards/tac_${card.cardId}.webp`)} alt="" />
                <span className="hcard__cost">{cardCost(game, side, card)}</span>
                <b>{CARDS[card.cardId].name}</b>
                <span>{CARDS[card.cardId].text}</span>
                {block && <em>{block}</em>}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn react__skip" onClick={() => onReact(null)}>
          Без реакции
        </button>
      </div>
    </div>
  );
}

export function VictoryDialog({
  game,
  onMenu,
  onClose,
  next = 'Новая партия',
}: {
  game: GameState;
  onMenu: () => void;
  onClose: () => void;
  /** Что написано на главной кнопке. */
  next?: string;
}) {
  const w = game.winner!;
  const { day } = timeOf({ round: Math.max(1, game.round - 1) });
  const o = objectiveStatus(game);
  return (
    <div className="handover" role="dialog" aria-modal="true" aria-labelledby="win-title">
      <div className={`handover__box victory victory--${w.side}`}>
        <p className="victory__kicker">Партия окончена · сутки {day}</p>
        <h2 id="win-title">Победа: {SIDE_NAMES[w.side]}</h2>
        <p>{w.reason[0].toUpperCase() + w.reason.slice(1)}.</p>
        <dl className="victory__stats">
          <div>
            <dt>Боевой дух</dt>
            <dd>
              {game.morale.attacker} : {game.morale.defender}
            </dd>
          </div>
          <div>
            <dt>{game.custom ? 'Опорные пункты у Атакующего' : 'Город у Атакующего'}</dt>
            <dd>
              {o.city} из {game.custom ? 3 : 4}
            </dd>
          </div>
          {game.custom ? (
            <div>
              <dt>Потеряно рот</dt>
              <dd>
                {game.stats.lost.attacker} : {game.stats.lost.defender}
              </dd>
            </div>
          ) : (
            <div>
              <dt>Высоты</dt>
              <dd>{o.heights} из 2</dd>
            </div>
          )}
        </dl>
        <div className="victory__actions">
          <button className="btn" onClick={onMenu} autoFocus>
            {next}
          </button>
          <button className="btn btn--ghost" onClick={onClose}>
            Посмотреть карту
          </button>
        </div>
      </div>
    </div>
  );
}
