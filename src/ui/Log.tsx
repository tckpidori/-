import { useState } from 'react';
import { PHASE_NAMES } from '../data/rules';
import { timeOf } from '../engine/game';
import type { LogEntry } from '../engine/core';

function entries(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return `${n} запись`;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return `${n} записи`;
  return `${n} записей`;
}

function roundTitle(round: number | undefined): string {
  if (!round) return 'Подготовка к бою';
  const { day, part } = timeOf({ round });
  return `Сутки ${day} · ${PHASE_NAMES[part].toLowerCase()}`;
}

/** Журнал: свёрнутый — последние записи, развёрнутый — вся партия по раундам, новое сверху. */
export function LogBlock({ log }: { log: LogEntry[] }) {
  const [open, setOpen] = useState(false);
  const recent = log.slice(-6).reverse();

  const groups: { round: number | undefined; entries: { e: LogEntry; i: number }[] }[] = [];
  log.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last && last.round === e.round) last.entries.push({ e, i });
    else groups.push({ round: e.round, entries: [{ e, i }] });
  });

  return (
    <section className={`log${open ? ' is-open' : ''}`}>
      <button className="log__head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>Журнал</span>
        <small>{entries(log.length)}</small>
        <span className="log__chevron" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <div className="log__all">
          {[...groups].reverse().map((g) => (
            <div key={g.entries[0].i} className="log__group">
              <p className="log__round">{roundTitle(g.round)}</p>
              <ol>
                {[...g.entries].reverse().map(({ e, i }) => (
                  <li key={i}>{e.text}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      ) : (
        <ol className="log__recent">
          {recent.map((e, i) => (
            <li key={log.length - i}>{e.text}</li>
          ))}
        </ol>
      )}
    </section>
  );
}
