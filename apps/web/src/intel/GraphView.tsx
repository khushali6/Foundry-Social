import { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape, { type Core } from 'cytoscape';
import type { KgEdgeDto, KgNodeDto } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Empty, Field, Loading, SearchInput, Tag, ago } from '../ui';
import { I } from '../icons';
import { intel } from './api';
import { ClaimTag, Conf, FactRow, NeedBrand, Page, useAct, useBrand, useLoad } from './common';

/** Node colours from the studio palette: ink for the brand and what it sells, sea colours for channels, warm colours for ideas and risks. */
const TYPE_COLOR: Record<string, string> = { brand: '#0a1623', product: '#1d6f91', competitor: '#b3402c', audience: '#96600f', theme: '#5fc9b8', platform: '#46505c', account: '#74c7e6', content: '#1b7a6c', format: '#0f4a41', trend: '#e5674f', claim: '#b8c2cc', value: '#6b7480', campaign: '#f1b28f', concept: '#c98a5e', insight: '#e0b84a', source: '#9aa3ad' };
const LAYOUTS = { cose: 'Force-directed', concentric: 'Concentric (by connections)', breadthfirst: 'Hierarchy', circle: 'Circle', grid: 'Grid' } as const;
type Layout = keyof typeof LAYOUTS;
const rel = (r: string) => r.replace(/_/g, ' ');

