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
export function LogBlock({ log, brief }: { log: LogEntry[]; /** Последние записи уже показаны в панели — в строке только счётчик. */ brief?: boolean }) {
  const [open, setOpen] = useState(false);
  const last = log[log.length - 1];

  const groups: { round: number | undefined; entries: { e: LogEntry; i: number }[] }[] = [];
  log.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last && last.round === e.round) last.entries.push({ e, i });
    else groups.push({ round: e.round, entries: [{ e, i }] });
  });

  return (
    <section className={`log${open ? ' is-open' : ''}`}>
      <button
        className="log__head"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={open ? 'Свернуть журнал' : `Весь журнал: ${entries(log.length)}`}
      >
        <span className="log__label">Журнал</span>
        <span className="log__last">{open || brief ? `Весь журнал: ${entries(log.length)}` : (last?.text ?? 'Пока пусто')}</span>
        <svg className="log__chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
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
      )}
    </section>
  );
}
