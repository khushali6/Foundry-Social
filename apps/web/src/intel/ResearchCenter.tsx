import { useMemo, useState } from 'react';
import type { CoverageDimension, FactDto, ResearchRunDto, ResearchStageDto, SourceDto, StageStatus } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Drawer, Empty, Field, Loading, Progress, SearchInput, Section, Status, Tabs, Tag, dur, fmtDate, type Col } from '../ui';
import { I } from '../icons';
import { intel, type ResearchOptionsInput } from './api';
import { AGENT_NAME, ClaimTag, Conf, Evidence, HBars, NeedBrand, Page, PLATFORMS, STAGE_COLOR, STAGE_LABEL, host, num, pct, useAct, useBrand, useLoad } from './common';

/** The spec's ten research phases, each grouping one or more engine stages. */
const PHASES: { id: string; title: string; keys: string[] }[] = [
  { id: 'discovery', title: 'Brand discovery', keys: ['brand_profile'] }, { id: 'official', title: 'Official sources', keys: ['official_website', 'products'] },
  { id: 'market', title: 'Market research', keys: ['market', 'trends'] }, { id: 'competitors', title: 'Competitors', keys: ['competitor_identification', 'competitor_analysis'] },
  { id: 'accounts', title: 'Social accounts', keys: ['social_discovery'] }, { id: 'content', title: 'Content collection', keys: ['social_ingestion'] },
  { id: 'video', title: 'Video processing', keys: ['content_analysis'] }, { id: 'audience', title: 'Audience analysis', keys: ['comment_analysis', 'audience'] },
  { id: 'graph', title: 'Knowledge graph', keys: ['knowledge_graph'] }, { id: 'synthesis', title: 'Final synthesis', keys: ['opportunities', 'synthesis'] },
];
function phaseStatus(ss: ResearchStageDto[]): StageStatus {
  const st = ss.map((s) => s.status);
  if (st.includes('running')) return 'running'; if (st.includes('failed')) return 'failed'; if (st.includes('needs_input')) return 'needs_input'; if (st.includes('blocked')) return 'blocked';
  if (st.every((x) => x === 'pending')) return 'pending'; if (st.every((x) => x === 'skipped')) return 'skipped'; if (st.some((x) => x === 'pending')) return 'running'; return 'completed';
}
const t = (iso: string | null) => (iso ? Date.parse(iso) : null);
function runMs(r: ResearchRunDto) { const s = t(r.startedAt ?? r.createdAt); if (!s) return null; const e = t(r.endedAt) ?? (['running', 'queued'].includes(r.status) ? Date.now() : null); return e ? e - s : null; }
function phaseMs(ss: ResearchStageDto[]) { const st = ss.map((s) => t(s.startedAt)).filter((x): x is number => x !== null); if (!st.length) return null; const en = ss.map((s) => t(s.endedAt)).filter((x): x is number => x !== null); const end = ss.some((s) => s.status === 'running') || !en.length ? Date.now() : Math.max(...en); return end - Math.min(...st); }
const VERDICT = { sufficient: { label: 'Sufficient evidence', color: '#304801', kind: 'ok' as const }, partial: { label: 'Partial evidence', color: '#8a5a00', kind: 'warn' as const }, insufficient: { label: 'Insufficient evidence', color: '#c4320a', kind: 'bad' as const } };
const STATE_COLOR: Record<CoverageDimension['state'], string> = { good: '#304801', partial: '#8a5a00', poor: '#c4320a', na: '#6d6868' };

export function ResearchView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Research Center" sub="Investigate brands, discover their market context and build evidence-backed intelligence."><NeedBrand what="research" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const brands = useStore((s) => s.brands); const brand = brands.find((x) => x.id === b);
  const runs = useLoad(() => intel.runs(b), [b]); const caps = useLoad(() => intel.caps(), []); const st = useLoad(() => intel.status(b), [b]);
  const [sel, setSel] = useState<string | null>(null); const list = runs.data ?? []; const cur = list.find((r) => r.id === sel) ?? list[0] ?? null;
  const active = list.some((r) => ['queued', 'running'].includes(r.status));
  return (
    <Page title="Research Center" sub="Investigate brands, discover their market context and build evidence-backed intelligence."
      right={<><select aria-label="Brand" value={b} onChange={(e) => void useStore.getState().setActiveBrand(e.target.value || null)} style={{ width: 'auto', minWidth: 160 }}>{brands.filter((x) => x.status === 'active').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <Btn kind="primary" icon="play" disabled={active} onClick={() => { document.getElementById('research-form')?.scrollIntoView({ behavior: 'smooth' }); document.getElementById('rc-objective')?.focus(); }}>{active ? 'Run in progress' : 'Run research'}</Btn></>}>
      <CommandForm b={b} brandName={brand?.name ?? ''} caps={caps.data} accounts={st.data?.accounts ?? 0} active={active} onStarted={(r) => { setSel(r.id); runs.reload(); }} />
      {runs.loading && !runs.data ? <Loading /> : !list.length ? <Section title="Research runs"><Card><Empty title="No research runs yet">Start by selecting a brand and a research objective above. Foundry will collect sources, extract evidence-backed facts and tell you exactly what it could not analyse.</Empty></Card></Section> : <>
        {cur && <Execution b={b} run={cur} reload={runs.reload} />}
        <Section title="Run history" sub="Select a run to inspect its results.">
          <DataTable label="Research runs" rows={list} rowKey={(r) => r.id} selectedKey={cur?.id} onRow={(r) => setSel(r.id)} pageSize={8} cols={historyCols(brand?.name ?? '')} />
        </Section>
        {cur && <Result key={cur.id} b={b} run={cur} rev={rev} reload={runs.reload} />}
      </>}
    </Page>
  );
}

