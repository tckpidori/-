import { useState, type ReactNode } from 'react';
import { nationalUnit } from '../../data/nations';
import { CommanderRow } from '../../ui/Commander';
import { UnitGlyph } from '../../ui/UnitGlyph';
import { isVeteran, maxHp, TEMPLATES, type Company, type Division } from '../army';
import {
  chances,
  commanderOf,
  divisionById,
  divisionsAt,
  isScouted,
  NATION_NAME,
  odds,
  other,
  strengthOf,
  strikers,
  strikeTurn,
  suppliedSectors,
  type Odds,
  type Operation,
} from '../operation';
import { dateOf, SCENARIO } from '../scenario';
import { FROM, SECTOR_BY_ID } from '../world';
import { KIND_GLYPH } from './OperationMap';

export function PanelHead({ kicker, title, onClose }: { kicker?: string; title: string; onClose?: () => void }) {
  return (
    <header className="ophead">
      <div>
        {kicker && <p>{kicker}</p>}
        <h2>{title}</h2>
      </div>
      {onClose && (
        <button className="gpanel__close" onClick={onClose} aria-label="Закрыть" title="Закрыть">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </header>
  );
}

function Strength({ value }: { value: number }) {
  return (
    <span className={`opbar${value < 0.5 ? ' is-low' : ''}`} title="Сила: доля прочности от полного штата">
      <i style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  );
}

/** Строка дивизии: значок, имя, сила и что с ней сейчас. */
export function DivisionRow({ d, note, onClick, picked, disabled }: { d: Division; note: string; onClick?: () => void; picked?: boolean; disabled?: boolean }) {
  return (
    <button className={`oprow${picked ? ' is-picked' : ''}`} onClick={onClick} disabled={disabled || !onClick} aria-pressed={picked}>
      <span className={`oprow__icon oprow__icon--${d.nation}`}>
        <UnitGlyph role={KIND_GLYPH[d.kind]} />
      </span>
      <span className="oprow__name">
        {d.name}
        <small>{note}</small>
      </span>
      <Strength value={strengthOf(d)} />
    </button>
  );
}

/** Состав дивизии по родам войск. */
function Companies({ d }: { d: Division }) {
  const roles = Object.keys(TEMPLATES[d.nation][d.kind]);
  return (
    <ul className="opcomps">
      {roles.map((role) => {
        const list: Company[] = d.companies.filter((c) => c.role === role);
        const full = TEMPLATES[d.nation][d.kind][role];
        const u = nationalUnit(d.nation, role);
        return (
          <li key={role} className={list.length === 0 ? 'is-empty' : ''} title={u.text}>
            <UnitGlyph role={role} className="opcomps__glyph" />
            <span className="opcomps__name">
              {u.title}
              {list.some(isVeteran) && <i className="opcomps__star" title="Ветераны: атака +1" />}
            </span>
            <span className="opcomps__hp" aria-hidden="true">
              {list.map((c) => (
                <span key={c.id}>
                  <i style={{ width: `${(c.hp / maxHp(d.nation, role)) * 100}%` }} />
                </span>
              ))}
            </span>
            <b>
              {list.length}/{full}
            </b>
          </li>
        );
      })}
    </ul>
  );
}

export function DivisionPanel({
  op,
  d,
  marches,
  strikes,
  onClose,
}: {
  op: Operation;
  d: Division;
  marches: Set<string>;
  strikes: Set<string>;
  onClose: () => void;
}) {
  const own = d.nation === op.player;
  const supplied = !!d.sector && suppliedSectors(op, d.nation).has(d.sector);
  const names = (ids: Set<string>) => [...ids].map((id) => SECTOR_BY_ID[id].name).join(', ');
  return (
    <>
      <PanelHead kicker={d.sector ? `Участок ${SECTOR_BY_ID[d.sector].name}` : 'Поддерживают каждый бой'} title={d.name} onClose={onClose} />
      {own && (
        <div className="oporders">
          {d.kind === 'army' ? (
            <p>Самолёты, гаубицы и ракетные батареи армии приходят в каждый бой сами. Их потери тоже остаются до пополнения.</p>
          ) : d.acted ? (
            <p>Приказ на эти сутки уже отдан.</p>
          ) : (
            <>
              {marches.size > 0 && (
                <p>
                  <b className="is-march">Переход:</b> {names(marches)}
                </p>
              )}
              {strikes.size > 0 && (
                <p>
                  <b className="is-strike">Удар:</b> {names(strikes)}
                </p>
              )}
              {op.struck[op.player] && strikes.size === 0 && <p>Наступление сегодня уже было: оно одно в сутки.</p>}
              <p className="is-muted">Без приказа дивизия отдыхает: ночью роты восстановят прочность, и придёт до трёх новых.</p>
            </>
          )}
          {!supplied && d.kind !== 'army' && <p className="is-warn">Отрезана от штаба: пополнения нет, в бою вдвое меньше снабжения.</p>}
        </div>
      )}
      <Companies d={d} />
    </>
  );
}

export function SectorPanel({ op, id, onDivision, onClose }: { op: Operation; id: string; onDivision: (id: string) => void; onClose: () => void }) {
  const s = SECTOR_BY_ID[id];
  const st = op.sectors[id];
  const seen = isScouted(op, op.player, id);
  const here = divisionsAt(op, id);
  const supplied = suppliedSectors(op, st.owner).has(id);
  return (
    <>
      <PanelHead kicker={`${NATION_NAME[st.owner]}${s.key ? ' · ключевой город' : s.hq ? ' · штаб армии' : ''}`} title={s.name} onClose={onClose} />
      {s.hq && <p className="optext">{s.hq === op.player ? 'Потеряете этот участок — операция проиграна.' : 'Возьмёте этот участок — операция выиграна.'}</p>}
      {seen ? (
        <>
          <p className="optext">
            {st.dug > 0 && here.length > 0 ? `Окопы: уровень ${st.dug} из 3. ` : ''}
            {supplied ? 'Снабжение есть.' : 'Отрезан от своего штаба.'}
          </p>
          {here.length === 0 ? (
            <p className="optext">
              {st.owner === op.player ? 'Здесь нет дивизий: противник займёт участок без боя.' : 'Дивизий нет: участок можно занять без боя.'}
            </p>
          ) : (
            here.map((d) => <DivisionRow key={d.id} d={d} note={`Рот: ${d.companies.length}`} onClick={() => onDivision(d.id)} />)
          )}
        </>
      ) : (
        <p className="optext">Участок не разведан. Противника видно только рядом со своими участками.</p>
      )}
    </>
  );
}

/** Кто командует у нас и у противника. */
export function Commanders({ op }: { op: Operation }) {
  const own = commanderOf(op, op.player);
  const foe = commanderOf(op, other(op.player));
  if (!own || !foe) return null;
  return (
    <div className="opcmdrs">
      <CommanderRow {...own} note="Наш командующий" />
      <CommanderRow {...foe} note="Командующий противника" />
    </div>
  );
}

function OddsBox({ o, own, dug }: { o: Odds; own: 'attacker' | 'defender'; dug: number }) {
  const c = chances(o.ratio, own);
  const share = o.attack / (o.attack + o.defense);
  return (
    <div className="opodds">
      <p className={`opodds__label opodds__label--${c.tone}`}>
        {c.label}
        <b>{o.ratio.toFixed(1).replace('.', ',')} : 1</b>
      </p>
      <div className="opodds__bar" aria-hidden="true">
        <i style={{ width: `${share * 100}%` }} />
      </div>
      <dl>
        <div>
          <dt>Наступают</dt>
          <dd>рот: {o.companies.attacker}</dd>
        </div>
        <div>
          <dt>Обороняются{dug > 0 ? `, окопы +${dug * 8}%` : ''}</dt>
          <dd>рот: {o.companies.defender}</dd>
        </div>
      </dl>
    </div>
  );
}

const colorsOf = (attacker: 'su' | 'de') =>
  ({ '--att': `var(--${attacker === 'su' ? 'soviet' : 'germany'})`, '--def': `var(--${attacker === 'su' ? 'germany' : 'soviet'})` }) as React.CSSProperties;

/** Перед ударом: кто идёт, каковы шансы. */
export function StrikePanel({
  op,
  target,
  chosen,
  onToggle,
  onClose,
}: {
  op: Operation;
  target: string;
  chosen: string[];
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const o = chosen.length ? odds(op, chosen, target) : null;
  return (
    <div style={colorsOf(op.player)}>
      <PanelHead kicker={`Наступление${chosen.length ? ` ${FROM[strikeTurn(op, chosen, target)]}` : ''}`} title={SECTOR_BY_ID[target].name} onClose={onClose} />
      {o ? <OddsBox o={o} own="attacker" dug={op.sectors[target].dug} /> : <p className="optext">Выберите хотя бы одну дивизию.</p>}
      <h3 className="opsub">Кто наступает — до двух дивизий</h3>
      {strikers(op, op.player, target).map((d) => (
        <DivisionRow
          key={d.id}
          d={d}
          picked={chosen.includes(d.id)}
          note={`${SECTOR_BY_ID[d.sector!].name} · рот: ${d.companies.length}`}
          onClick={() => onToggle(d.id)}
        />
      ))}
      <h3 className="opsub">Кто обороняется</h3>
      {divisionsAt(op, target).map((d) => (
        <DivisionRow key={d.id} d={d} note={`Рот: ${d.companies.length}`} />
      ))}
      <p className="optext">Наступление одно в сутки. Победите — дивизии займут участок, проиграете — останутся на своём.</p>
    </div>
  );
}

/** Бой ждёт игрока: противник наступает или игрок вышел из начатого боя. */
export function BattlePrompt({
  op,
  onFight,
  onAuto,
  onRestart,
  onYield,
}: {
  op: Operation;
  onFight: () => void;
  onAuto: () => void;
  onRestart: () => void;
  onYield: () => void;
}) {
  const [restarting, setRestarting] = useState(false);
  const b = op.battle!;
  const attacking = b.attacker === op.player;
  const started = b.state.phase !== 'setup';
  const names = b.divisions.attacker.map((id) => divisionById(op, id)?.name).join(' и ');
  return (
    <Dialog>
      <div style={colorsOf(b.attacker)}>
        <PanelHead
          kicker={`${attacking ? 'Наше наступление' : `Наступает ${NATION_NAME[other(op.player)]}`}, удар ${FROM[b.turn]}`}
          title={`Бой за участок ${SECTOR_BY_ID[b.target].name}`}
        />
        {started ? (
          <p className="optext">Бой уже идёт и ждёт вас с того же места.</p>
        ) : (
          <>
            {!attacking && <p className="optext">Удар наносят: {names}.</p>}
            <OddsBox o={odds(op, b.divisions.attacker, b.target)} own={attacking ? 'attacker' : 'defender'} dug={op.sectors[b.target].dug} />
            <Commanders op={op} />
          </>
        )}
        <div className="opbuttons">
          <button className="btn btn--primary" onClick={onFight} autoFocus>
            {started ? 'Продолжить бой' : attacking ? 'В бой' : 'Принять бой'}
          </button>
          <button className="btn" onClick={onAuto}>
            {started ? 'Доиграть автобоем' : 'Автобой'}
          </button>
          {started && (
            <button className={`btn${restarting ? ' is-armed' : ''}`} onClick={() => (restarting ? onRestart() : setRestarting(true))}>
              {restarting ? 'Точно? Ходы пропадут' : 'Начать заново'}
            </button>
          )}
          {!attacking && !started && (
            <button className="btn btn--ghost" onClick={onYield}>
              Отойти без боя
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export function ReportDialog({ op, onClose }: { op: Operation; onClose: () => void }) {
  const r = op.report!;
  const won = r.winner === op.player;
  const enemy = other(op.player);
  return (
    <Dialog>
      <PanelHead
        kicker={r.attacker === op.player ? 'Итог нашего наступления' : 'Итог обороны'}
        title={`${SECTOR_BY_ID[r.sector].name}: ${won ? 'победа' : 'поражение'}`}
      />
      <p className="optext">{r.reason}.</p>
      <dl className="opreport">
        <div>
          <dt>Наши потери</dt>
          <dd>
            {r.lost[op.player]} <small>из {r.had[op.player]} рот</small>
          </dd>
        </div>
        <div>
          <dt>Потери противника</dt>
          <dd>
            {r.lost[enemy]} <small>из {r.had[enemy]} рот</small>
          </dd>
        </div>
      </dl>
      {r.notes.length > 0 && (
        <ul className="oplog">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="opbuttons">
        <button className="btn btn--primary" onClick={onClose} autoFocus>
          Дальше
        </button>
      </div>
    </Dialog>
  );
}

export function EndDialog({ op, onNew, onClose }: { op: Operation; onNew: () => void; onClose: () => void }) {
  const w = op.winner!;
  const won = w.nation === op.player;
  return (
    <Dialog>
      <PanelHead kicker={`${SCENARIO.name} окончена, ${dateOf(op.day)}`} title={won ? 'Победа' : 'Поражение'} />
      <p className="optext">
        {NATION_NAME[w.nation]}: {w.reason}.
      </p>
      <p className="optext">На самом деле Киев освободили 6 ноября 1943 года, на четвёртые сутки наступления с Лютежского плацдарма.</p>
      <div className="opbuttons">
        <button className="btn btn--primary" onClick={onNew} autoFocus>
          Новая операция
        </button>
        <button className="btn" onClick={onClose}>
          Посмотреть карту
        </button>
      </div>
    </Dialog>
  );
}

export function Dialog({ children }: { children: ReactNode }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true">
      <div className="sheet__box opdialog">{children}</div>
    </div>
  );
}
