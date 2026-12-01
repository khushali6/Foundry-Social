import { useEffect, useMemo, useRef, useState } from 'react';
import type { KgEdgeDto, KgNodeDto } from '@foundry/shared';
import { Btn, Card, Empty, Field, Loading, PageHeader, Tag, ago } from '../ui';
import { intel } from './api';
import { Download, FactRow, NeedBrand, useAct, useBrand, useLoad } from './common';

const TYPE_COLOR: Record<string, string> = { brand: '#ffffff', product: '#5fd8e8', competitor: '#ff7a8c', audience: '#ffc15e', theme: '#c9a3ff', platform: '#8db8ff', account: '#6ea8ff', content: '#9fe7c4', format: '#5be3a8', trend: '#ffb36b', claim: '#e3e7ee', value: '#ffd6a5', campaign: '#ff9fd2', concept: '#f5a8ff', insight: '#ffe08a', source: '#a7b0bd' };
interface P { x: number; y: number; vx: number; vy: number }

/** Deterministic force-directed layout (spring + repulsion), computed once per graph. */
function layout(nodes: KgNodeDto[], edges: KgEdgeDto[], W = 1000, H = 700): Map<string, P> {
  const pos = new Map<string, P>(); const n = nodes.length || 1;
  nodes.forEach((nd, i) => { const a = (i / n) * Math.PI * 2; const r = nd.type === 'brand' ? 0 : 180 + (i % 5) * 40; pos.set(nd.id, { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r, vx: 0, vy: 0 }); });
  const k = Math.sqrt((W * H) / n) * 0.55; const list = nodes.map((x) => pos.get(x.id)!);
  for (let it = 0; it < 260; it++) {
    const t = 1 - it / 260;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i]; const b = list[j]; let dx = a.x - b.x; let dy = a.y - b.y; const d2 = dx * dx + dy * dy + 0.01; const f = (k * k) / d2; dx *= f; dy *= f; a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy; }
    for (const e of edges) { const a = pos.get(e.src); const b = pos.get(e.dst); if (!a || !b) continue; const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) + 0.01; const f = (d * d) / k / d * 0.6; a.vx += dx * f * 0.05; a.vy += dy * f * 0.05; b.vx -= dx * f * 0.05; b.vy -= dy * f * 0.05; }
    for (const p of list) { p.vx += (W / 2 - p.x) * 0.02; p.vy += (H / 2 - p.y) * 0.02; const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1; const step = Math.min(v, 30 * t + 1); p.x += (p.vx / v) * step; p.y += (p.vy / v) * step; p.vx = 0; p.vy = 0; }
  }
  // fit the result into the viewport with a margin for labels
  if (list.length) {
    const xs = list.map((p) => p.x); const ys = list.map((p) => p.y); const minX = Math.min(...xs); const maxX = Math.max(...xs); const minY = Math.min(...ys); const maxY = Math.max(...ys);
    const sc = Math.min((W - 140) / Math.max(1, maxX - minX), (H - 90) / Math.max(1, maxY - minY), 2.5);
    for (const p of list) { p.x = W / 2 + (p.x - (minX + maxX) / 2) * sc; p.y = H / 2 + (p.y - (minY + maxY) / 2) * sc; }
  }
  return pos;
}