/* ───────── command form ───────── */
function CommandForm({ b, brandName, caps, accounts, active, onStarted }: { b: string; brandName: string; caps: Awaited<ReturnType<typeof intel.caps>> | null; accounts: number; active: boolean; onStarted: (r: ResearchRunDto) => void }) {
  const { busy, run } = useAct(); const [adv, setAdv] = useState(false);
  const [f, setF] = useState({ objective: '', geography: '', dateFrom: '', dateTo: '', competitors: '', depth: 'standard' as 'quick' | 'standard' | 'deep', platforms: [] as string[], web: true, search: true, social: true, phases: new Set(PHASES.map((p) => p.id)) });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const depthNote = { quick: 'About 40% of the usual page and search budget. Good for a first look.', standard: 'The default page and search budget. Balanced coverage.', deep: 'Double the page and search budget. Slower, uses more credits if Firecrawl is connected.' }[f.depth];
  const dateBad = f.dateFrom && f.dateTo && f.dateFrom > f.dateTo;
  const submit = () => {
    const all = f.phases.size === PHASES.length; const stages = all ? undefined : [...PHASES.filter((p) => f.phases.has(p.id)).flatMap((p) => p.keys), 'brand_profile', 'synthesis'];
    const o: ResearchOptionsInput = { objective: f.objective || undefined, geography: f.geography || null, dateFrom: f.dateFrom || null, dateTo: f.dateTo || null, platforms: f.platforms, depth: f.depth, sources: { web: f.web, search: f.search, social: f.social },
      competitors: f.competitors.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean), stages };
    void run('start', () => intel.startRun(b, o), 'Research started — follow it in the office or below').then((r) => r && onStarted(r));
  };
  const src: { k: 'web' | 'search' | 'social' | null; name: string; ok: boolean; note: string }[] = [
    { k: 'web', name: 'Brand website', ok: true, note: caps?.firecrawl ? 'Firecrawl (JavaScript rendering)' : 'Direct fetch · robots.txt respected' },
    { k: 'search', name: 'Web search', ok: true, note: 'Market and trend pages' },
    { k: 'social', name: 'Social accounts', ok: !!caps?.zernio && accounts > 0, note: !caps?.zernio ? 'Zernio not connected — public profiles are never scraped' : accounts ? `${accounts} authorized account(s)` : 'No account linked to this brand' },
    { k: null, name: 'Video processing', ok: !!caps?.ffmpeg, note: caps?.ffmpeg ? 'FFmpeg available' : 'FFmpeg not installed' },
    { k: null, name: 'AI model', ok: !!caps?.model, note: caps?.model ? 'Connected' : 'Not connected — deterministic extraction only' },
  ];
  return (
    <Card className="" ><form id="research-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="card-h"><h3>New research</h3><div><span className="muted" style={{ fontSize: 13 }}>for <b style={{ color: 'var(--hi)' }}>{brandName}</b></span></div></div>
      <div className="fgrid">
        <div className="span-8"><Field label="Research objective" hint="Optional. Leave blank for a full brand, market, competitor, social and audience investigation."><textarea id="rc-objective" rows={2} value={f.objective} onChange={(e) => set('objective', e.target.value)} placeholder={`e.g. Understand how ${brandName || 'the brand'} is positioned against its competitors with younger audiences`} /></Field></div>
        <div className="span-4"><Field label="Geography" hint="Used for market and trend research."><input value={f.geography} onChange={(e) => set('geography', e.target.value)} placeholder="e.g. United Kingdom" /></Field></div>
        <div className="span-3"><Field label="From"><input type="date" value={f.dateFrom} onChange={(e) => set('dateFrom', e.target.value)} /></Field></div>
        <div className="span-3"><Field label="To" hint={dateBad ? 'Must be after the start date.' : 'Limits social posts and trend year.'}><input type="date" value={f.dateTo} onChange={(e) => set('dateTo', e.target.value)} aria-invalid={!!dateBad} /></Field></div>
        <div className="span-6"><Field label="Competitors to include" hint="One per line or comma-separated. Add a website in brackets: Rival (rival.com)"><textarea rows={2} value={f.competitors} onChange={(e) => set('competitors', e.target.value)} /></Field></div>
        <div className="span-6"><div className="field"><span>Platforms</span><div className="pills" role="group" aria-label="Platforms">{PLATFORMS.map((p) => <label key={p} className={`pillcheck${f.platforms.includes(p) ? ' on' : ''}`}><input type="checkbox" checked={f.platforms.includes(p)} onChange={(e) => set('platforms', e.target.checked ? [...f.platforms, p] : f.platforms.filter((x) => x !== p))} />{p}</label>)}</div><small>None selected means every authorized platform.</small></div></div>
        <div className="span-6"><div className="field"><span>Research depth</span><div className="segmented" role="radiogroup" aria-label="Research depth" style={{ alignSelf: 'flex-start' }}>{(['quick', 'standard', 'deep'] as const).map((d) => <button type="button" key={d} role="radio" aria-checked={f.depth === d} className={f.depth === d ? 'on' : ''} onClick={() => set('depth', d)}>{d}</button>)}</div><small>{depthNote}</small></div></div>
      </div>
      <div className="field" style={{ marginTop: 20 }}><span>Available sources</span>
        <div className="srcgrid">{src.map((x) => <div key={x.name} className="srcrow"><Status color={x.ok ? 'var(--teal)' : 'var(--text-3)'}>{x.name}</Status><span className="muted">{x.note}</span>
          {x.k ? <label className="hstack nowrap" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={f[x.k]} onChange={(e) => set(x.k!, e.target.checked)} disabled={!x.ok && x.k === 'social'} aria-label={`Use ${x.name}`} />Use</label> : <span />}</div>)}</div></div>
      <details className="adv" open={adv} onToggle={(e) => setAdv((e.target as HTMLDetailsElement).open)}><summary>Advanced settings</summary>
        <div className="field" style={{ marginTop: 12 }}><span>Phases to run</span><div className="pills">{PHASES.map((p) => <label key={p.id} className={`pillcheck${f.phases.has(p.id) ? ' on' : ''}`}><input type="checkbox" checked={f.phases.has(p.id)} onChange={(e) => { const n = new Set(f.phases); if (e.target.checked) n.add(p.id); else n.delete(p.id); set('phases', n); }} />{p.title}</label>)}</div><small>Unchecked phases are skipped and recorded as “not selected”. The brand profile and final synthesis always run.</small></div>
        <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>Monthly Firecrawl credits, Zernio requests and per-run page limits are hard caps managed in <button type="button" className="linkbtn" onClick={() => useStore.getState().setTab('settings')}>Settings → Budgets</button>.</p></details>
      {!caps?.model && <Banner kind="warn">No AI model is connected. This run will extract facts with a deterministic sentence selector and will not generate concept ideas. Results are grounded but less precise.</Banner>}
      <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 16 }}>{active && <span className="muted" style={{ fontSize: 13 }}>A run is already in progress for this brand.</span>}<Btn kind="primary" type="submit" icon="play" disabled={busy === 'start' || active || !!dateBad}>{busy === 'start' ? 'Starting…' : 'Run research'}</Btn></div>
    </form></Card>
  );
}

