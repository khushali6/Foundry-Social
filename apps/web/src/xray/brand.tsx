import type { CSSProperties } from 'react';

/** Order of faces in /site/assets/avatars.webp (cropped from the team video). */
const FACE: Record<string, number> = { mira: 0, noah: 1, nia: 2, bobo: 3, ava: 4, leo: 5, pip: 6 };
/** One colour per teammate, used for small accents only. */
export const TEAM_COLOR: Record<string, string> = { mira: '#b9a6f2', noah: '#74c7e6', nia: '#e88fb4', bobo: '#e3b45f', ava: '#5fc9b8', leo: '#7fa6ee', pip: '#f2a76a' };

/** True for the seven built-in teammates whose faces are in avatars.webp. */
export const hasFace = (id: string) => id in FACE;

export function Avatar({ id, name, size = 32, ring }: { id: string; name?: string; size?: number; ring?: string }) {
  const i = FACE[id];
  const st: CSSProperties = { width: size, height: size, boxShadow: ring ? `0 0 0 2px var(--bg), 0 0 0 4px ${ring}` : undefined };
  if (i === undefined) return <span className="av-face av-letter" style={st} aria-hidden>{(name ?? id)[0]?.toUpperCase()}</span>;
  return <span className="av-face" style={{ ...st, backgroundPositionX: `${(i * 100) / 6}%` }} role="img" aria-label={name ?? id} />;
}

/** A score ring. Shows only real counts — never a made-up percentage. */
export function Ring({ value, total, size = 132, label }: { value: number; total: number; size?: number; label?: string }) {
  const r = 52, c = 2 * Math.PI * r, f = total ? value / total : 0;
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${value} of ${total}${label ? ` ${label}` : ''}`}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle cx="60" cy="60" r={r} className="ring-bg" />
        <circle cx="60" cy="60" r={r} className="ring-fg" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 60 60)" />
      </svg>
      <div className="ring-in"><b>{value}<span>/{total}</span></b>{label && <small>{label}</small>}</div>
    </div>
  );
}

export function greeting(d = new Date()) { const h = d.getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
