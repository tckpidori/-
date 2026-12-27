import { CARDS } from '../data/cards';
import { cardCost, objectiveStatus, reactionOptions, SIDE_NAMES, timeOf, unitDef, type GameState } from '../engine/game';
import type { PlayerView } from '../engine/vision';
import { replyForecast, type ReplyForecast } from './cardPlay';
import { PlayCard } from './PlayCard';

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

/** Чем кончится бой: удержим ли клетку и кто сколько потеряет. */
function Outcome({ f, target }: { f: ReplyForecast; target: string }) {
  const loss = (l: ReplyForecast['own']) => (l.hp === 0 ? 'без потерь' : `−${l.hp}${l.dead ? `, погибнет рот: ${l.dead}` : ''}`);
  return (
    <span className="outcome">
      <b className={`outcome__chip outcome__chip--${f.held ? 'good' : 'bad'}`}>{f.held ? `${target} удержим` : `${target} потеряем`}</b>
      <span>вы: {loss(f.own)}</span>
      <span>враг: {loss(f.foe)}</span>
    </span>
  );
}

/** Окно ответа: кто и куда атакует и чем точно кончится бой с каждой картой и без неё. */
export function ReactionDialog({ game, view, onReact }: { game: GameState; view: PlayerView; onReact: (uid: string | null) => void }) {
  const action = game.pending!.action;
  const side = view.viewer;
  const attackers = action.unitIds.map((id) => view.units.find((u) => u.id === id));
  const names = attackers.map((u) => (u?.role ? unitDef(view, { side: u.side, role: u.role }).title : 'скрытая рота'));
  const defenders = view.units.filter((u) => u.at === action.target && u.side === side && u.role);
  // Одинаковые карты — одной строкой: выбор между ними ничего не меняет.
  const options = reactionOptions(game).filter((o, i, all) => all.findIndex((x) => x.card.cardId === o.card.cardId) === i);
  const plain = replyForecast(game, null);

  return (
    <div className="handover handover--react" role="dialog" aria-modal="true" aria-labelledby="react-title">
      <div className="react">
        <h2 id="react-title">Атака на {action.target}</h2>
        <p className="react__who">
          Атакуют: {names.join(', ')}.<br />
          Держат клетку: {defenders.map((u) => unitDef(view, { side, role: u.role! }).title).join(', ')}.
        </p>
        <div className="react__plain">
          <span>Без ответа{plain.numbers && ` · ${plain.numbers}`}</span>
          <Outcome f={plain} target={action.target} />
        </div>
        <ul className="react__cards">
          {options.map(({ card, block }) => {
            const cost = cardCost(game, side, card);
            const f = block ? null : replyForecast(game, card.uid);
            return (
              <li key={card.uid}>
                <button className="rcard" disabled={!!block} onClick={() => onReact(card.uid)}>
                  <PlayCard cardId={card.cardId} cost={cost} />
                  <span className="rcard__text">
                    <span>{CARDS[card.cardId].text}</span>
                    {f && <Outcome f={f} target={action.target} />}
                    {f?.numbers && <small>{f.numbers}</small>}
                    {block && <em>{block}</em>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <button className="btn react__skip" onClick={() => onReact(null)}>
          Не отвечать
        </button>
      </div>
    </div>
  );
}

export function VictoryDialog({
  game,
  onMenu,
  onClose,
  onRestart,
  next = 'Новая партия',
}: {
  game: GameState;
  onMenu: () => void;
  onClose: () => void;
  /** Сыграть этот же бой ещё раз. */
  onRestart?: () => void;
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
          {onRestart && (
            <button className="btn btn--ghost" onClick={onRestart}>
              Переиграть бой
            </button>
          )}
          <button className="btn btn--ghost" onClick={onClose}>
            Посмотреть карту
          </button>
        </div>
      </div>
    </div>
  );
}