/* ───────── execution timeline ───────── */
function Execution({ b, run, reload }: { b: string; run: ResearchRunDto; reload: () => void }) {
  const { busy, run: act } = useAct(); const [open, setOpen] = useState<string | null>(null); const openTrace = useStore((s) => s.openTrace);
  const done = run.stages.filter((s) => !['pending', 'running'].includes(s.status)).length; const ms = runMs(run);
  const call = (a: 'pause' | 'resume' | 'cancel') => act(a, () => intel.runAction(b, run.id, a), a === 'cancel' ? 'Run cancelled' : a === 'pause' ? 'Run paused' : 'Run resumed').then(reload);
  const live = ['queued', 'running'].includes(run.status);
  return (
    <Section title="Execution" sub={`${done} of ${run.stages.length} stages finished${ms ? ` · ${dur(ms)}${live ? ' elapsed' : ''}` : ''}`}
      right={<>{live && <Btn small disabled={!!busy} onClick={() => void call('pause')} icon="pause">Pause</Btn>}{['paused', 'needs_input', 'failed', 'cancelled'].includes(run.status) && <Btn small kind="primary" disabled={!!busy} onClick={() => void call('resume')} icon="play">Resume</Btn>}
        {!['completed', 'cancelled'].includes(run.status) && <Btn small kind="danger" disabled={!!busy} onClick={() => void call('cancel')}>Cancel</Btn>}{run.workflowId && <Btn small kind="ghost" onClick={() => openTrace(run.workflowId!)}>Trace</Btn>}</>}>
      <Card>
        <div style={{ marginBottom: 16 }}><Progress value={done / run.stages.length} /></div>
        <ol className="timeline">{PHASES.map((ph, i) => {
          const ss = run.stages.filter((s) => ph.keys.includes(s.key)); const s = phaseStatus(ss); const doneN = ss.filter((x) => !['pending', 'running'].includes(x.status)).length; const reason = ss.find((x) => x.reason && x.status !== 'completed')?.reason; const pm = phaseMs(ss);
          return <li key={ph.id} className={`tl-item ${s}`}><span className="tl-dot">{s === 'completed' ? <I n="check" size={14} /> : i + 1}</span>
            <div><div className="tl-t">{ph.title}</div><div className="tl-d">{ss.map((x) => x.title).join(' · ')}{ss.length > 1 ? ` — ${doneN}/${ss.length} done` : ''}{reason && <span style={{ color: s === 'failed' ? 'var(--red)' : 'var(--text-3)' }}> · {reason}</span>}</div>
              {open === ph.id && <div className="stack sm" style={{ marginTop: 8 }}>{ss.map((x) => <StageDetail key={x.key} s={x} />)}</div>}
              <button className="linkbtn" style={{ fontSize: 12.5 }} onClick={() => setOpen(open === ph.id ? null : ph.id)}>{open === ph.id ? 'Hide details' : 'Details'}</button></div>
            <div style={{ textAlign: 'right' }}><Status color={STAGE_COLOR[s]} live={s === 'running'}>{STAGE_LABEL[s]}</Status><div className="tl-m">{pm !== null ? dur(pm) : '—'}</div></div></li>; })}</ol>
      </Card>
    </Section>
  );
}
function StageDetail({ s }: { s: ResearchStageDto }) {
  const bits = Object.entries(s.detail).filter(([k, v]) => !['links', 'note', 'injectionSuspected', 'sourceId'].includes(k) && v != null && (typeof v === 'number' || typeof v === 'string' || (Array.isArray(v) && v.length && typeof v[0] === 'string'))).slice(0, 6);
  const inj = s.detail.injectionSuspected as string[] | undefined;
  return <div className="stagebox"><div className="hstack" style={{ justifyContent: 'space-between' }}><b style={{ fontSize: 13.5 }}>{s.title}</b><span className="hstack"><span className="dim" style={{ fontSize: 12 }}>{AGENT_NAME[s.agentId]}</span><Status color={STAGE_COLOR[s.status]}>{STAGE_LABEL[s.status]}</Status></span></div>
    {s.reason && <div className="muted" style={{ fontSize: 13 }}>{s.reason}</div>}
    {bits.length > 0 && <dl className="kv" style={{ marginTop: 6, fontSize: 12.5 }}>{bits.flatMap(([k, v]) => [<dt key={`k${k}`}>{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt>, <dd key={`v${k}`} className="mono">{Array.isArray(v) ? (v as string[]).slice(0, 4).join(', ') + (v.length > 4 ? ` +${v.length - 4}` : '') : String(v).slice(0, 80)}</dd>])}</dl>}
    {inj && inj.length > 0 && <div style={{ color: 'var(--amber)', fontSize: 12.5, marginTop: 6 }}>Instruction-like text was found on the page ({inj.join(', ')}). It was treated as data and ignored.</div>}</div>;
}

/* ───────── history ───────── */
function historyCols(brandName: string): Col<ResearchRunDto>[] {
  return [
    { key: 'id', header: 'Run', mono: true, render: (r) => r.id.replace('run_', '#'), sort: (a, c) => a.id.localeCompare(c.id) },
    { key: 'brand', header: 'Brand', render: () => brandName },
    { key: 'start', header: 'Started', render: (r) => fmtDate(r.startedAt ?? r.createdAt), sort: (a, c) => a.createdAt.localeCompare(c.createdAt) },
    { key: 'status', header: 'Status', render: (r) => { const v = r.coverage?.verdict; return <span className="hstack" style={{ gap: 8 }}><Status color={runColor(r.status)} live={r.status === 'running'}>{r.status.replace('_', ' ')}</Status>{r.status === 'completed' && v && v !== 'sufficient' && <Tag color={VERDICT[v].color}>{VERDICT[v].label}</Tag>}</span>; } },
    { key: 'sources', header: 'Sources', num: true, render: (r) => r.coverage ? r.coverage.sources.ok : '—', sort: (a, c) => (a.coverage?.sources.ok ?? -1) - (c.coverage?.sources.ok ?? -1) },
    { key: 'facts', header: 'Facts', num: true, render: (r) => r.coverage ? r.coverage.facts.grounded : '—', sort: (a, c) => (a.coverage?.facts.grounded ?? -1) - (c.coverage?.facts.grounded ?? -1) },
    { key: 'cov', header: 'Coverage', num: true, render: (r) => r.coverage ? pct(r.coverage.score) : '—', sort: (a, c) => (a.coverage?.score ?? -1) - (c.coverage?.score ?? -1) },
    { key: 'dur', header: 'Duration', num: true, mono: true, render: (r) => { const m = runMs(r); return m ? dur(m) : '—'; } },
  ];
}
const runColor = (s: string) => ({ completed: '#304801', running: '#505cf9', queued: '#505cf9', needs_input: '#8a5a00', failed: '#c4320a', paused: '#6d6868', cancelled: '#6d6868' } as Record<string, string>)[s] ?? '#6d6868';

/* ───────── result workspace ───────── */
type Tab = 'summary' | 'stages' | 'sources' | 'facts' | 'social' | 'audience' | 'limits' | 'trace';
function Result({ b, run, rev, reload }: { b: string; run: ResearchRunDto; rev: number; reload: () => void }) {
  const [tab, setTab] = useState<Tab>('summary'); const [src, setSrc] = useState<string | null>(null); const [fact, setFact] = useState<FactDto | null>(null);
  const sources = useLoad(() => intel.sources(b, run.id), [b, run.id, rev]); const c = run.coverage;
  return (
    <Section title={`Results · ${run.id.replace('run_', '#')}`} sub={run.objective}>
      <Tabs label="Research results" value={tab} onChange={setTab} tabs={[{ id: 'summary', label: 'Summary' }, { id: 'stages', label: 'Stages', count: run.stages.length }, { id: 'sources', label: 'Sources', count: sources.data?.length ?? '' }, { id: 'facts', label: 'Grounded facts', count: c?.facts.grounded ?? '' },
        { id: 'social', label: 'Social content' }, { id: 'audience', label: 'Audience insights' }, { id: 'limits', label: 'Limitations' }, { id: 'trace', label: 'Trace' }]} />
      {tab === 'summary' && <Summary run={run} />}
      {tab === 'stages' && <StagesTab b={b} run={run} reload={reload} />}
      {tab === 'sources' && (sources.loading && !sources.data ? <Loading /> : <SourcesTab rows={sources.data ?? []} onOpen={setSrc} />)}
      {tab === 'facts' && <FactsTab b={b} run={run} rev={rev} onOpen={setFact} />}
      {tab === 'social' && <SocialTab b={b} />}
      {tab === 'audience' && <AudienceTab b={b} />}
      {tab === 'limits' && <Limits run={run} />}
      {tab === 'trace' && <TraceTab run={run} />}
      {src && <SourceDrawer b={b} id={src} onClose={() => setSrc(null)} />}
      {fact && <FactDrawer b={b} f={fact} onClose={() => setFact(null)} onOpenSource={(id) => { setFact(null); setSrc(id); }} onRejected={() => { setFact(null); reload(); }} />}
    </Section>
  );
}

function Summary({ run }: { run: ResearchRunDto }) {
  const c = run.coverage; const ms = runMs(run);
  if (!c) return <Card><Empty compact title="Results appear when the run finishes">{['queued', 'running'].includes(run.status) ? 'This run is still working. The summary, coverage and warnings are generated at the final stage.' : 'This run did not reach the synthesis stage.'}</Empty></Card>;
  const v = VERDICT[c.verdict];
  return <div className="stack lg">
    <Banner kind={v.kind}><div><b>{v.label}.</b> Execution {run.status}{ms ? ` in ${dur(ms)}` : ''}, evidence coverage <b>{pct(c.score)}</b>. {c.verdict === 'insufficient' ? 'The workflow finished but did not collect usable evidence — a completed run is not a successful one.' : c.verdict === 'partial' ? 'Some areas are well covered; see the limitations before relying on this profile.' : 'The evidence behind this profile is broad and verified.'}</div></Banner>
    {c.warnings.length > 0 && <div className="stack sm">{c.warnings.map((w, i) => <Banner key={i} kind="warn">{w}</Banner>)}</div>}
    <Card title="Quality of this research" right={<span className="dim" style={{ fontSize: 12.5 }}>Five independent measures</span>}>
      <div className="dims">{c.dimensions.map((d) => <div key={d.key} className="dim-row"><div><b>{d.label}</b><div className="muted" style={{ fontSize: 13 }}>{d.detail}</div></div><div className="hstack nowrap" style={{ gap: 12, minWidth: 190 }}><div className="bar" style={{ flex: 1 }}><i style={{ width: `${(d.value ?? 0) * 100}%`, background: STATE_COLOR[d.state] }} /></div><Tag color={STATE_COLOR[d.state]}>{d.state === 'na' ? 'n/a' : d.value !== null && d.key !== 'facts' ? pct(d.value) : d.state}</Tag></div></div>)}</div>
    </Card>
    <div className="grid2">
      <Card title="Grounded facts by type">{Object.keys(c.facts.byType).length ? <HBars rows={Object.entries(c.facts.byType).map(([k, n]) => ({ label: k, value: n }))} fmt={(n) => String(n)} /> : <p className="muted">No grounded facts yet.</p>}<p className="dim" style={{ fontSize: 12.5, marginTop: 12 }}>{c.facts.ungrounded} candidate fact(s) were discarded because their quote could not be found in the source.</p></Card>
      <Card title="Social data used"><dl className="kv"><dt>Authorized accounts</dt><dd>{c.social.authorized}</dd><dt>Discovered, not analysed</dt><dd>{c.social.discovered}</dd><dt>Posts ingested</dt><dd>{num(c.social.contentItems)}</dd><dt>Comments analysed</dt><dd>{num(c.social.comments)}</dd><dt>Videos analysed</dt><dd>{c.social.videosAnalyzed}</dd></dl></Card>
    </div>
    {run.summary && <Card title="Synthesis"><pre className="summary">{run.summary}</pre></Card>}
  </div>;
}

function StagesTab({ b, run, reload }: { b: string; run: ResearchRunDto; reload: () => void }) {
  const { busy, run: act } = useAct(); const idle = !['queued', 'running'].includes(run.status);
  return <DataTable label="Stages" rows={run.stages} rowKey={(s) => s.key} pageSize={20} cols={[
    { key: 'n', header: '#', render: (s) => s.idx + 1, num: true, width: 48 }, { key: 'title', header: 'Stage', render: (s) => <div><b style={{ fontWeight: 500 }}>{s.title}</b>{s.reason && <div className="muted" style={{ fontSize: 12.5 }}>{s.reason}</div>}</div> },
    { key: 'agent', header: 'Agent', render: (s) => AGENT_NAME[s.agentId] }, { key: 'status', header: 'Status', render: (s) => <Status color={STAGE_COLOR[s.status]} live={s.status === 'running'}>{STAGE_LABEL[s.status]}</Status> },
    { key: 'dur', header: 'Duration', num: true, mono: true, render: (s) => { const a = t(s.startedAt); const e = t(s.endedAt); return a && e ? dur(e - a) : '—'; } },
    { key: 'act', header: '', render: (s) => idle && ['completed', 'failed', 'skipped', 'blocked', 'needs_input'].includes(s.status) ? <button className="linkbtn" disabled={!!busy} onClick={() => void act(s.key, () => intel.rerunStage(b, run.id, s.key), `Re-running ${s.title}`).then(reload)}>Re-run</button> : null }]} />;
}

function SourcesTab({ rows, onOpen }: { rows: SourceDto[]; onOpen: (id: string) => void }) {
  return <DataTable label="Sources" rows={rows} rowKey={(r) => r.id} pageSize={12} onRow={(r) => r.status === 'ok' && onOpen(r.id)} empty={<span className="muted">No sources were fetched in this run.</span>} initialSort={{ key: 'facts', dir: -1 }} cols={[
    { key: 'src', header: 'Source', sort: (a, c) => (a.title ?? a.url).localeCompare(c.title ?? c.url), render: (s) => <div style={{ maxWidth: 420 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title || host(s.url)}</div><div className="mono dim" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.url}</div></div> },
    { key: 'kind', header: 'Kind', sort: (a, c) => a.kind.localeCompare(c.kind), render: (s) => <Tag>{s.kind.replace(/_/g, ' ')}</Tag> }, { key: 'via', header: 'Via', render: (s) => s.fetchedVia },
    { key: 'status', header: 'Status', render: (s) => s.status === 'ok' ? <Status color="var(--teal)">Fetched</Status> : <span title={s.error ?? ''}><Status color="var(--red)">{s.status}</Status><div className="dim" style={{ fontSize: 12, maxWidth: 220 }}>{s.error?.slice(0, 70)}</div></span> },
    { key: 'chars', header: 'Characters', num: true, sort: (a, c) => a.chars - c.chars, render: (s) => s.chars.toLocaleString() }, { key: 'facts', header: 'Facts', num: true, sort: (a, c) => (a.facts ?? 0) - (c.facts ?? 0), render: (s) => s.facts ?? 0 }]} />;
}

function FactsTab({ b, run, rev, onOpen }: { b: string; run: ResearchRunDto; rev: number; onOpen: (f: FactDto) => void }) {
  const [q, setQ] = useState(''); const [type, setType] = useState(''); const [status, setStatus] = useState('grounded');
  const facts = useLoad(() => intel.facts(b, { runId: run.id, q: q || undefined, claimType: type || undefined, status }), [b, run.id, q, type, status, rev]);
  return <><div className="toolbar"><SearchInput value={q} onChange={setQ} placeholder="Search facts…" label="Search facts" />
    <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Claim type"><option value="">All claim types</option>{['stated', 'observed', 'interpretation', 'hypothesis', 'prediction'].map((x) => <option key={x}>{x}</option>)}</select>
    <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="grounded">Grounded</option><option value="ungrounded">Discarded (no matching quote)</option><option value="rejected">Rejected by you</option></select><span className="spacer" /><a className="btn small" href={intel.exportUrl(b, 'facts')} download>Export CSV</a></div>
    {facts.loading && !facts.data ? <Loading /> : <DataTable label="Facts" rows={facts.data ?? []} rowKey={(f) => f.id} onRow={onOpen} pageSize={12} empty={<span className="muted">No facts match. {run.coverage?.facts.grounded === 0 ? 'This run collected no grounded facts.' : ''}</span>} cols={[
      { key: 'st', header: 'Statement', sort: (a, c) => a.statement.localeCompare(c.statement), render: (f) => <div style={{ maxWidth: 560 }}>{f.statement}</div> }, { key: 'type', header: 'Type', sort: (a, c) => a.claimType.localeCompare(c.claimType), render: (f) => <ClaimTag t={f.claimType} /> },
      { key: 'stage', header: 'Stage', render: (f) => <span className="muted">{f.stage?.replace(/_/g, ' ')}</span>, sort: (a, c) => (a.stage ?? '').localeCompare(c.stage ?? '') }, { key: 'conf', header: 'Confidence', sort: (a, c) => a.confidence - c.confidence, render: (f) => <Conf v={f.confidence} w={50} /> },
      { key: 'q', header: 'Quotes', num: true, render: (f) => f.evidence.filter((e) => e.grounded).length }]} />}</>;
}

function SocialTab({ b }: { b: string }) {
  const setTab = useStore((s) => s.setTab); const items = useLoad(() => intel.content(b, { pageSize: 8, sort: 'date' }), [b]);
  if (items.loading && !items.data) return <Loading />;
  if (!items.data?.total) return <Card><Empty title="No social content was collected" action={<Btn kind="primary" onClick={() => setTab('social')}>Connect an account</Btn>} secondary={<Btn onClick={() => setTab('library')}>Import a CSV</Btn>}>Foundry reads posts only from accounts you authorize through Zernio, or from a CSV export of your own posts. Public profiles are never scraped.</Empty></Card>;
  return <><DataTable label="Latest content" rows={items.data.items} rowKey={(i) => i.id} pageSize={8} cols={[
    { key: 'd', header: 'Published', render: (i) => i.publishedAt?.slice(0, 10) ?? '—' }, { key: 'p', header: 'Platform', render: (i) => i.platform }, { key: 'k', header: 'Format', render: (i) => i.kind.replace('_', ' ') },
    { key: 'c', header: 'Caption', render: (i) => <div style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.caption}</div> }, { key: 'v', header: 'Views', num: true, render: (i) => num(i.metrics.views) }, { key: 'i', header: 'Index', num: true, render: (i) => i.normalized.engagementIndex ? `${i.normalized.engagementIndex.toFixed(2)}×` : '—' }]} />
    <div style={{ marginTop: 12 }}><Btn onClick={() => setTab('library')}>Open Content Library ({items.data.total})</Btn></div></>;
}