export function GraphView() { const b = useBrand(); return b ? <GraphInner b={b} /> : <div className="view"><div className="view-inner"><PageHeader title="Knowledge Graph" /><NeedBrand /></div></div>; }
function GraphInner({ b }: { b: string }) {
  const [inactive, setInactive] = useState(false); const [minConf, setMinConf] = useState(0);
  const g = useLoad(() => intel.graph(b, { includeInactive: inactive, minConfidence: minConf }), [b, inactive, minConf]);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); const [sel, setSel] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null);
  const [q, setQ] = useState(''); const [focus, setFocus] = useState<string | null>(null); const [pathSel, setPathSel] = useState<{ from: string; to: string }>({ from: '', to: '' }); const [pathIds, setPathIds] = useState<Set<string> | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 }); const drag = useRef<{ sx: number; sy: number; vx: number; vy: number; node?: string } | null>(null); const svgRef = useRef<SVGSVGElement>(null);
  const data = g.data;
  const types = useMemo(() => [...new Set((data?.nodes ?? []).map((n) => n.type))].sort(), [data]);
  const focusSet = useMemo(() => { if (!focus || !data) return null; const s = new Set([focus]); for (const e of data.edges) { if (e.src === focus) s.add(e.dst); if (e.dst === focus) s.add(e.src); } return s; }, [focus, data]);
  const nodes = useMemo(() => (data?.nodes ?? []).filter((n) => !hidden.has(n.type) && (!focusSet || focusSet.has(n.id))), [data, hidden, focusSet]);
  const ids = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const edges = useMemo(() => (data?.edges ?? []).filter((e) => ids.has(e.src) && ids.has(e.dst)), [data, ids]);
  const pos = useMemo(() => layout(nodes, edges), [nodes, edges]);
  const [, force] = useState(0);
  const matches = q.trim() ? new Set(nodes.filter((n) => n.label.toLowerCase().includes(q.toLowerCase())).map((n) => n.id)) : null;
  const toSvg = (cx: number, cy: number) => { const r = svgRef.current!.getBoundingClientRect(); return { x: ((cx - r.left) / r.width) * 1000, y: ((cy - r.top) / r.height) * 700 }; };
  const onWheel = (e: React.WheelEvent) => { const p = toSvg(e.clientX, e.clientY); const k = Math.max(0.3, Math.min(4, view.k * (e.deltaY < 0 ? 1.12 : 0.89))); setView({ k, x: p.x - ((p.x - view.x) * k) / view.k, y: p.y - ((p.y - view.y) * k) / view.k }); };
  const onDown = (e: React.PointerEvent, node?: string) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, node }; };
  const onMove = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; if (d.node) { const p = toSvg(e.clientX, e.clientY); const np = pos.get(d.node); if (np) { np.x = (p.x - view.x) / view.k; np.y = (p.y - view.y) / view.k; force((x) => x + 1); } } else { const r = svgRef.current!.getBoundingClientRect(); setView({ ...view, x: d.vx + ((e.clientX - d.sx) / r.width) * 1000, y: d.vy + ((e.clientY - d.sy) / r.height) * 700 }); } };
  const onUp = () => { drag.current = null; };
  useEffect(() => { setView({ x: 0, y: 0, k: 1 }); }, [focus, hidden.size]);
  const findPath = async () => { const r = await intel.graphPath(b, pathSel.from, pathSel.to); setPathIds(new Set([...r.nodes.map((n) => n.id), ...r.edges.map((e) => e.id)])); if (!r.nodes.length) setPathIds(new Set(['none'])); };
  const [tip, setTip] = useState<string | null>(null);
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Knowledge Graph" sub="Entities and relationships learned from evidence. Every edge carries its supporting facts, confidence and method; your corrections are kept in its history."
        right={<><Download href={`/api/intel/${b}/graph/export?format=csv`}>Export CSV</Download><Download href={`/api/intel/${b}/graph/export`}>Export JSON</Download></>} />
      {g.loading ? <Loading /> : !data?.nodes.length ? <Card><Empty title="The graph is empty">Run research — the knowledge-graph stage links the brand, products, competitors, accounts, audience themes, formats and trends.</Empty></Card> : (
        <div className="graph-wrap">
          <Card className="graph-card">
            <div className="hstack filters" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
              <input placeholder="Search nodes…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search nodes" />
              <label className="hstack" style={{ fontSize: 12.5 }}>Min confidence <input type="range" min={0} max={0.9} step={0.1} value={minConf} onChange={(e) => setMinConf(Number(e.target.value))} /> {minConf.toFixed(1)}</label>
              <label className="hstack" style={{ fontSize: 12.5 }}><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />Show corrected</label>
              {focus && <Btn small onClick={() => setFocus(null)}>Show all</Btn>}<Btn small kind="ghost" onClick={() => setView({ x: 0, y: 0, k: 1 })}>Reset view</Btn>
            </div>
            <div className="legend" style={{ marginBottom: 6 }}>{types.map((t) => <button key={t} className={`legend-b${hidden.has(t) ? ' off' : ''}`} onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(t)) n.delete(t); else n.add(t); return n; })}><i style={{ ['--c' as string]: TYPE_COLOR[t] ?? '#ccc' }} />{t}</button>)}</div>
            <svg ref={svgRef} className="kg" viewBox="0 0 1000 700" onWheel={onWheel} onPointerDown={(e) => onDown(e)} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} role="img" aria-label={`Knowledge graph with ${nodes.length} nodes and ${edges.length} relationships`}>
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {edges.map((e) => { const a = pos.get(e.src)!; const c = pos.get(e.dst)!; const on = pathIds?.has(e.id) || (sel?.kind === 'edge' && sel.id === e.id);
                  return <g key={e.id} className="kg-e" onClick={(ev) => { ev.stopPropagation(); setSel({ kind: 'edge', id: e.id }); }} onPointerDown={(ev) => ev.stopPropagation()} onMouseEnter={() => setTip(`${e.relation.replace(/_/g, ' ')} · ${Math.round(e.confidence * 100)}% · ${e.evidence.length} fact(s)`)} onMouseLeave={() => setTip(null)}>
                    <line x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke={on ? '#fff' : e.status !== 'active' ? 'rgba(255,122,140,.5)' : 'rgba(255,255,255,.28)'} strokeWidth={(on ? 3 : 1 + e.confidence * 1.6) / view.k} strokeDasharray={e.status !== 'active' ? '6 5' : undefined} />
                    <line x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="transparent" strokeWidth={10 / view.k} />
                  </g>; })}
                {nodes.map((n) => { const p = pos.get(n.id)!; const r = n.type === 'brand' ? 18 : 7 + Math.min(8, (n.degree ?? 0) * 1.2); const hl = matches?.has(n.id) || pathIds?.has(n.id) || (sel?.kind === 'node' && sel.id === n.id); const dim = (matches && !matches.has(n.id)) || (pathIds && !pathIds.has(n.id));
                  return <g key={n.id} transform={`translate(${p.x} ${p.y})`} className="kg-n" style={{ opacity: dim ? 0.25 : 1 }} onPointerDown={(e) => onDown(e, n.id)} onClick={(e) => { e.stopPropagation(); setSel({ kind: 'node', id: n.id }); }} onDoubleClick={() => setFocus(n.id)}>
                    <circle r={r} fill={TYPE_COLOR[n.type] ?? '#ccc'} stroke={hl ? '#fff' : 'rgba(10,20,40,.6)'} strokeWidth={hl ? 3 : 1.5} />
                    <text y={r + 13} textAnchor="middle" fontSize={11 / Math.sqrt(view.k)}>{n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label}</text>
                  </g>; })}
              </g>
            </svg>
            <div className="muted" style={{ fontSize: 12, minHeight: 18 }}>{tip ?? `${nodes.length} nodes · ${edges.length} relationships · scroll to zoom, drag to pan, drag a node to move it, double-click to expand its neighbourhood`}</div>
          </Card>
          <div className="stack">
            <Card title="Find a path">
              <div className="grid2"><Field label="From"><select value={pathSel.from} onChange={(e) => setPathSel({ ...pathSel, from: e.target.value })}><option value="">…</option>{(data.nodes).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></Field><Field label="To"><select value={pathSel.to} onChange={(e) => setPathSel({ ...pathSel, to: e.target.value })}><option value="">…</option>{data.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></Field></div>
              <div className="hstack" style={{ marginTop: 8 }}><Btn small kind="primary" disabled={!pathSel.from || !pathSel.to} onClick={() => void findPath()}>Highlight path</Btn>{pathIds && <Btn small kind="ghost" onClick={() => setPathIds(null)}>Clear</Btn>}{pathIds?.has('none') && <small className="muted">No path found</small>}</div>
            </Card>
            {sel?.kind === 'node' && <NodePanel b={b} id={sel.id} onFocus={() => setFocus(sel.id)} />}
            {sel?.kind === 'edge' && <EdgePanel b={b} id={sel.id} onChanged={g.reload} labels={new Map(data.nodes.map((n) => [n.id, n.label]))} />}
          </div>
        </div>)}
    </div></div>
  );
}
function NodePanel({ b, id, onFocus }: { b: string; id: string; onFocus: () => void }) {
  const d = useLoad(() => intel.node(b, id), [b, id]);
  if (!d.data) return <Card><Loading /></Card>;
  const { node, edges, nodes, history } = d.data; const lab = new Map(nodes.map((n) => [n.id, n.label]));
  return <Card title={node.label} right={<Tag color={TYPE_COLOR[node.type]}>{node.type}</Tag>}>
    <div className="hstack" style={{ marginBottom: 8 }}><Btn small onClick={onFocus}>Expand neighbourhood</Btn></div>
    {Object.keys(node.props).length > 0 && <dl className="kv">{Object.entries(node.props).flatMap(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`}>{String(v)}</dd>])}</dl>}
    <h4>Relationships ({edges.length})</h4><ul className="plain">{edges.map((e) => <li key={e.id}>{e.src === id ? '→' : '←'} <b>{e.relation.replace(/_/g, ' ')}</b> {lab.get(e.src === id ? e.dst : e.src)} <small className="muted">{Math.round(e.confidence * 100)}% · {e.method.replace(/_/g, ' ')}</small></li>)}</ul>
    {history.length > 0 && <><h4>History</h4><ul className="plain">{history.map((h) => <li key={h.id}><small>{ago(h.ts)} · {h.actor} · {h.action}{h.reason ? ` — ${h.reason}` : ''}</small></li>)}</ul></>}
  </Card>;
}
function EdgePanel({ b, id, onChanged, labels }: { b: string; id: string; onChanged: () => void; labels: Map<string, string> }) {
  const d = useLoad(() => intel.edge(b, id), [b, id]); const [reason, setReason] = useState(''); const [conf, setConf] = useState<number | null>(null); const { run } = useAct();
  if (!d.data) return <Card><Loading /></Card>;
  const { edge, facts, history } = d.data;
  const save = (p: { status?: string; confidence?: number }) => run('e', () => intel.correctEdge(b, id, { ...p, reason: reason.trim() }), 'Relationship corrected').then(() => { setReason(''); d.reload(); onChanged(); });
  return <Card title={`${labels.get(edge.src) ?? '?'} → ${labels.get(edge.dst) ?? '?'}`} right={<Tag color={edge.status === 'active' ? '#5be3a8' : '#ff7a8c'}>{edge.status}</Tag>}>
    <p style={{ margin: '0 0 6px' }}><b>{edge.relation.replace(/_/g, ' ')}</b> · confidence {Math.round(edge.confidence * 100)}% · {edge.method.replace(/_/g, ' ')}</p>
    {edge.note && <p className="muted">{edge.note}</p>}
    <h4>Supporting evidence ({facts.length})</h4>{facts.length ? <div className="stack" style={{ gap: 6 }}>{facts.map((f) => <FactRow key={f.id} f={f} compact />)}</div> : <p className="muted">Structural or user-entered relationship (no external evidence needed).</p>}
    <h4>Correct this relationship</h4>
    <Field label="Reason (kept in history)"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rivalbar left this category in 2024" /></Field>
    <div className="hstack" style={{ marginTop: 8, flexWrap: 'wrap' }}>
      <label className="hstack" style={{ fontSize: 12.5 }}>Confidence <input type="range" min={0} max={1} step={0.05} value={conf ?? edge.confidence} onChange={(e) => setConf(Number(e.target.value))} /> {Math.round((conf ?? edge.confidence) * 100)}%</label>
      <Btn small disabled={!reason.trim() || conf === null} onClick={() => save({ confidence: conf! })}>Set confidence</Btn>
      {edge.status === 'active' ? <Btn small kind="danger" disabled={!reason.trim()} onClick={() => save({ status: 'rejected' })}>Reject</Btn> : <Btn small disabled={!reason.trim()} onClick={() => save({ status: 'active' })}>Restore</Btn>}
    </div>
    {history.length > 0 && <><h4>History</h4><ul className="plain">{history.map((h) => <li key={h.id}><small>{ago(h.ts)} · {h.actor} · {h.action}{h.reason ? ` — ${h.reason}` : ''}</small></li>)}</ul></>}
  </Card>;
}
