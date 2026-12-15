import type { ReactNode } from 'react';

/* Значки родов войск для жетонов на карте: силуэт читается даже в 12 пикселей. viewBox 24×24. */

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const solid = { fill: 'currentColor' };

const TANK = (
  <>
    <path d="M2 14.5h20l-2 5.5H4z" {...solid} />
    <path d="M7 9h8.5v5.5H7z" {...solid} />
  </>
);
const PLANE = 'M12 2l1.6 6.5 8.4 4v2.2l-8.2-1.6-.6 5 2.8 2V22l-4-1-4 1v-1.9l2.8-2-.6-5L2 14.7v-2.2l8.4-4z';

const GLYPHS: Record<string, ReactNode> = {
  // пехота — каска
  rifle: (
    <>
      <path d="M4.5 15.5a7.5 7.5 0 0 1 15 0z" {...solid} />
      <path d="M2.5 18.5h19" {...line} />
    </>
  ),
  // штурмовые роты — пламя огнемёта
  assault: <path d="M12 2.5c.6 3.4 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2 .9-3.6 2.2-4.8.2 1.7 1 2.6 1.9 2.8-.5-3.2.1-6.2 1.4-9z" {...solid} />,
  // разведка — бинокль
  recon: (
    <>
      <circle cx="7" cy="15.5" r="4.5" {...solid} />
      <circle cx="17" cy="15.5" r="4.5" {...solid} />
      <path d="M5.5 10.5l1.2-5h2.6l.4 5M14.3 10.5l.4-5h2.6l1.2 5M10.5 14h3" {...line} strokeWidth={2} />
    </>
  ),
  // сапёры — лопата
  sapper: (
    <>
      <path d="M12 3v10M9 3h6" {...line} />
      <path d="M7.5 12.5h9V16a4.5 4.5 0 0 1-9 0z" {...solid} />
    </>
  ),
  // противотанковая пушка — щит и длинный ствол
  atgun: (
    <>
      <path d="M9 11.5L22 9" {...line} strokeWidth={2.6} />
      <path d="M6.5 6.5l3 9" {...line} strokeWidth={3.2} />
      <circle cx="8" cy="17.5" r="3.5" {...solid} />
    </>
  ),
  // зенитка — два ствола в небо
  aagun: (
    <>
      <path d="M9 15.5L16 3.5M13 16.5L20 4.5" {...line} />
      <path d="M4 21h15l-3-5.5H7z" {...solid} />
    </>
  ),
  lighttank: (
    <>
      {TANK}
      <path d="M15 11.5h5" {...line} strokeWidth={2} />
    </>
  ),
  mediumtank: (
    <>
      {TANK}
      <path d="M15 11.5h7.5" {...line} />
    </>
  ),
  heavytank: (
    <>
      {TANK}
      <path d="M15 11.5h7.5" {...line} strokeWidth={3.4} />
      <path d="M21.5 9.5v4" {...line} strokeWidth={2} />
    </>
  ),
  // макет — танк пунктиром
  decoy: <path d="M2.5 14.5h19l-2 5h-15zM7 9.5h8.5v5H7zM15.5 11.5H22" {...line} strokeWidth={1.8} strokeDasharray="2.6 2.4" />,
  // миномёт — труба, двунога, плита
  mortar: (
    <>
      <path d="M8 19L15.5 4.5" {...line} strokeWidth={3.6} />
      <path d="M12.5 11l5 8.5M12.5 11l-.5 8.5" {...line} strokeWidth={1.8} />
      <path d="M4 20.5h8" {...line} />
    </>
  ),
  // пушка — ствол, колесо, станина
  divgun: (
    <>
      <path d="M8.5 14L21 6.5" {...line} strokeWidth={2.8} />
      <circle cx="8.5" cy="16.5" r="4" {...solid} />
      <path d="M8.5 16.5l-6 4" {...line} />
    </>
  ),
  // гаубица — короткий толстый ствол круто вверх
  howitzer: (
    <>
      <path d="M9.5 13.5L17 5" {...line} strokeWidth={5} />
      <circle cx="8.5" cy="16.5" r="4" {...solid} />
      <path d="M8.5 16.5l-6 4M13 19.5h8" {...line} />
    </>
  ),
  // реактивные миномёты — залп
  rocket: (
    <>
      <path d="M3.5 17L12 8.5M8 20l8.5-8.5M12.5 22.5L20 15" {...line} strokeWidth={2.6} />
      <path d="M12 8.5l1.2-4.7 3.5 3.5zM16.5 11.5l1.2-4.7 3.5 3.5z" {...solid} />
    </>
  ),
  fighter: <path d={PLANE} {...solid} />,
  // штурмовик — самолёт с бомбами
  attackplane: (
    <>
      <path d={PLANE} {...solid} />
      <circle cx="5" cy="19" r="1.9" {...solid} />
      <circle cx="19" cy="19" r="1.9" {...solid} />
    </>
  ),
  // бомбардировщик — два мотора
  bomber: (
    <>
      <path d="M12 2l1.4 5.5H22v3l-8.4 1.2-.5 6 3 1.8V22l-4.1-1-4.1 1v-2.5l3-1.8-.5-6L2 10.5v-3h8.6z" {...solid} />
      <rect x="4.8" y="4.5" width="2.8" height="6" rx="1.4" {...solid} />
      <rect x="16.4" y="4.5" width="2.8" height="6" rx="1.4" {...solid} />
    </>
  ),
  // разведчик — биплан
  reconplane: (
    <>
      <path d="M2 7.5h20v3H2zM5.5 14h13v2.4h-13z" {...solid} />
      <path d="M12 2.5l1.3 4v12l2.2 1.6V22h-7v-1.9l2.2-1.6v-12z" {...solid} />
    </>
  ),
};

export function UnitGlyph({ role, className }: { role: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {GLYPHS[role] ?? GLYPHS.rifle}
    </svg>
  );
}
