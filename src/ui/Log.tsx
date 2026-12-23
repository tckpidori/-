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

/** Весь журнал партии по раундам, новое сверху. */
export function LogList({ log }: { log: LogEntry[] }) {
  const groups: { round: number | undefined; entries: { e: LogEntry; i: number }[] }[] = [];
  log.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last && last.round === e.round) last.entries.push({ e, i });
    else groups.push({ round: e.round, entries: [{ e, i }] });
  });
  return (
    <div className="log">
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
  );
}

/** Последнее событие и подсказка над рукой; нажатие открывает весь журнал. */
export function Ticker({ log, hint, onOpen }: { log: LogEntry[]; hint: string | null; onOpen: () => void }) {
  return (
    <button type="button" className="ticker" onClick={onOpen} title={`Весь журнал: ${entries(log.length)}`}>
      <span className="ticker__last">{log[log.length - 1]?.text ?? 'Журнал пуст'}</span>
      {hint && <span className="ticker__hint">{hint}</span>}
    </button>
  );
}

/** Сводка в свободном месте блока приказов: что делать сейчас и что было. */
export function Brief({ log, hint, tips, onOpen }: { log: LogEntry[]; hint: string | null; tips: string[]; onOpen: () => void }) {
  const last = log.slice(-12).reverse();
  return (
    <section className="brief" aria-label="Сводка">
      {hint && <p className="brief__main">{hint}</p>}
      {tips.map((t) => (
        <p key={t} className="advice__tip">
          {t}
        </p>
      ))}
      {last.length > 0 && (
        <>
          <button type="button" className="brief__log" onClick={onOpen} title={`Весь журнал: ${entries(log.length)}`}>
            Журнал
          </button>
          <ol>
            {last.map((e, i) => (
              <li key={log.length - i}>{e.text}</li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
