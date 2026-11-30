import { useId } from 'react';

/** Neon Future chart primitives (SVG, no dependencies): area/line, sparkline, ring gauge, donut, horizontal bars. */
const C = { cyan: '#00d9ff', violet: '#b34eff', purple: '#762bff', good: '#2ee6a6', warn: '#ffb84d', bad: '#ff5c7a' };
export const PALETTE = [C.cyan, C.violet, '#762bff', C.good, C.warn, '#5b8cff', '#ff7ad9', '#7be0ff'];

export function AreaChart({ points, height = 150, color = C.cyan, fmt = (n: number) => String(n), labels }: { points: number[]; height?: number; color?: string; fmt?: (n: number) => string; labels?: string[] }) {
  const id = useId().replace(/:/g, ''); const W = 600; const H = height; const pad = { l: 8, r: 8, t: 10, b: 22 };
  if (points.length < 2) return <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Not enough data" />;
  const max = Math.max(...points, 1e-9); const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r); const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Trend, latest ${fmt(points[points.length - 1])}`} preserveAspectRatio="none">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".4" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <g className="gridl">{[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + f * (H - pad.t - pad.b)} y2={pad.t + f * (H - pad.t - pad.b)} />)}</g>
      <path d={`${line} L${x(points.length - 1)} ${H - pad.b} L${x(0)} ${H - pad.b}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      <circle cx={x(points.length - 1)} cy={y(points[points.length - 1])} r="4" fill={color} />
      {labels && [0, labels.length - 1].map((i) => <text key={i} x={i ? W - pad.r : pad.l} y={H - 4} textAnchor={i ? 'end' : 'start'}>{labels[i]}</text>)}
    </svg>
  );
}

export function Sparkline({ points, color = C.cyan, w = 90, h = 28 }: { points: number[]; color?: string; w?: number; h?: number }) {
  if (points.length < 2) return <svg width={w} height={h} aria-hidden />;
  const max = Math.max(...points, 1e-9); const min = Math.min(...points); const rng = max - min || 1;
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1)) * w} ${h - 2 - ((v - min) / rng) * (h - 4)}`).join(' ');
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden><path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** Circular gauge (0..1) with the value in the centre. `children` replaces the centre (e.g. a Portrait). */
export function Ring({ value, size = 64, color = C.cyan, stroke = 5, children, label }: { value: number; size?: number; color?: string; stroke?: number; children?: React.ReactNode; label?: string }) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(1, value));
  return (
    <div style={{ position: 'relative', width: size, height: size }} role="img" aria-label={label ?? `${Math.round(v * 100)}%`}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(160,150,255,.14)" strokeWidth={stroke} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} style={{ filter: `drop-shadow(0 0 5px ${color})`, transition: 'stroke-dasharray .6s' }} /></svg>
      <div style={{ position: 'absolute', inset: stroke + 3, display: 'grid', placeItems: 'center' }}>{children}</div>
    </div>
  );
}

export function Donut({ parts, size = 150, center }: { parts: { label: string; value: number; color?: string }[]; size?: number; center?: React.ReactNode }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1; const r = size / 2 - 12; const c = 2 * Math.PI * r; let off = 0;
  return (
    <div className="hstack" style={{ gap: 18, flexWrap: 'nowrap' }}>
      <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }} role="img" aria-label="Distribution">{parts.map((p, i) => { const len = (p.value / total) * c; const el = <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color ?? PALETTE[i % PALETTE.length]} strokeWidth="13" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-off} />; off += len; return el; })}</svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{center}</div>
      </div>
      <div className="legend" style={{ flexDirection: 'column', gap: 6 }}>{parts.map((p, i) => <span key={p.label}><i style={{ ['--c' as string]: p.color ?? PALETTE[i % PALETTE.length] }} />{p.label} <b style={{ color: '#fff', marginLeft: 4 }}>{p.value.toLocaleString()}</b></span>)}</div>
    </div>
  );
}

export function BarList({ rows, fmt = (n: number) => String(n), color }: { rows: { label: string; value: number; sub?: string; color?: string }[]; fmt?: (n: number) => string; color?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1e-9);
  return <div>{rows.map((r, i) => { const c = r.color ?? color ?? PALETTE[i % PALETTE.length]; return <div key={r.label} className="barrow"><span title={r.label} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span><div className="bar"><i style={{ width: `${(r.value / max) * 100}%`, background: `linear-gradient(90deg, ${c}, color-mix(in srgb, ${c} 55%, #fff))`, color: c, boxShadow: `0 0 10px ${c}66` }} /></div><span className="mono" style={{ textAlign: 'right' }}>{fmt(r.value)}{r.sub ? <small style={{ display: 'block' }}>{r.sub}</small> : null}</span></div>; })}</div>;
}
