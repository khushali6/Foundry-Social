import { useId, useRef, useState, type ReactNode } from 'react';

/** Chart primitives (SVG, no dependencies). Restrained palette; axes, units and tooltips are explicit; no glow. */
export const C = { cyan: '#74c7e6', teal: '#5fc9b8', amber: '#e3b45f', red: '#e57f78', steel: '#8fb4d6', sky: '#3d9fc9', sand: '#d9c7a0', slate: '#6f8aa6' };
export const PALETTE = [C.cyan, C.amber, C.teal, C.steel, C.red, C.sand, C.sky, C.slate];
const nice = (max: number) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const compact = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : Number.isInteger(n) ? String(n) : n.toFixed(2));
export { compact };

export interface Series { name: string; color?: string; points: { x: string | number; y: number | null }[]; dashed?: boolean }
/** Multi-series line chart with y axis, x labels, gridlines, hover tooltip and keyboard-readable summary. Shows an empty message instead of fake data. */
export function LineChart({ series, height = 240, unit = '', xLabels, empty = 'No data in this period.', fmt = compact }: { series: Series[]; height?: number; unit?: string; xLabels?: (x: string | number) => string; empty?: ReactNode; fmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null); const ref = useRef<SVGSVGElement>(null);
  const xs = series[0]?.points.map((p) => p.x) ?? []; const all = series.flatMap((s) => s.points.map((p) => p.y).filter((v): v is number => v !== null));
  if (xs.length < 2 || !all.length) return <p className="muted" style={{ padding: '24px 0' }}>{empty}</p>;
  const W = 720; const H = height; const pad = { l: 46, r: 12, t: 12, b: 26 }; const max = nice(Math.max(...all) * 1.05); const x = (i: number) => pad.l + (i / (xs.length - 1)) * (W - pad.l - pad.r); const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max); const step = Math.max(1, Math.ceil(xs.length / 6));
  const move = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(xs.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (xs.length - 1))))); };
  return (
    <div className="chart-wrap">
      <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Line chart of ${series.map((s) => s.name).join(', ')}`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <g className="gridl">{ticks.map((t) => <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} /><text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}{unit}</text></g>)}</g>
        {xs.map((v, i) => i % step === 0 && <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{xLabels ? xLabels(v) : String(v)}</text>)}
        {series.map((s, si) => { const col = s.color ?? PALETTE[si % PALETTE.length]; const segs: string[] = []; let cur = ''; s.points.forEach((p, i) => { if (p.y === null) { if (cur) segs.push(cur); cur = ''; } else cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)} `; }); if (cur) segs.push(cur);
          return <g key={s.name}>{segs.map((d, i) => <path key={i} d={d} fill="none" stroke={col} strokeWidth="2" strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />)}{s.points.length <= 40 && s.points.map((p, i) => p.y !== null && <circle key={i} cx={x(i)} cy={y(p.y)} r={hover === i ? 4 : 2.5} fill={col} />)}</g>; })}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="rgba(190,215,240,.35)" />}
      </svg>
      {hover !== null && <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: 8 }}><b style={{ display: 'block', fontWeight: 600 }}>{xLabels ? xLabels(xs[hover]) : String(xs[hover])}</b>{series.map((s, si) => <div key={s.name}><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: s.color ?? PALETTE[si % PALETTE.length], marginRight: 6 }} />{s.name}: {s.points[hover]?.y === null ? '—' : `${fmt(s.points[hover].y as number)}${unit}`}</div>)}</div>}
      {series.length > 1 && <div className="legend" style={{ marginTop: 8 }}>{series.map((s, si) => <span key={s.name}><i style={{ ['--c' as string]: s.color ?? PALETTE[si % PALETTE.length] }} />{s.name}</span>)}</div>}
    </div>
  );
}