export function GraphView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Knowledge Graph" sub="Entities and relationships learned from verified evidence."><NeedBrand what="knowledge graph" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const seed = useStore((s) => s.seed); const setTab = useStore((s) => s.setTab);
  const [inactive, setInactive] = useState(false); const [minConf, setMinConf] = useState(0);
  const g = useLoad(() => intel.graph(b, { includeInactive: inactive, minConfidence: minConf }), [b, inactive, minConf, rev]);
  const gaps = useLoad(() => intel.graphGaps(b), [b, rev]);
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set()); const [hiddenRels, setHiddenRels] = useState<Set<string>>(new Set()); const [layout, setLayout] = useState<Layout>('cose');
  const [q, setQ] = useState(seed?.page === 'graph' ? seed.q : ''); const [sel, setSel] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null); const [focus, setFocus] = useState<{ id: string; depth: number } | null>(null);
  const [path, setPath] = useState<{ from: string; to: string; ids: Set<string> | null; none: boolean }>({ from: '', to: '', ids: null, none: false });
  const host = useRef<HTMLDivElement>(null); const cy = useRef<Core | null>(null); const data = g.data;
  const types = useMemo(() => [...new Set((data?.nodes ?? []).map((n) => n.type))].sort(), [data]); const rels = useMemo(() => [...new Set((data?.edges ?? []).map((e) => e.relation))].sort(), [data]);

  /** Visible subgraph after type, relationship and focus filters. */
  const view = useMemo(() => {
    if (!data) return { nodes: [] as KgNodeDto[], edges: [] as KgEdgeDto[] };
    let nodes = data.nodes.filter((n) => !hiddenTypes.has(n.type)); let edges = data.edges.filter((e) => !hiddenRels.has(e.relation));
    if (focus) { const keep = new Set([focus.id]); let frontier = [focus.id]; for (let d = 0; d < focus.depth; d++) { const next: string[] = []; for (const e of edges) for (const [a, c] of [[e.src, e.dst], [e.dst, e.src]]) if (frontier.includes(a) && !keep.has(c)) { keep.add(c); next.push(c); } frontier = next; } nodes = nodes.filter((n) => keep.has(n.id)); }
    const ids = new Set(nodes.map((n) => n.id)); edges = edges.filter((e) => ids.has(e.src) && ids.has(e.dst)); return { nodes, edges };
  }, [data, hiddenTypes, hiddenRels, focus]);

  // (re)build the cytoscape instance when the visible data or layout changes
  useEffect(() => {
    if (!host.current) return; cy.current?.destroy();
    const inst = cytoscape({ container: host.current, minZoom: 0.15, maxZoom: 4, wheelSensitivity: 0.25,
      elements: [...view.nodes.map((n) => ({ data: { id: n.id, label: n.label.length > 30 ? `${n.label.slice(0, 28)}…` : n.label, type: n.type, deg: n.degree ?? 0 } })), ...view.edges.map((e) => ({ data: { id: e.id, source: e.src, target: e.dst, relation: e.relation, conf: e.confidence, status: e.status, kind: e.kind ?? 'fact' } }))],
      style: [
        { selector: 'node', style: { 'background-color': (el: any) => TYPE_COLOR[el.data('type')] ?? '#6b7280', label: 'data(label)', color: '#020520', 'font-size': 11, 'font-family': 'Plus Jakarta Sans Variable, system-ui', 'text-valign': 'bottom', 'text-margin-y': 4, 'text-wrap': 'ellipsis', 'text-max-width': '130px', 'min-zoomed-font-size': 8, 'text-outline-color': '#f7f5ef', 'text-outline-width': 2.5, width: (el: any) => 12 + Math.min(26, el.data('deg') * 2.2), height: (el: any) => 12 + Math.min(26, el.data('deg') * 2.2), 'border-width': 1.5, 'border-color': '#f7f5ef' } as any },
        ...(view.nodes.length > 40 ? [{ selector: 'node[deg < 4]', style: { 'text-opacity': 0 } as any }] : []), { selector: 'node:selected, node.match, node.hover, node.nbr', style: { 'text-opacity': 1, 'z-index': 20 } as any },
        { selector: 'node[type = "brand"]', style: { width: 44, height: 44, 'font-size': 13, 'font-weight': 600 } as any },
        { selector: 'edge', style: { width: (el: any) => 1 + el.data('conf') * 1.8, 'line-color': 'rgba(26,26,26,.22)', 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'target-arrow-color': 'rgba(26,26,26,.4)', 'arrow-scale': 0.7, opacity: 0.9 } as any },
        { selector: 'edge[kind = "hypothesis"]', style: { 'line-style': 'dotted', 'line-color': 'rgba(138,90,0,.7)', 'target-arrow-color': 'rgba(138,90,0,.85)' } as any },
        { selector: 'edge[kind = "stated"]', style: { 'line-color': 'rgba(29,111,145,.7)', 'target-arrow-color': 'rgba(29,111,145,.85)' } as any },
        { selector: 'edge[status != "active"]', style: { 'line-style': 'dashed', 'line-color': 'rgba(196,50,10,.55)', 'target-arrow-color': 'rgba(196,50,10,.7)' } as any },
        { selector: '.dim', style: { opacity: 0.12 } }, { selector: 'node:selected', style: { 'border-color': '#020520', 'border-width': 3 } }, { selector: 'edge:selected', style: { 'line-color': '#020520', 'target-arrow-color': '#020520', width: 3 } },
        { selector: '.match', style: { 'border-color': '#a35a00', 'border-width': 4 } }, { selector: '.onpath', style: { 'line-color': '#a35a00', 'target-arrow-color': '#a35a00', 'border-color': '#a35a00', 'border-width': 4, opacity: 1, width: 4 } as any },
      ],
      layout: layout === 'cose' ? { name: 'cose', animate: false, nodeRepulsion: () => (view.nodes.length < 25 ? 90000 : 22000), idealEdgeLength: () => (view.nodes.length < 25 ? 190 : 130), nodeOverlap: 40, gravity: 0.6, numIter: 1500, padding: 40, randomize: view.nodes.length < 25 } as any : layout === 'concentric' ? { name: 'concentric', animate: false, padding: 40, minNodeSpacing: 24, concentric: (n: any) => n.degree(), levelWidth: () => 2 } as any : layout === 'breadthfirst' ? { name: 'breadthfirst', animate: false, padding: 40, directed: true, spacingFactor: 1.1, roots: view.nodes.filter((n) => n.type === 'brand').map((n) => `#${n.id}`) } as any : { name: layout, animate: false, padding: 40 } as any });
    inst.on('tap', 'node', (e) => setSel({ kind: 'node', id: e.target.id() })); inst.on('tap', 'edge', (e) => setSel({ kind: 'edge', id: e.target.id() })); inst.on('tap', (e) => { if (e.target === inst) setSel(null); });
    inst.on('mouseover', 'node', (e) => { e.target.addClass('hover'); e.target.neighborhood('node').addClass('nbr'); }); inst.on('mouseout', 'node', () => inst.elements().removeClass('hover nbr'));
    inst.on('dbltap', 'node', (e) => setFocus({ id: e.target.id(), depth: 1 }));
    // a small graph would otherwise be fitted at 3–4x and its labels blown up to headline size
    // so spread the layout out until it fills the canvas at a normal reading size instead
    const calm = () => {
      inst.fit(undefined, 60); const z = inst.zoom(); if (z <= 1.35) return;
      const bb = inst.nodes().boundingBox({ includeLabels: false }); const cx = (bb.x1 + bb.x2) / 2, cy0 = (bb.y1 + bb.y2) / 2; const k = z / 1.35;
      inst.nodes().positions((n) => { const p = n.position(); return { x: cx + (p.x - cx) * k, y: cy0 + (p.y - cy0) * k }; });
      inst.fit(undefined, 60); if (inst.zoom() > 1.35) { inst.zoom(1.35); inst.center(); }
    };
    calm(); inst.one('layoutstop', calm);
    // keep the canvas in step with its box (window resize, phone rotation, sidebar toggle)
    let raf = 0; const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { inst.resize(); inst.fit(undefined, 60); if (inst.zoom() > 1.35) { inst.zoom(1.35); inst.center(); } }); }); ro.observe(host.current);
    cy.current = inst; return () => { ro.disconnect(); cancelAnimationFrame(raf); inst.destroy(); cy.current = null; };
  }, [view, layout]);

  // search highlight, path highlight and selection sync
  useEffect(() => {
    const c = cy.current; if (!c) return; c.elements().removeClass('dim match onpath'); const needle = q.trim().toLowerCase();
    if (needle) { const hit = c.nodes().filter((n) => String(n.data('label')).toLowerCase().includes(needle)); if (hit.length) { c.elements().addClass('dim'); hit.removeClass('dim').addClass('match'); hit.neighborhood().removeClass('dim'); c.animate({ fit: { eles: hit, padding: 120 }, duration: 250 }); } }
    if (path.ids) { c.elements().addClass('dim'); c.elements().filter((el) => path.ids!.has(el.id())).removeClass('dim').addClass('onpath'); }
  }, [q, path.ids, view, layout]);
  useEffect(() => { const c = cy.current; if (!c) return; c.elements().unselect(); if (sel) c.getElementById(sel.id).select(); }, [sel, view, layout]);

  const toggle = (set: Set<string>, k: string, fn: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); fn(n); };
  const findPath = async () => { const r = await intel.graphPath(b, path.from, path.to); setPath((p) => ({ ...p, ids: r.nodes.length ? new Set([...r.nodes.map((n) => n.id), ...r.edges.map((e) => e.id)]) : null, none: !r.nodes.length })); };
  const zoom = (f: number) => { const c = cy.current; if (c) c.animate({ zoom: { level: c.zoom() * f, renderedPosition: { x: c.width() / 2, y: c.height() / 2 } }, duration: 150 }); };
  const labels = new Map((data?.nodes ?? []).map((n) => [n.id, n.label]));

  return (
    <div className="gwrap">
      <h1 className="sr-only">Knowledge Graph</h1>
      <div className="gbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search nodes…" label="Search nodes" />
        <select value={layout} onChange={(e) => setLayout(e.target.value as Layout)} aria-label="Graph layout">{(Object.keys(LAYOUTS) as Layout[]).map((k) => <option key={k} value={k}>{LAYOUTS[k]}</option>)}</select>
        <details className="gfilter"><summary>Node types{hiddenTypes.size ? ` (${types.length - hiddenTypes.size}/${types.length})` : ''}</summary><div className="gpop">{types.map((t) => <label key={t}><input type="checkbox" checked={!hiddenTypes.has(t)} onChange={() => toggle(hiddenTypes, t, setHiddenTypes)} /><i style={{ background: TYPE_COLOR[t] }} />{t}</label>)}</div></details>
        <details className="gfilter"><summary>Relationships{hiddenRels.size ? ` (${rels.length - hiddenRels.size}/${rels.length})` : ''}</summary><div className="gpop">{rels.map((r) => <label key={r}><input type="checkbox" checked={!hiddenRels.has(r)} onChange={() => toggle(hiddenRels, r, setHiddenRels)} />{rel(r)}</label>)}</div></details>
        <label className="hstack nowrap" style={{ gap: 6, fontSize: 12.5 }}>Min confidence<input type="range" min={0} max={0.9} step={0.1} value={minConf} onChange={(e) => setMinConf(Number(e.target.value))} aria-label="Minimum confidence" style={{ width: 90 }} />{minConf.toFixed(1)}</label>
        <label className="hstack nowrap" style={{ gap: 6, fontSize: 12.5 }}><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />Corrected &amp; retired</label>
        <details className="gfilter"><summary>Gaps{gaps.data?.length ? ` (${gaps.data.length})` : ''}</summary><div className="gpop" style={{ maxWidth: 320 }}>{gaps.data?.length ? gaps.data.map((x) => <div key={x.key} style={{ padding: '4px 0' }}><b style={{ fontSize: 12.5 }}>{x.label}</b><div className="dim" style={{ fontSize: 12 }}>{x.detail}</div></div>) : <div className="dim">No known gaps.</div>}</div></details>
        <span className="dim nowrap" style={{ fontSize: 12 }} title="Edge styles">― fact · <span style={{ color: '#0a1623' }}>― stated</span> · <span style={{ color: '#a35a00' }}>··· hypothesis</span></span>
        <span className="spacer" />
        {focus && <Btn small onClick={() => setFocus(null)} icon="x">Collapse focus</Btn>}
        <Btn small kind="ghost" icon="zoomout" title="Zoom out" onClick={() => zoom(0.8)} /><Btn small kind="ghost" icon="zoomin" title="Zoom in" onClick={() => zoom(1.25)} /><Btn small kind="ghost" icon="focus" title="Fit to screen" onClick={() => { const c = cy.current; if (!c) return; c.fit(c.elements(), 40); const z = Math.min(c.zoom(), 1.35); c.zoom(z); c.center(); }} />
        <a className="btn small" href={`/api/intel/${b}/graph/export`} download>Export</a>
      </div>
      <div className="gmain">
        {g.loading && !data ? <div className="gstate"><Loading /></div> : !data?.nodes.length ? <div className="gstate"><Empty title="The graph is empty" action={<div className="hstack" style={{ flexWrap: 'wrap', justifyContent: 'center' }}><Btn kind="primary" onClick={() => void intel.graphSync(b).then(() => g.reload())}>Build from brand profile</Btn><Btn onClick={() => setTab('research')}>Run research</Btn></div>}>The graph starts from your brand profile (products, values, audience, competitors), grows with every studio project, and gains evidence from research.</Empty></div> : <>
          <div ref={host} className="gcanvas" role="application" aria-label={`Knowledge graph, ${view.nodes.length} nodes and ${view.edges.length} relationships. Select a node or edge to inspect its evidence.`} />
          <div className="glegend">{types.map((t) => <span key={t}><i style={{ background: TYPE_COLOR[t] }} />{t}</span>)}</div>
          <div className="gcount">{view.nodes.length} nodes · {view.edges.length} relationships{focus && ` · focused on ${labels.get(focus.id)}`}</div>
          {!sel && <aside className="ginspect"><h3>Explore</h3><p className="muted" style={{ fontSize: 13.5 }}>Select a node to see what it is and why it is here, or an edge to see the evidence for a relationship. Double-click a node to focus on its neighbourhood.</p>
            <h4 className="sh" style={{ marginTop: 20 }}>Find a path</h4><div className="stack sm"><Field label="From"><select value={path.from} onChange={(e) => setPath({ ...path, from: e.target.value })}><option value="">Choose…</option>{data.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></Field><Field label="To"><select value={path.to} onChange={(e) => setPath({ ...path, to: e.target.value })}><option value="">Choose…</option>{data.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></Field>
              <div className="hstack"><Btn small kind="primary" disabled={!path.from || !path.to} onClick={() => void findPath()}>Highlight path</Btn>{path.ids && <Btn small kind="ghost" onClick={() => setPath({ ...path, ids: null, none: false })}>Clear</Btn>}</div>{path.none && <p className="muted" style={{ fontSize: 13 }}>No path connects these nodes.</p>}</div></aside>}
          {sel && <Inspector b={b} sel={sel} labels={labels} onClose={() => setSel(null)} onFocus={(id, depth) => setFocus({ id, depth })} onSelect={(id) => setSel({ kind: 'node', id })} onChanged={g.reload} />}</>}
      </div>
    </div>
  );
}

/* ───────── evidence inspector ───────── */
function Inspector({ b, sel, labels, onClose, onFocus, onSelect, onChanged }: { b: string; sel: { kind: 'node' | 'edge'; id: string }; labels: Map<string, string>; onClose: () => void; onFocus: (id: string, depth: number) => void; onSelect: (id: string) => void; onChanged: () => void }) {
  return <aside className="ginspect" aria-label="Inspector"><div className="hstack" style={{ justifyContent: 'space-between' }}><span className="dim" style={{ fontSize: 12.5, fontWeight: 600 }}>{sel.kind === 'node' ? 'Node' : 'Relationship'}</span><Btn kind="ghost" small icon="x" ariaLabel="Close inspector" onClick={onClose} /></div>
    {sel.kind === 'node' ? <NodeDetail b={b} id={sel.id} labels={labels} onFocus={onFocus} onSelect={onSelect} /> : <EdgeDetail b={b} id={sel.id} labels={labels} onChanged={onChanged} onSelect={onSelect} />}</aside>;
}
const NODE_WHY: Record<string, string> = { brand: 'The brand this workspace is about.', product: 'A product the brand or a competitor offers, from the brand profile or a verified source.', competitor: 'A competitor you confirmed.', audience: 'The audience Foundry is learning about.', theme: 'A topic the audience discusses, clustered from comments.', platform: 'A social platform.', account: 'A social account (authorized or discovered).', format: 'A content format with measurable performance.', trend: 'A cultural trend found on a third-party page.', claim: 'A claim the brand makes, quoted from its own sources.', value: 'A value stated in the brand profile.', insight: 'An analytical statement derived from evidence.', campaign: 'A campaign you created.', concept: 'A campaign concept you approved.' };
function NodeDetail({ b, id, labels, onFocus, onSelect }: { b: string; id: string; labels: Map<string, string>; onFocus: (id: string, depth: number) => void; onSelect: (id: string) => void }) {
  const d = useLoad(() => intel.node(b, id), [b, id]); if (!d.data) return <Loading />;
  const { node, edges, history } = d.data; const out = edges.filter((e) => e.src === id); const inc = edges.filter((e) => e.dst === id);
  const factIds = [...new Set(edges.flatMap((e) => e.evidence))]; const srcs = useLoad(() => Promise.all(factIds.slice(0, 12).map((f) => intel.edge(b, edges.find((e) => e.evidence.includes(f))!.id).then((r) => r.facts.find((x) => x?.id === f)).catch(() => null))), [id, factIds.join(',')]);
  const sources = [...new Map((srcs.data ?? []).flatMap((f) => (f?.evidence ?? []).map((e) => [e.sourceId, e] as const))).values()];
  const Rel = ({ e, dir }: { e: KgEdgeDto; dir: 'in' | 'out' }) => { const other = dir === 'out' ? e.dst : e.src; return <li><b style={{ fontWeight: 500 }}>{rel(e.relation)}</b> {dir === 'out' ? '→' : '←'} <button className="linkbtn" onClick={() => onSelect(other)}>{labels.get(other) ?? other}</button> <span className="dim" style={{ fontSize: 12 }}>{Math.round(e.confidence * 100)}%</span></li>; };
  return <div className="stack lg" style={{ marginTop: 8 }}>
    <div><h3 style={{ fontSize: 20, lineHeight: 1.25 }}>{node.label}</h3><div className="hstack" style={{ marginTop: 6 }}><Tag color={TYPE_COLOR[node.type]}>{node.type}</Tag><Conf v={node.confidence} w={50} /></div></div>
    <p className="muted" style={{ fontSize: 14 }}>{NODE_WHY[node.type] ?? 'An entity in the knowledge graph.'}</p>
    {Object.keys(node.props).length > 0 && <dl className="kv" style={{ fontSize: 13 }}>{Object.entries(node.props).flatMap(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`}>{String(v)}</dd>])}</dl>}
    <div className="hstack"><Btn small onClick={() => onFocus(id, 1)}>Expand neighbours</Btn><Btn small kind="ghost" onClick={() => onFocus(id, 2)}>2 hops</Btn></div>
    <div><h4 className="sh">Outgoing ({out.length})</h4>{out.length ? <ul className="plain">{out.map((e) => <Rel key={e.id} e={e} dir="out" />)}</ul> : <p className="muted">None</p>}</div>
    <div><h4 className="sh">Incoming ({inc.length})</h4>{inc.length ? <ul className="plain">{inc.map((e) => <Rel key={e.id} e={e} dir="in" />)}</ul> : <p className="muted">None</p>}</div>
    <div><h4 className="sh">Sources ({sources.length})</h4>{sources.length ? <ul className="plain">{sources.slice(0, 8).map((s) => <li key={s.sourceId}>{s.sourceUrl.startsWith('http') ? <a href={s.sourceUrl} target="_blank" rel="noreferrer noopener">{s.sourceTitle || s.sourceUrl}</a> : s.sourceTitle || s.sourceUrl}</li>)}</ul> : <p className="muted">No external source. This node comes from the brand profile or structure.</p>}</div>
    {history.length > 0 && <div><h4 className="sh">History</h4><ul className="plain">{history.map((h) => <li key={h.id}><small>{ago(h.ts)} · {h.actor} · {h.action}{h.reason ? ` — ${h.reason}` : ''}</small></li>)}</ul></div>}
  </div>;
}
function EdgeDetail({ b, id, labels, onChanged, onSelect }: { b: string; id: string; labels: Map<string, string>; onChanged: () => void; onSelect: (id: string) => void }) {
  const d = useLoad(() => intel.edge(b, id), [b, id]); const [reason, setReason] = useState(''); const [conf, setConf] = useState<number | null>(null); const { run } = useAct(); if (!d.data) return <Loading />;
  const { edge, facts, history } = d.data; const save = (p: { status?: string; confidence?: number }) => run('e', () => intel.correctEdge(b, id, { ...p, reason: reason.trim() }), 'Relationship corrected').then(() => { setReason(''); setConf(null); d.reload(); onChanged(); });
  const why = edge.method === 'user_profile' ? 'You entered this in the brand profile.' : edge.method === 'structural' ? 'This link follows from how the graph is organised.' : edge.method === 'comment_clustering' ? 'Comments about this topic were clustered and linked to the audience.' : edge.method.includes('extracted') ? 'A fact quoting a source supports this link.' : `Created by ${rel(edge.method)}.`;
  return <div className="stack lg" style={{ marginTop: 8 }}>
    <div><h3 style={{ fontSize: 18, lineHeight: 1.3 }}><button className="linkbtn" onClick={() => onSelect(edge.src)}>{labels.get(edge.src)}</button> <span className="dim" style={{ fontWeight: 400 }}>{rel(edge.relation)}</span> <button className="linkbtn" onClick={() => onSelect(edge.dst)}>{labels.get(edge.dst)}</button></h3><div className="hstack" style={{ marginTop: 6 }}><Tag color={edge.status === 'active' ? '#0f7a24' : '#c23526'}>{edge.status}</Tag><Tag color={edge.kind === 'hypothesis' ? '#a35a00' : edge.kind === 'stated' ? '#0a1623' : '#0f7a24'}>{edge.kind === 'hypothesis' ? 'hypothesis — not verified' : edge.kind ?? 'fact'}</Tag><Conf v={edge.confidence} w={50} /></div></div>
    <div><h4 className="sh">Why this relationship exists</h4><p className="muted" style={{ fontSize: 14 }}>{why}{edge.note ? ` ${edge.note}` : ''}</p></div>
    <div><h4 className="sh">Supporting evidence ({facts.length})</h4>{facts.length ? <div>{facts.map((f) => f && <FactRow key={f.id} f={f} compact />)}</div> : <p className="muted">No external evidence is needed for a structural or profile relationship.</p>}</div>
    <div><h4 className="sh">Correct this relationship</h4><div className="stack sm"><Field label="Reason (kept in history)"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rival left this category in 2024" /></Field>
      <label className="hstack nowrap" style={{ gap: 8, fontSize: 13 }}>Confidence <input type="range" min={0} max={1} step={0.05} value={conf ?? edge.confidence} onChange={(e) => setConf(Number(e.target.value))} aria-label="Confidence" style={{ width: 120 }} />{Math.round((conf ?? edge.confidence) * 100)}%</label>
      <div className="hstack"><Btn small disabled={!reason.trim() || conf === null} onClick={() => void save({ confidence: conf! })}>Set confidence</Btn>{edge.status === 'active' ? <Btn small kind="danger" disabled={!reason.trim()} onClick={() => void save({ status: 'rejected' })}>Reject</Btn> : <Btn small disabled={!reason.trim()} onClick={() => void save({ status: 'active' })}>Restore</Btn>}</div></div></div>
    {history.length > 0 && <div><h4 className="sh">History</h4><ul className="plain">{history.map((h) => <li key={h.id}><small>{ago(h.ts)} · {h.actor} · {h.action}{h.reason ? ` — ${h.reason}` : ''}</small></li>)}</ul></div>}
  </div>;
}
