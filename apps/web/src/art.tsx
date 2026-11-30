import type { AgentDto } from '@foundry/shared';

/** Custom vector assets for the Neon Future system: agent portraits and state illustrations. */
type Look = AgentDto['appearance'];
const shade = (hex: string, f: number) => { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; const m = (v: number) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)); return `rgb(${m(r)},${m(g)},${m(b)})`; };

/** Smooth vector portrait generated from the agent's real appearance settings (used in labels, lists, profiles, charts). */
export function Portrait({ look, size = 40, square = false, ring = true }: { look: Look; size?: number; square?: boolean; ring?: boolean }) {
  const { skin, hair, outfit, accent, hairStyle, glasses, headphones } = look; const id = `pg${look.hair.slice(1)}${look.outfit.slice(1)}${size}`;
  const hairD = shade(hair, -0.3); const skinD = shade(skin, -0.12); const cap = hairStyle === 'cap';
  return (
    <svg className={`portrait${square ? ' square' : ''}`} style={{ ['--accent' as string]: accent, width: size, height: size, boxShadow: ring ? undefined : 'none' }} viewBox="0 0 64 64" role="img" aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={shade(outfit, 0.18)} /><stop offset="1" stopColor={shade(outfit, -0.25)} /></linearGradient></defs>
      {/* back hair */}
      {hairStyle === 'long' && <path d="M14 30c0-14 8-20 18-20s18 6 18 20v22H14z" fill={hair} />}
      {hairStyle === 'bun' && <circle cx="32" cy="9.5" r="7" fill={hair} />}
      {hairStyle === 'ponytail' && <path d="M46 22c10 2 12 18 4 28-2-8-6-12-8-14z" fill={hair} />}
      {/* body */}
      <path d="M6 66c0-14 10-19 26-19s26 5 26 19z" fill={`url(#${id})`} />
      <path d="M26 47l6 7 6-7" fill="none" stroke={shade(outfit, -0.4)} strokeWidth="1.6" strokeLinecap="round" />
      <rect x="27.5" y="40" width="9" height="9" rx="3" fill={skinD} />
      {/* head */}
      <ellipse cx="32" cy="29" rx="15" ry="16.5" fill={skin} />
      <ellipse cx="17.2" cy="30" rx="2.6" ry="3.6" fill={skinD} /><ellipse cx="46.8" cy="30" rx="2.6" ry="3.6" fill={skinD} />
      {/* hair front */}
      {!cap && <path d="M16 27c-1-12 7-18 16-18s17 6 16 18c-3-6-6-9-9-9-3 4-13 6-23 9z" fill={hair} />}
      {!cap && <path d="M16 27c1-3 2-4 3-5-1 4 0 7 0 9z" fill={hairD} />}
      {hairStyle === 'spiky' && <path d="M18 14l4 5 3-9 4 8 3-10 3 9 4-7 2 8 4-3-5 11H20z" fill={hair} />}
      {cap && <><path d="M15 25c0-12 8-17 17-17s17 5 17 17z" fill={shade(accent, -0.55)} /><path d="M14 25c8-2 22-2 36 0 3 .4 4 2 2 3-10-1-28-1-38-1z" fill={shade(accent, -0.7)} /><rect x="28" y="14" width="8" height="6" rx="2" fill={accent} /></>}
      {/* face */}
      <ellipse cx="25" cy="31" rx="2.6" ry="3.4" fill="#1a1230" /><ellipse cx="39" cy="31" rx="2.6" ry="3.4" fill="#1a1230" />
      <circle cx="24.2" cy="29.6" r="1" fill="#fff" /><circle cx="38.2" cy="29.6" r="1" fill="#fff" /><circle cx="26" cy="32.4" r=".6" fill={accent} opacity=".8" /><circle cx="40" cy="32.4" r=".6" fill={accent} opacity=".8" />
      <path d="M21.5 25.5c2-1.4 5-1.4 7 0M35.5 25.5c2-1.4 5-1.4 7 0" stroke={hairD} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <ellipse cx="21" cy="36.5" rx="2.6" ry="1.6" fill="#ff8aa0" opacity=".38" /><ellipse cx="43" cy="36.5" rx="2.6" ry="1.6" fill="#ff8aa0" opacity=".38" />
      <path d="M28.5 38.5c2 2 5 2 7 0" stroke="#7a2e3a" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      {glasses && <g stroke={accent} strokeWidth="1.6" fill="rgba(255,255,255,.08)"><circle cx="25" cy="31" r="5.6" /><circle cx="39" cy="31" r="5.6" /><path d="M30.6 30.4c.9-.7 1.9-.7 2.8 0" fill="none" /></g>}
      {headphones && <g><path d="M15.5 29c-1-14 7-21 16.5-21s17.5 7 16.5 21" fill="none" stroke={shade(accent, -0.35)} strokeWidth="3" strokeLinecap="round" /><rect x="10.5" y="26" width="6" height="12" rx="3" fill={accent} /><rect x="47.5" y="26" width="6" height="12" rx="3" fill={accent} /></g>}
    </svg>
  );
}