/** Grouped vertical bars (categories × series) with axis. */
export function GroupedBars({ categories, series, height = 240, fmt = compact, unit = '', empty = 'No data.' }: { categories: string[]; series: { name: string; color?: string; values: number[] }[]; height?: number; fmt?: (n: number) => string; unit?: string; empty?: ReactNode }) {
  const all = series.flatMap((s) => s.values); if (!categories.length || !all.some((v) => v > 0)) return <p className="muted" style={{ padding: '24px 0' }}>{empty}</p>;
  const W = 720; const H = height; const pad = { l: 46, r: 12, t: 12, b: 34 }; const max = nice(Math.max(...all) * 1.05); const gw = (W - pad.l - pad.r) / categories.length; const bw = Math.min(34, (gw * 0.7) / series.length);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  return (<div className="chart-wrap"><svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Bar chart by ${categories.join(', ')}`}>
    <g className="gridl">{[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={pad.l} x2={W - pad.r} y1={y(f * max)} y2={y(f * max)} /><text x={pad.l - 8} y={y(f * max) + 4} textAnchor="end">{fmt(f * max)}{unit}</text></g>)}</g>
    {categories.map((c, i) => <g key={c}>{series.map((s, si) => { const v = s.values[i] ?? 0; const bx = pad.l + i * gw + (gw - bw * series.length) / 2 + si * bw; return <rect key={s.name} x={bx} y={y(v)} width={bw - 2} height={Math.max(0, H - pad.b - y(v))} rx="2" fill={s.color ?? PALETTE[si % PALETTE.length]}><title>{`${c} · ${s.name}: ${fmt(v)}${unit}`}</title></rect>; })}<text x={pad.l + i * gw + gw / 2} y={H - 12} textAnchor="middle">{c.length > 12 ? `${c.slice(0, 11)}…` : c}</text></g>)}
  </svg>{series.length > 1 && <div className="legend" style={{ marginTop: 8 }}>{series.map((s, si) => <span key={s.name}><i style={{ ['--c' as string]: s.color ?? PALETTE[si % PALETTE.length] }} />{s.name}</span>)}</div>}</div>);
}

/** Ranked horizontal bars with labels and values. */
export function BarList({ rows, fmt = compact, color }: { rows: { label: string; value: number; sub?: string; color?: string }[]; fmt?: (n: number) => string; color?: string }) {
  const m = Math.max(1e-9, ...rows.map((r) => r.value));
  return <div className="stack" style={{ gap: 10 }}>{rows.map((r) => <div key={r.label} className="hbar"><div className="hbar-l"><span title={r.label}>{r.label}</span>{r.sub && <small>{r.sub}</small>}</div><div className="bar"><i style={{ width: `${Math.max(2, (r.value / m) * 100)}%`, background: r.color ?? color ?? C.cyan }} /></div><b>{fmt(r.value)}</b></div>)}</div>;
}

export function AreaChart({ points, height = 150, color = C.cyan, fmt = (n: number) => String(n), labels }: { points: number[]; height?: number; color?: string; fmt?: (n: number) => string; labels?: string[] }) {
  const id = useId().replace(/:/g, ''); const W = 600; const H = height; const pad = { l: 8, r: 8, t: 10, b: 22 };
  if (points.length < 2) return <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Not enough data" />;
  const max = Math.max(...points, 1e-9); const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r); const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (<svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Trend, latest ${fmt(points[points.length - 1])}`} preserveAspectRatio="none">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".22" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
    <g className="gridl">{[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + f * (H - pad.t - pad.b)} y2={pad.t + f * (H - pad.t - pad.b)} />)}</g>
    <path d={`${line} L${x(points.length - 1)} ${H - pad.b} L${x(0)} ${H - pad.b}Z`} fill={`url(#${id})`} /><path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    {labels && [0, labels.length - 1].map((i) => <text key={i} x={i ? W - pad.r : pad.l} y={H - 4} textAnchor={i ? 'end' : 'start'}>{labels[i]}</text>)}</svg>);
}
export function Sparkline({ points, color = C.cyan, w = 90, h = 28 }: { points: number[]; color?: string; w?: number; h?: number }) {
  if (points.length < 2) return <svg width={w} height={h} aria-hidden />;
  const max = Math.max(...points, 1e-9); const min = Math.min(...points); const rng = max - min || 1;
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1)) * w} ${h - 2 - ((v - min) / rng) * (h - 4)}`).join(' ');
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden><path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
export function Ring({ value, size = 64, color = C.cyan, stroke = 5, children, label }: { value: number; size?: number; color?: string; stroke?: number; children?: ReactNode; label?: string }) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(1, value));
  return (<div style={{ position: 'relative', width: size, height: size, flex: 'none' }} role="img" aria-label={label ?? `${Math.round(v * 100)}%`}><svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(190,215,240,.14)" strokeWidth={stroke} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} /></svg>
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>{children}</div></div>);
}
export function Donut({ parts, size = 150, center }: { parts: { label: string; value: number; color?: string }[]; size?: number; center?: ReactNode }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1; const r = size / 2 - 12; const c = 2 * Math.PI * r; let off = 0;
  return (<div className="hstack" style={{ gap: 20, flexWrap: 'nowrap' }}><div style={{ position: 'relative', width: size, height: size, flex: 'none' }}><svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }} role="img" aria-label="Distribution">
    <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(190,215,240,.1)" strokeWidth="16" />{parts.map((p, i) => { const len = (p.value / total) * c; const el = <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color ?? PALETTE[i % PALETTE.length]} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off}><title>{`${p.label}: ${p.value}`}</title></circle>; off += len; return el; })}</svg>
    {center && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{center}</div>}</div>
    <ul className="legend" style={{ listStyle: 'none', padding: 0, margin: 0, flexDirection: 'column', gap: 6 }}>{parts.map((p, i) => <li key={p.label}><i style={{ ['--c' as string]: p.color ?? PALETTE[i % PALETTE.length] }} />{p.label} <b style={{ marginLeft: 6 }}>{p.value}</b></li>)}</ul></div>);
}
