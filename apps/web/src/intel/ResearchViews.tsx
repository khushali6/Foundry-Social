import { useMemo, useState } from 'react';
import type { FactDto, ResearchRunDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Loading, Modal, PageHeader, Progress, Tag, ago } from '../ui';
import { intel } from './api';
import { AGENT_NAME, ClaimTag, Download, FactRow, NeedBrand, StagePill, host, pct, useAct, useBrand, useLoad } from './common';

/* ───────── Research Center ───────── */
export function ResearchView() {
  const b = useBrand(); if (!b) return <Page title="Research Center"><NeedBrand /></Page>;
  return <ResearchInner b={b} />;
}
function Page({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) { return <div className="view"><div className="view-inner"><PageHeader title={title} sub={sub} right={right} />{children}</div></div>; }
function ResearchInner({ b }: { b: string }) {
  const runs = useLoad(() => intel.runs(b), [b]); const caps = useLoad(() => intel.caps(), []);
  const [sel, setSel] = useState<string | null>(null); const [src, setSrc] = useState<string | null>(null); const { busy, run } = useAct();
  const list = runs.data ?? []; const cur = list.find((r) => r.id === sel) ?? list[0];
  const start = () => run('start', () => intel.startRun(b), 'Research run started — watch the office').then((r) => r && setSel(r.id));
  return (
    <Page title="Research Center" sub="Staged, traceable research. Every stage records what it did, what it could not do and why; every claim is a quote from a stored source."
      right={<Btn kind="primary" onClick={start} disabled={busy === 'start' || list.some((r) => r.status === 'running' || r.status === 'queued')}>{busy === 'start' ? 'Starting…' : '▶ Run research'}</Btn>}>
      {caps.data && <div className="caps">{[['Model', caps.data.model, 'extraction & ideas; without one a deterministic extractor is used'], ['Firecrawl', caps.data.firecrawl, 'JS-rendered pages; otherwise direct fetch (robots.txt respected)'], ['Zernio', caps.data.zernio, 'your authorized social accounts'], ['FFmpeg', caps.data.ffmpeg, 'video analysis'], ['Transcription', !!caps.data.transcription, caps.data.transcription ?? 'not installed']].map(([k, ok, h]) => <span key={String(k)} className={`cap ${ok ? 'ok' : ''}`} title={String(h)}><i />{String(k)}</span>)}</div>}
      {runs.loading ? <Loading /> : !list.length ? <Card><Empty art="search" title="No research yet" action={<Btn kind="primary" onClick={start}>Run the first research</Btn>}>Foundry will read the brand profile and website, map products, look at the market, competitors, authorized social accounts, comments and trends — and tell you exactly what it could and could not analyse.</Empty></Card> : (
        <div className="split">
          <Card title="Runs">{list.map((r) => <div key={r.id} className={`list-item${cur?.id === r.id ? ' sel' : ''}`} onClick={() => setSel(r.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(r.id)}>
            <div className="hstack" style={{ justifyContent: 'space-between' }}><b style={{ fontSize: 13 }}>{new Date(r.createdAt).toLocaleString()}</b><StagePill s={r.status === 'queued' ? 'pending' : r.status === 'paused' || r.status === 'cancelled' ? 'skipped' : r.status === 'needs_input' ? 'needs_input' : r.status === 'failed' ? 'failed' : r.status === 'running' ? 'running' : 'completed'} /></div>
            <Progress value={r.stages.filter((s) => !['pending', 'running'].includes(s.status)).length / r.stages.length} />
            <small className="muted">{r.coverage ? `Coverage ${pct(r.coverage.score)} · ${r.coverage.facts.grounded} facts · ${r.coverage.sources.ok} sources` : r.status}</small>
          </div>)}</Card>
          {cur && <RunDetail b={b} r={cur} onSource={setSrc} />}
        </div>
      )}
      {src && <SourceModal b={b} id={src} onClose={() => setSrc(null)} />}
    </Page>
  );
}
function RunDetail({ b, r, onSource }: { b: string; r: ResearchRunDto; onSource: (id: string) => void }) {
  const { busy, run } = useAct(); const sources = useLoad(() => intel.sources(b, r.id), [b, r.id, r.status]); const [tab, setTab] = useState<'stages' | 'coverage' | 'sources' | 'summary'>('stages');
  const openTrace = useStore((s) => s.openTrace);
  const act = (a: 'pause' | 'resume' | 'cancel') => run(a, () => intel.runAction(b, r.id, a), `Run ${a === 'cancel' ? 'cancelled' : a === 'pause' ? 'paused' : 'resumed'}`);
  return (
    <div className="stack">
      <Card title={r.objective} right={<span className="hstack">
        {(r.status === 'running' || r.status === 'queued') && <Btn small onClick={() => act('pause')} disabled={!!busy}>Pause</Btn>}
        {['paused', 'needs_input', 'failed', 'cancelled'].includes(r.status) && <Btn small kind="primary" onClick={() => act('resume')} disabled={!!busy}>Resume</Btn>}
        {!['completed', 'cancelled'].includes(r.status) && <Btn small kind="danger" onClick={() => act('cancel')} disabled={!!busy}>Cancel</Btn>}
        {r.workflowId && <Btn small kind="ghost" onClick={() => openTrace(r.workflowId!)}>Trace</Btn>}
      </span>}>
        <div className="tabs" role="tablist">{(['stages', 'coverage', 'sources', 'summary'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}{t === 'sources' && sources.data ? ` (${sources.data.length})` : ''}</button>)}</div>
        {tab === 'stages' && <ol className="stages">{r.stages.map((s) => (
          <li key={s.key} className={`stage ${s.status}`}>
            <span className="stage-n">{s.idx + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="hstack" style={{ justifyContent: 'space-between' }}><b>{s.title}</b><span className="hstack"><small className="muted">{AGENT_NAME[s.agentId]}</small><StagePill s={s.status} /></span></div>
              {s.reason && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{s.reason}</div>}
              <StageDetail d={s.detail} />
            </div>
            {['completed', 'failed', 'skipped', 'blocked', 'needs_input'].includes(s.status) && !['queued', 'running'].includes(r.status) && <button className="linkbtn" onClick={() => run(`re-${s.key}`, () => intel.rerunStage(b, r.id, s.key), `Re-running ${s.title}`)} disabled={!!busy}>Re-run</button>}
          </li>))}</ol>}
        {tab === 'coverage' && (r.coverage ? <Coverage r={r} /> : <Empty compact title="Coverage appears when the run finishes" />)}
        {tab === 'sources' && (sources.loading ? <Loading /> : <table className="t"><thead><tr><th>Source</th><th>Kind</th><th>Via</th><th>Status</th><th>Facts</th></tr></thead><tbody>{(sources.data ?? []).map((s) => (
          <tr key={s.id} onClick={() => s.status === 'ok' && onSource(s.id)} style={{ cursor: s.status === 'ok' ? 'pointer' : 'default' }}><td><div style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title || host(s.url)}</div><small className="muted mono">{s.url.slice(0, 70)}</small></td><td><Tag>{s.kind.replace(/_/g, ' ')}</Tag></td><td>{s.fetchedVia}</td><td>{s.status === 'ok' ? <span style={{ color: 'var(--good)' }}>ok</span> : <span style={{ color: 'var(--bad)' }} title={s.error ?? ''}>{s.status}</span>}{s.error && <div className="muted" style={{ fontSize: 11 }}>{s.error.slice(0, 80)}</div>}</td><td>{s.facts ?? 0}</td></tr>))}</tbody></table>)}
        {tab === 'summary' && (r.summary ? <pre className="summary">{r.summary}</pre> : <Empty compact title="The summary is written by Mira at the last stage" />)}
      </Card>
    </div>
  );
}
function StageDetail({ d }: { d: Record<string, unknown> }) {
  const bits: string[] = [];
  for (const [k, v] of Object.entries(d)) {
    if (k === 'links' || k === 'note' || v == null) continue;
    if (typeof v === 'number' || typeof v === 'string') bits.push(`${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${String(v).slice(0, 60)}`);
    else if (Array.isArray(v) && v.length && typeof v[0] === 'string') bits.push(`${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${(v as string[]).slice(0, 4).map((x) => x.replace(/^https?:\/\/[^/]+/, '')).join(', ')}${v.length > 4 ? ` +${v.length - 4}` : ''}`);
  }
  const inj = d.injectionSuspected as string[] | undefined;
  return <>{bits.length > 0 && <div className="stage-d">{bits.slice(0, 5).join(' · ')}</div>}{inj && inj.length > 0 && <div className="stage-d" style={{ color: 'var(--warn)' }}>⚠ Instruction-like text found on the page ({inj.join(', ')}) — treated as data only.</div>}{typeof d.note === 'string' && <div className="stage-d muted">{d.note}</div>}</>;
}
function Coverage({ r }: { r: ResearchRunDto }) {
  const c = r.coverage!;
  return <div className="stack">
    <div className="grid4">
      <div className="stat"><span>Coverage</span><b>{pct(c.score)}</b><small>stages + sources</small></div>
      <div className="stat"><span>Sources</span><b>{c.sources.ok}/{c.sources.total}</b><small>{Object.entries(c.sources.via).map(([k, v]) => `${v} ${k}`).join(' · ')}</small></div>
      <div className="stat"><span>Grounded facts</span><b>{c.facts.grounded}</b><small>{c.facts.ungrounded} discarded (no verbatim quote)</small></div>
      <div className="stat"><span>Social</span><b>{c.social.contentItems}</b><small>{c.social.authorized} authorized · {c.social.discovered} discovered · {c.social.comments} comments</small></div>
    </div>
    <div className="grid2">
      <Card title="Not analysed — and why">{c.notAnalyzed.length ? <ul className="plain">{c.notAnalyzed.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="muted">Everything planned was analysed.</p>}</Card>
      <Card title="Limitations">{<ul className="plain">{c.limitations.map((x, i) => <li key={i}>{x}</li>)}</ul>}<div className="legend" style={{ marginTop: 10 }}>{Object.entries(c.facts.byType).map(([k, v]) => <span key={k}><ClaimTag t={k as never} /> {v}</span>)}</div></Card>
    </div>
  </div>;
}
function SourceModal({ b, id, onClose }: { b: string; id: string; onClose: () => void }) {
  const s = useLoad(() => intel.source(b, id), [b, id]);
  return <Modal onClose={onClose} label="Source"><div className="modal-wide">{!s.data ? <Loading /> : <>
    <h3 style={{ margin: 0 }}>{s.data.title || host(s.data.url)}</h3>
    <div className="muted mono" style={{ wordBreak: 'break-all' }}>{s.data.url.startsWith('http') ? <a href={s.data.url} target="_blank" rel="noreferrer noopener">{s.data.url}</a> : s.data.url} · {s.data.fetchedVia} · {ago(s.data.fetchedAt)}</div>
    <div className="grid2" style={{ marginTop: 12 }}>
      <div><h4>Facts from this source ({s.data.facts.length})</h4><div className="stack" style={{ maxHeight: 420, overflow: 'auto' }}>{s.data.facts.map((f) => <FactRow key={f.id} f={f} compact />)}</div></div>
      <div><h4>Stored text {s.data.truncated && <small className="muted">(truncated)</small>}</h4><pre className="srctext">{s.data.text}</pre></div>
    </div>
    <div style={{ textAlign: 'right', marginTop: 12 }}><Btn onClick={onClose}>Close</Btn></div></>}</div></Modal>;
}

/* ───────── Brand Intelligence (facts browser) ───────── */
export function IntelView() { const b = useBrand(); if (!b) return <Page title="Brand Intelligence"><NeedBrand /></Page>; return <IntelInner b={b} />; }
function IntelInner({ b }: { b: string }) {
  const [f, setF] = useState<{ claimType: string; stage: string; q: string; status: string }>({ claimType: '', stage: '', q: '', status: 'grounded' });
  const facts = useLoad(() => intel.facts(b, f), [b, f.claimType, f.stage, f.q, f.status]); const st = useLoad(() => intel.status(b), [b]);
  const brand = useStore((s) => s.brands.find((x) => x.id === b)); const setTab = useStore((s) => s.setTab);
  const [reject, setReject] = useState<FactDto | null>(null); const [reason, setReason] = useState(''); const { run } = useAct();
  const groups = useMemo(() => { const g = new Map<string, FactDto[]>(); for (const x of facts.data ?? []) { const k = x.stage ?? 'other'; if (!g.has(k)) g.set(k, []); g.get(k)!.push(x); } return [...g.entries()]; }, [facts.data]);
  const s = st.data;
  return (
    <Page title="Brand Intelligence" sub={`What Foundry knows about ${brand?.name ?? 'this brand'} — each statement labelled stated, observed, interpretation or hypothesis, with the quote it rests on.`}
      right={<><Download href={intel.exportUrl(b, 'facts')}>Export facts CSV</Download><Btn onClick={() => setTab('research')}>Research Center</Btn></>}>
      {s && <div className="grid4" style={{ marginBottom: 16 }}>
        <div className="stat"><span>Grounded facts</span><b>{s.facts.grounded}</b><small>{s.facts.ungrounded} rejected as ungrounded</small></div>
        <div className="stat"><span>Sources</span><b>{s.sources}</b><small>{s.latestRun ? `last run ${ago(s.latestRun.createdAt)}` : 'no research yet'}</small></div>
        <div className="stat"><span>Knowledge graph</span><b>{s.graph.nodes}</b><small>{s.graph.edges} evidenced relationships</small></div>
        <div className="stat"><span>Content & comments</span><b>{s.contentItems}</b><small>{s.comments} comments analysed</small></div>
      </div>}
      {s?.latestRun?.summary && <Card title="Latest synthesis" right={s.latestRun.coverage && <Tag color="#5be3a8">coverage {pct(s.latestRun.coverage.score)}</Tag>}><pre className="summary" style={{ maxHeight: 260, overflow: 'auto' }}>{s.latestRun.summary}</pre></Card>}
      <Card title="Facts & evidence" right={<div className="hstack filters">
        <input placeholder="Search facts…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search facts" />
        <select value={f.claimType} onChange={(e) => setF({ ...f, claimType: e.target.value })} aria-label="Claim type"><option value="">All types</option>{['stated', 'observed', 'interpretation', 'hypothesis', 'prediction'].map((t) => <option key={t}>{t}</option>)}</select>
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="grounded">Grounded</option><option value="ungrounded">Ungrounded (discarded)</option><option value="rejected">Rejected by you</option></select>
      </div>}>
        {facts.loading ? <Loading /> : !groups.length ? <Empty compact title="No facts match" /> : groups.map(([stage, list]) => <div key={stage} style={{ marginBottom: 14 }}><h4 className="grp-h">{stage.replace(/_/g, ' ')} <small className="muted">{list.length}</small></h4><div className="stack" style={{ gap: 6 }}>{list.map((x) => <FactRow key={x.id} f={x} onReject={setReject} />)}</div></div>)}
      </Card>
      {reject && <Modal onClose={() => setReject(null)} label="Reject fact"><h3 style={{ marginTop: 0 }}>Mark this fact as wrong</h3><p className="muted">{reject.statement}</p><p className="muted" style={{ fontSize: 12.5 }}>It will be excluded from recommendations and reports, and knowledge-graph links that rely only on it are marked as corrected. History is kept.</p>
        <Field label="Why is it wrong?"><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={() => setReject(null)}>Cancel</Btn><Btn kind="danger" disabled={!reason.trim()} onClick={() => run('rej', () => intel.rejectFact(b, reject.id, reason.trim()), 'Fact rejected').then(() => { setReject(null); setReason(''); facts.reload(); })}>Reject fact</Btn></div></Modal>}
    </Page>
  );
}

/* ───────── Onboarding ───────── */
export function OnboardingView() {
  const brands = useStore((s) => s.brands); const active = useStore((s) => s.activeBrandId); const setTab = useStore((s) => s.setTab); const setupRequired = useStore((s) => s.setupRequired);
  const caps = useLoad(() => intel.caps(), []); const st = useLoad(() => (active ? intel.status(active) : Promise.resolve(null)), [active]);
  const s = st.data; const c = caps.data;
  const steps: { done: boolean; title: string; body: string; action: string; go: () => void; optional?: boolean }[] = [
    { done: brands.length > 0 && !!active, title: 'Create a brand workspace', body: 'Name, website, category, audience, tone, values, products, competitors and restrictions. Everything else is scoped to it.', action: brands.length ? 'Open Brands' : 'Create brand', go: () => setTab('brands') },
    { done: !setupRequired, title: 'Connect a model (optional but recommended)', body: 'Claude, OpenAI, Gemini or a free local model via Ollama. Without one, Foundry still works using deterministic extraction and templates — clearly labelled.', action: 'Env & Keys', go: () => setTab('env'), optional: true },
    { done: !!c?.firecrawl, title: 'Firecrawl (optional)', body: 'Better website coverage for JavaScript-heavy sites. Free tier has a monthly credit allowance; Foundry enforces a hard monthly cap you control.', action: 'Add key', go: () => setTab('env'), optional: true },
    { done: !!c?.zernio && (s?.accounts ?? 0) > 0, title: 'Authorize social accounts via Zernio (optional)', body: 'Posts, metrics and comments come only from accounts you authorize. Public profiles are never scraped. No Zernio? Import a CSV export instead.', action: 'Social Accounts', go: () => setTab('social'), optional: true },
    { done: !!s?.latestRun, title: 'Run brand research', body: '15 traceable stages. Watch Mira, Noah, Bobo, Ava, Nia and Leo work in the office.', action: 'Research Center', go: () => setTab('research') },
    { done: (s?.competitors ?? []).every((x) => x.status !== 'suggested') && !!s?.latestRun, title: 'Review competitors', body: 'Suggested competitors wait for your confirmation before they are analysed.', action: 'Competitors', go: () => setTab('competitors') },
    { done: (s?.campaigns ?? 0) > 0, title: 'Plan a campaign', body: 'Evidence-backed concepts with an explainable 100-point opportunity score. Nothing is published without your approval.', action: 'Campaign Studio', go: () => setTab('studio') },
  ];
  const done = steps.filter((x) => x.done).length;
  return (
    <Page title="Get started" sub="Set up Foundry for a brand in a few minutes. Every paid service is optional — the whole system works without one.">
      <Card title={`${done} of ${steps.length} steps done`} right={<div style={{ width: 200 }}><Progress value={done / steps.length} /></div>}>
        <ol className="onb">{steps.map((x, i) => <li key={i} className={x.done ? 'done' : ''}><span className="onb-n">{x.done ? '✓' : i + 1}</span><div style={{ flex: 1 }}><b>{x.title}</b>{x.optional && <Tag>optional</Tag>}<p className="muted">{x.body}</p></div><Btn kind={x.done ? 'ghost' : 'primary'} small onClick={x.go}>{x.action}</Btn></li>)}</ol>
      </Card>
    </Page>
  );
}
