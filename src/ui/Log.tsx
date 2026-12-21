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

/** Последнее событие одной строкой поверх карты; нажатие открывает весь журнал. */
export function Ticker({ log, hint, onOpen }: { log: LogEntry[]; hint: string | null; onOpen: () => void }) {
  return (
    <div className="ticker">
      <button type="button" className="ticker__last" onClick={onOpen} title={`Весь журнал: ${entries(log.length)}`}>
        <span>{log[log.length - 1]?.text ?? 'Журнал пуст'}</span>
      </button>
      {hint && <p className="ticker__hint">{hint}</p>}
    </div>
  );
}