function AudienceTab({ b }: { b: string }) {
  const setTab = useStore((s) => s.setTab); const ins = useLoad(() => intel.audience(b), [b]); const cm = useLoad(() => intel.commentSummary(b), [b]);
  if (ins.loading && !ins.data) return <Loading />;
  if (!(ins.data ?? []).length) return <Card><Empty title="No audience insights yet" action={<Btn onClick={() => setTab('audience')}>Open Audience</Btn>}>Insights appear when comments or performance data exist. They are aggregate, carry a sample size and are never invented.</Empty></Card>;
  return <div className="grid2"><Card title="Insights"><div>{(ins.data ?? []).slice(0, 10).map((i) => <div key={i.id} className="fact"><div className="hstack nowrap" style={{ alignItems: 'flex-start', gap: 10 }}><ClaimTag t={i.claimType} /><div style={{ flex: 1 }} className="fact-s">{i.statement}{i.sampleSize ? <span className="dim"> · n={i.sampleSize}</span> : null}</div></div></div>)}</div></Card>
    <Card title="Comment themes" right={<Btn small onClick={() => setTab('audience')}>Open Audience</Btn>}>{cm.data?.themes.length ? <HBars rows={cm.data.themes.slice(0, 8).map((x) => ({ label: x.theme, value: x.count, sub: `${x.questions} questions · ${x.objections} objections` }))} fmt={(n) => String(n)} /> : <p className="muted">No comments analysed.</p>}</Card></div>;
}

