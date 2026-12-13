/**
 * Original flat, editorial, geometric illustrations drawn in code from the design-system palette.
 * They stand in for raster art: crisp at any size, no external hosting, and they follow the tokens.
 * Each variant is a small still composition (no motion), decorative only (aria-hidden).
 */
type Variant = 'next' | 'xray' | 'ideas' | 'create' | 'team' | 'growth' | 'empty' | 'settings';

const C = { sky: '#add3e5', thistle: '#e3c7de', mint: '#00e9a7', mintT: '#c9f5e6', gold: '#ffba09', cream: '#f0f0ec', pearl: '#f7f7f3', ink: '#1a1a1a', royal: '#505cf9', forest: '#304801', tangerine: '#ff3b09' };

export function Illo({ v = 'next', className }: { v?: Variant; className?: string }) {
  return (
    <svg className={['illo', className].filter(Boolean).join(' ')} viewBox="0 0 320 240" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">
      {SHAPES[v]}
    </svg>
  );
}

const SHAPES: Record<Variant, JSX.Element> = {
  // A desk seen from above: a document, a magnifier and a sun — "your next step".
  next: (<g>
    <circle cx="236" cy="70" r="46" fill={C.gold} />
    <rect x="56" y="58" width="132" height="160" rx="18" fill={C.sky} />
    <rect x="76" y="84" width="92" height="10" rx="5" fill={C.ink} />
    <rect x="76" y="106" width="70" height="8" rx="4" fill={C.pearl} />
    <rect x="76" y="124" width="82" height="8" rx="4" fill={C.pearl} />
    <rect x="76" y="142" width="58" height="8" rx="4" fill={C.pearl} />
    <circle cx="214" cy="164" r="34" fill="none" stroke={C.ink} strokeWidth="10" />
    <rect x="238" y="186" width="44" height="14" rx="7" transform="rotate(42 238 186)" fill={C.ink} />
    <path d="M196 164a18 18 0 0 1 18-18" fill="none" stroke={C.pearl} strokeWidth="6" strokeLinecap="round" />
  </g>),
  // Layers of a website being read: stacked pages with highlighted lines.
  xray: (<g>
    <rect x="104" y="36" width="160" height="120" rx="18" fill={C.thistle} />
    <rect x="80" y="62" width="160" height="120" rx="18" fill={C.sky} />
    <rect x="56" y="88" width="160" height="120" rx="18" fill="#ffffff" stroke={C.ink} strokeWidth="3" />
    <rect x="76" y="112" width="98" height="10" rx="5" fill={C.ink} />
    <rect x="76" y="134" width="120" height="12" rx="3" fill={C.gold} />
    <rect x="76" y="156" width="84" height="8" rx="4" fill="#d4d4d0" />
    <rect x="76" y="174" width="104" height="8" rx="4" fill="#d4d4d0" />
    <circle cx="258" cy="186" r="22" fill={C.mint} />
  </g>),
  // Three idea cards fanned out, one lifted.
  ideas: (<g>
    <rect x="52" y="78" width="96" height="128" rx="18" fill={C.thistle} transform="rotate(-10 100 142)" />
    <rect x="172" y="78" width="96" height="128" rx="18" fill={C.mintT} transform="rotate(10 220 142)" />
    <rect x="112" y="46" width="96" height="140" rx="18" fill={C.sky} />
    <circle cx="160" cy="100" r="20" fill={C.gold} />
    <rect x="132" y="136" width="56" height="8" rx="4" fill={C.ink} />
    <rect x="140" y="154" width="40" height="8" rx="4" fill={C.pearl} />
  </g>),
  // A frame being composed: crop marks, a pencil stroke and a play button.
  create: (<g>
    <rect x="60" y="48" width="200" height="144" rx="24" fill={C.sky} />
    <circle cx="160" cy="120" r="34" fill={C.pearl} />
    <path d="M150 104l28 16-28 16z" fill={C.ink} />
    <path d="M44 72V44h28M276 72V44h-28M44 168v28h28M276 168v28h-28" fill="none" stroke={C.ink} strokeWidth="5" strokeLinecap="round" />
    <circle cx="246" cy="196" r="18" fill={C.gold} />
  </g>),
  // Seven circles around a table — the team.
  team: (<g>
    <ellipse cx="160" cy="150" rx="104" ry="42" fill={C.pearl} stroke={C.ink} strokeWidth="3" />
    {[C.sky, C.thistle, C.gold, C.mint, C.royal, C.tangerine, C.forest].map((f, i) => {
      const a = Math.PI + (i / 6) * Math.PI; const x = 160 + Math.cos(a) * 120; const y = 128 + Math.sin(a) * 70;
      return <circle key={i} cx={x} cy={y} r="20" fill={f} />;
    })}
  </g>),
  // Rising steps with a flag.
  growth: (<g>
    <rect x="56" y="160" width="56" height="48" rx="10" fill={C.sky} />
    <rect x="124" y="124" width="56" height="84" rx="10" fill={C.thistle} />
    <rect x="192" y="84" width="56" height="124" rx="10" fill={C.mintT} />
    <path d="M220 84V36" stroke={C.ink} strokeWidth="4" strokeLinecap="round" />
    <path d="M222 38h36l-10 12 10 12h-36z" fill={C.gold} />
  </g>),
  // An open tray — nothing here yet.
  empty: (<g>
    <rect x="70" y="112" width="180" height="88" rx="20" fill={C.pearl} stroke={C.ink} strokeWidth="3" />
    <path d="M70 140h56l12 18h44l12-18h56" fill="none" stroke={C.ink} strokeWidth="3" />
    <circle cx="160" cy="70" r="26" fill={C.thistle} />
    <circle cx="206" cy="58" r="12" fill={C.gold} />
  </g>),
  // Sliders.
  settings: (<g>
    {[0, 1, 2].map((i) => <g key={i}><rect x="60" y={64 + i * 50} width="200" height="10" rx="5" fill="#d4d4d0" /><circle cx={[120, 210, 160][i]} cy={69 + i * 50} r="18" fill={[C.gold, C.sky, C.thistle][i]} stroke={C.ink} strokeWidth="3" /></g>)}
  </g>),
};
