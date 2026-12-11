/* Значки характеристик. Рисуются белым поверх цветного кружка, viewBox 24×24. */

type IconProps = { className?: string };

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

/** Атака: перекрестие прицела. */
export const IconAttack = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="6.5" />
    <path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" />
  </svg>
);

/** Оборона: щит. */
export const IconDefense = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z" fill="currentColor" fillOpacity={0.25} />
  </svg>
);

/** Сила: три полоски, как шкала прочности. */
export const IconHp = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <rect x="4" y="15" width="16" height="4" rx="1" fill="currentColor" />
    <rect x="4" y="9.5" width="16" height="4" rx="1" fill="currentColor" fillOpacity={0.6} />
    <rect x="4" y="4" width="16" height="4" rx="1" />
  </svg>
);

/** Движение: двойной шеврон. */
export const IconMove = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M5 6l6 6-6 6M12 6l6 6-6 6" />
  </svg>
);

/** Огонь артиллерии: снаряд. */
export const IconFire = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M12 2.5c2.5 2.2 3.5 5 3.5 8V19h-7v-8.5c0-3 1-5.8 3.5-8z" fill="currentColor" fillOpacity={0.25} />
    <path d="M8 21.5h8" />
  </svg>
);

/** Дальность / радиус: мишень. */
export const IconRange = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
  </svg>
);

/** Поддержка: плюс. */
export const IconSupport = ({ className }: IconProps) => (
  <svg {...base} className={className} strokeWidth={3}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** Удар авиации: бомба. */
export const IconStrike = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <ellipse cx="12" cy="13.5" rx="4" ry="6.5" fill="currentColor" fillOpacity={0.25} />
    <path d="M9 5.5L7.5 2.5h9L15 5.5" />
  </svg>
);

/** Снабжение: канистра. */
export const IconSupply = ({ className }: IconProps) => (
  <svg {...base} className={className}>
    <path d="M6 6h9l3 3v11H6z" fill="currentColor" fillOpacity={0.25} />
    <path d="M9 3h4v3M9 11l6 6M15 11l-6 6" />
  </svg>
);