function Limits({ run }: { run: ResearchRunDto }) {
  const c = run.coverage; if (!c) return <Card><Empty compact title="Limitations are listed when the run finishes" /></Card>;
  return <div className="grid2"><Card title="Not analysed, and why">{c.notAnalyzed.length ? <ul className="plain">{c.notAnalyzed.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="muted">Everything planned was analysed.</p>}</Card>
    <Card title="Limitations of this method"><ul className="plain">{c.limitations.map((x, i) => <li key={i}>{x}</li>)}</ul></Card></div>;
}

function TraceTab({ run }: { run: ResearchRunDto }) {
  const openTrace = useStore((s) => s.openTrace); const tr = useLoad(() => (run.workflowId ? api.trace(run.workflowId) : Promise.resolve(null)), [run.id]);
  if (tr.loading && !tr.data) return <Loading />;
  const spans = (tr.data?.spans ?? []).filter((s) => s.kind === 'task' || s.kind === 'model_call');
  if (!spans.length) return <Card><Empty compact title="No trace spans were recorded" /></Card>;
  return <><DataTable label="Trace spans" rows={spans} rowKey={(s) => s.id} pageSize={15} cols={[{ key: 'k', header: 'Kind', render: (s) => <Tag>{s.kind.replace('_', ' ')}</Tag> }, { key: 'n', header: 'Span', render: (s) => s.name }, { key: 'a', header: 'Agent', render: (s) => (s.agentId ? AGENT_NAME[s.agentId] ?? s.agentId : '—') },
    { key: 's', header: 'Status', render: (s) => <Status color={s.status === 'ok' ? 'var(--teal)' : s.status === 'error' ? 'var(--red)' : 'var(--cyan)'}>{s.status}</Status> }, { key: 'd', header: 'Duration', num: true, mono: true, render: (s) => (s.durationMs != null ? dur(s.durationMs) : '—') }]} />
    <div style={{ marginTop: 12 }}><Btn onClick={() => run.workflowId && openTrace(run.workflowId)}>Open in Trace Explorer</Btn></div></>;
}

/* ───────── drawers ───────── */
export function SourceDrawer({ b, id, onClose }: { b: string; id: string; onClose: () => void }) {
  const s = useLoad(() => intel.source(b, id), [b, id]); const d = s.data;
  const excerpts = useMemo(() => (d ? d.facts.flatMap((f) => f.evidence.filter((e) => e.sourceId === id && e.grounded).map((e) => e.excerpt)) : []), [d, id]);
  const marked = useMemo(() => {
    if (!d) return null; const text = d.text; const spans: [number, number][] = [];
    for (const ex of excerpts) { const i = text.toLowerCase().indexOf(ex.toLowerCase()); if (i >= 0) spans.push([i, i + ex.length]); }
    spans.sort((a, c) => a[0] - c[0]); const out: React.ReactNode[] = []; let at = 0;
    for (const [a, e] of spans) { if (a < at) continue; out.push(text.slice(at, a)); out.push(<mark key={a}>{text.slice(a, e)}</mark>); at = e; } out.push(text.slice(at)); return out;
  }, [d, excerpts]);
  return <Drawer wide title={d?.title || (d ? host(d.url) : 'Source')} sub={d && <span className="mono">{d.url}</span>} onClose={onClose} footer={d?.url.startsWith('http') ? <a className="btn" href={d.url} target="_blank" rel="noreferrer noopener">Open original ↗</a> : undefined}>
    {!d ? <Loading /> : <div className="stack lg"><dl className="kv"><dt>Retrieved via</dt><dd>{d.fetchedVia}</dd><dt>Fetched</dt><dd>{fmtDate(d.fetchedAt)}</dd><dt>Stored text</dt><dd>{d.chars.toLocaleString()} characters{d.truncated ? ' (shown truncated)' : ''}</dd></dl>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Facts quoted from this source ({d.facts.length})</h4>{d.facts.length ? <div>{d.facts.map((f) => <div className="fact" key={f.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><ClaimTag t={f.claimType} /><span className="fact-s">{f.statement}</span></div></div>)}</div> : <p className="muted">No grounded facts were extracted from this page.</p>}</div>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Original content <span className="dim" style={{ fontWeight: 400 }}>· highlighted passages are quoted as evidence</span></h4><pre className="srctext" style={{ maxHeight: 'none' }}>{marked}</pre></div></div>}
  </Drawer>;
}
export function FactDrawer({ b, f, onClose, onOpenSource, onRejected }: { b: string; f: FactDto; onClose: () => void; onOpenSource: (id: string) => void; onRejected: () => void }) {
  const { run } = useAct(); const [reason, setReason] = useState(''); const [rej, setRej] = useState(false);
  return <Drawer title="Fact" sub={<span><ClaimTag t={f.claimType} /> · {f.stage?.replace(/_/g, ' ')} · {f.method.startsWith('model:') ? 'model-extracted' : f.method.replace(/_/g, ' ')}</span>} onClose={onClose}>
    <div className="stack lg"><p style={{ fontSize: 16, lineHeight: 1.55 }}>{f.statement}</p><dl className="kv"><dt>Confidence</dt><dd><Conf v={f.confidence} /></dd><dt>Status</dt><dd>{f.status}</dd><dt>Subject</dt><dd>{f.subject}</dd></dl>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Evidence</h4><Evidence ev={f.evidence} max={6} /><div className="hstack" style={{ marginTop: 10 }}>{[...new Set(f.evidence.map((e) => e.sourceId))].map((sid) => <Btn small key={sid} onClick={() => onOpenSource(sid)}>View source: {host(f.evidence.find((e) => e.sourceId === sid)!.sourceUrl)}</Btn>)}</div></div>
      {f.status === 'grounded' && (rej ? <div className="stack sm"><Field label="Why is it wrong? (kept in the audit history)"><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><div className="hstack"><Btn kind="danger" disabled={!reason.trim()} onClick={() => void run('rej', () => intel.rejectFact(b, f.id, reason.trim()), 'Fact rejected').then(onRejected)}>Reject fact</Btn><Btn kind="ghost" onClick={() => setRej(false)}>Cancel</Btn></div></div> : <div><Btn kind="ghost" onClick={() => setRej(true)}>Mark as wrong…</Btn></div>)}</div>
  </Drawer>;
}