const Defs = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4fd8e8" /><stop offset="1" stopColor="#ffb36b" /></linearGradient>
    <radialGradient id={`${id}r`} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#5aa8ff" stopOpacity=".55" /><stop offset="1" stopColor="#5aa8ff" stopOpacity="0" /></radialGradient>
  </defs>
);
const Base = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <svg className="art" viewBox="0 0 124 100" role="img" aria-hidden><Defs id={id} /><ellipse className="glow" cx="62" cy="52" rx="52" ry="40" fill={`url(#${id}r)`} /><g className="float">{children}</g></svg>
);
const stroke = (id: string) => ({ stroke: `url(#${id}g)`, strokeWidth: 2.5, fill: 'rgba(23,21,45,.9)', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const });
export const ART: Record<string, () => JSX.Element> = {
  workflow: () => <Base id="aw"><rect x="46" y="14" width="32" height="16" rx="5" {...stroke('aw')} /><rect x="16" y="64" width="32" height="16" rx="5" {...stroke('aw')} /><rect x="76" y="64" width="32" height="16" rx="5" {...stroke('aw')} /><path d="M62 30v14M62 44H32v20M62 44h30v20" fill="none" stroke="url(#awg)" strokeWidth="2.5" strokeLinecap="round" /><circle cx="62" cy="44" r="3.5" fill="#4fd8e8" /></Base>,
  approval: () => <Base id="ap"><path d="M62 12l30 10v22c0 20-12 34-30 42-18-8-30-22-30-42V22z" {...stroke('ap')} /><path d="M48 50l10 10 18-22" fill="none" stroke="#2ee6a6" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></Base>,
  chart: () => <Base id="ac"><rect x="20" y="20" width="84" height="60" rx="8" {...stroke('ac')} /><path d="M30 68l16-18 14 10 18-26 16 12" fill="none" stroke="url(#acg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="94" cy="46" r="3.5" fill="#4fd8e8" /></Base>,
  memory: () => <Base id="am"><ellipse cx="62" cy="28" rx="30" ry="10" {...stroke('am')} /><path d="M32 28v22c0 5.5 13.4 10 30 10s30-4.5 30-10V28" {...stroke('am')} fill="rgba(23,21,45,.9)" /><path d="M32 50v22c0 5.5 13.4 10 30 10s30-4.5 30-10V50" {...stroke('am')} /><circle cx="84" cy="52" r="2.5" fill="#4fd8e8" /><circle cx="84" cy="74" r="2.5" fill="#ffb36b" /></Base>,
  activity: () => <Base id="aa"><path d="M16 54h22l10-26 16 50 12-34 8 10h24" fill="none" stroke="url(#aag)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="48" cy="28" r="4" fill="#4fd8e8" /></Base>,
  trace: () => <Base id="at"><rect x="18" y="22" width="60" height="12" rx="4" {...stroke('at')} /><rect x="34" y="44" width="50" height="12" rx="4" {...stroke('at')} /><rect x="50" y="66" width="56" height="12" rx="4" {...stroke('at')} /><circle cx="26" cy="28" r="2.5" fill="#4fd8e8" /><circle cx="42" cy="50" r="2.5" fill="#ffb36b" /><circle cx="58" cy="72" r="2.5" fill="#2ee6a6" /></Base>,
  skill: () => <Base id="as"><path d="M62 14l8 18 20 2-15 14 5 20-18-10-18 10 5-20-15-14 20-2z" {...stroke('as')} /></Base>,
  lab: () => <Base id="al"><path d="M50 14h24M54 14v26L34 78c-2 5 1 8 6 8h44c5 0 8-3 6-8L70 40V14" {...stroke('al')} /><circle cx="58" cy="66" r="3" fill="#4fd8e8" /><circle cx="70" cy="72" r="2.2" fill="#ffb36b" /></Base>,
  success: () => <Base id="ok"><circle cx="62" cy="50" r="30" {...stroke('ok')} /><path d="M48 51l10 10 19-22" fill="none" stroke="#2ee6a6" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />{[[18, 24], [104, 30], [100, 78], [22, 74]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.5" fill={i % 2 ? '#ffb36b' : '#4fd8e8'} />)}</Base>,
  failure: () => <Base id="fl"><path d="M62 18l32 58H30z" {...stroke('fl')} stroke="#ff5c7a" /><path d="M62 40v18M62 66v1" stroke="#ff5c7a" strokeWidth="5" strokeLinecap="round" /></Base>,
  search: () => <Base id="se"><circle cx="56" cy="46" r="24" {...stroke('se')} /><path d="M74 64l22 20" stroke="url(#seg)" strokeWidth="6" strokeLinecap="round" /></Base>,
};
