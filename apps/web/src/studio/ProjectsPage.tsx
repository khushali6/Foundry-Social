import { useEffect, useState } from 'react';
import type { AssetDto, ConceptDto2, CreativeProjectDto, CritiqueIssue, EvidenceRef, ProjectStatus } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, KeyFigures, Loading, Status, Tag, ago, askText, ask, money } from '../ui';
import { AGENT_NAME, NeedBrand, Page, useAct, useBrand, useLoad } from '../intel/common';
import { BriefForm } from './BriefForm';
import { studio, type PlanItem } from './api';

const FLOW: { key: ProjectStatus; label: string }[] = [
  { key: 'gathering', label: 'Evidence' }, { key: 'ideating', label: 'Ideas' }, { key: 'scripting', label: 'Script' }, { key: 'critiquing', label: 'Critique' },
  { key: 'awaiting_approval', label: 'Your approval' }, { key: 'producing', label: 'Production' }, { key: 'qa', label: 'QA' }, { key: 'completed', label: 'Report' },
];
const STATUS_COLOR: Record<ProjectStatus, string> = {
  queued: 'var(--dim)', gathering: 'var(--cyan)', ideating: 'var(--cyan)', scripting: 'var(--cyan)', critiquing: 'var(--cyan)', awaiting_approval: 'var(--amber)',
  producing: 'var(--cyan)', qa: 'var(--cyan)', completed: 'var(--teal)', failed: 'var(--red)', cancelled: 'var(--dim)', rejected: 'var(--dim)',
};
const STATUS_LABEL: Record<ProjectStatus, string> = {
  queued: 'Queued', gathering: 'Gathering evidence', ideating: 'Ideating', scripting: 'Writing script', critiquing: 'In critique', awaiting_approval: 'Needs your approval',
  producing: 'Producing', qa: 'Checking quality', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', rejected: 'Rejected',
};
const LIVE = new Set<ProjectStatus>(['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'producing', 'qa']);
const SEV: Record<CritiqueIssue['severity'], string> = { blocker: '#f07878', major: '#e3b45f', minor: '#8a99ab' };
const KIND_LABEL: Record<EvidenceRef['kind'], string> = { fact: 'Fact', trend: 'Trend', theme: 'Comment theme', competitor: 'Competitor', learning: 'Learning' };

export function ProjectsView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Projects" sub="Brief → research → ideas → script → critique → your approval → production → report."><NeedBrand what="creative projects" /></Page>; }

function Inner({ b }: { b: string }) {
  const sel = useStore((s) => s.selectedProject); const open = useStore((s) => s.openProject);
  const list = useLoad(() => studio.projects(b), [b]);
  const [creating, setCreating] = useState(false);
  const rows = list.data ?? [];
  useEffect(() => { if (sel && list.data && !list.data.some((p) => p.id === sel)) list.reload(); }, [sel, list.data]); // a just-created project
  const current = rows.find((p) => p.id === sel) ?? null;
  return (
    <Page title="Projects" sub="Each project goes brief → evidence → original concepts → a timed script → up to 3 critique rounds → your approval → production → QA → report. Nothing paid is generated before you approve."
      right={<Btn kind="primary" onClick={() => { setCreating(true); open(null); }}>New project</Btn>}>
      {list.error && !list.data && <Banner kind="bad">{list.error}</Banner>}
      <div className="grid2 g-wide" style={{ gridTemplateColumns: 'minmax(220px, 300px) minmax(0, 1fr)' }}>
        <Card title="Projects" flush>
          {list.loading && !list.data ? <Loading /> : !rows.length ? <div style={{ padding: 16 }}><Empty compact title="No projects yet">Start one with a short brief.</Empty></div> :
            <div className="plist" role="list">{rows.map((p) => (
              <button key={p.id} role="listitem" className={p.id === sel ? 'on' : ''} onClick={() => { setCreating(false); open(p.id); }}>
                <b style={{ fontWeight: 600 }}>{p.title}</b>
                <span className="hstack" style={{ gap: 8 }}><Status color={statusColor(p)} live={LIVE.has(p.status)}>{statusText(p)}</Status></span>
                <small>{p.request.platform} · {p.request.deliverables.join(', ')} · {ago(p.createdAt)}</small>
              </button>))}</div>}
        </Card>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {creating || (!current && !rows.length && !list.loading) ? <Card title="New creative project"><BriefForm brandId={b} onCreated={(p) => { setCreating(false); list.reload(); open(p.id); }} onCancel={rows.length ? () => setCreating(false) : undefined} /></Card>
            : current ? <Detail b={b} p={current} reload={list.reload} />
            : <Card><Empty title="Pick a project" action={<Btn kind="primary" onClick={() => setCreating(true)}>New project</Btn>}>Select a project on the left to see its evidence, concepts, script, critique and assets.</Empty></Card>}
        </div>
      </div>
    </Page>
  );
}

function Steps({ p }: { p: CreativeProjectDto }) {
  const idx = FLOW.findIndex((s) => s.key === p.status); const terminalBad = ['failed', 'cancelled', 'rejected'].includes(p.status);
  const reached = (i: number) => (p.status === 'completed' ? true : idx >= 0 ? i < idx : false);
  return <ol className="steps" aria-label="Project progress">{FLOW.map((s, i) => <li key={s.key} className={p.status === s.key && s.key !== 'completed' ? 'now' : reached(i) ? 'done' : ''}>{s.label}</li>)}
    {terminalBad && <li className="bad">{STATUS_LABEL[p.status]}</li>}</ol>;
}

/** "Completed" alone would overstate a run where keys were missing; say how much was actually produced. */
function statusText(p: CreativeProjectDto) {
  if (p.status !== 'completed' || !p.assets.length) return STATUS_LABEL[p.status];
  const ready = p.assets.filter((a) => a.status === 'ready').length;
  return ready === p.assets.length ? 'Completed' : ready === 0 ? 'Finished · nothing produced' : `Completed · ${ready}/${p.assets.length} assets`;
}
function statusColor(p: CreativeProjectDto) { return p.status === 'completed' && p.assets.length && !p.assets.every((a) => a.status === 'ready') ? 'var(--amber)' : STATUS_COLOR[p.status]; }

function Detail({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab);
  const live = LIVE.has(p.status);
  const selected = p.concepts.find((c) => c.status === 'selected') ?? null;
  const cancel = async () => { if (await ask('Cancel this project?\n\nRunning work stops. Nothing already produced is deleted.')) await run('cancel', () => studio.cancel(b, p.id), 'Project cancelled').then(reload); };
  return (
    <>
      <Card title={p.title} right={<span className="hstack" style={{ gap: 8 }}><Status color={statusColor(p)} live={live}>{statusText(p)}</Status>{(live || p.status === 'awaiting_approval') && <Btn small kind="ghost" onClick={() => void cancel()} disabled={busy === 'cancel'}>Cancel</Btn>}</span>}>
        <div className="stack" style={{ gap: 12 }}>
          <Steps p={p} />
          <p style={{ margin: 0 }}>{p.request.brief}</p>
          <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>
            <Tag>{p.request.platform}</Tag><Tag>{p.request.preset.replace(/_/g, ' ')}</Tag>{p.request.deliverables.map((d) => <Tag key={d}>{d}</Tag>)}
            {p.request.durationSec ? <Tag>{p.request.durationSec}s</Tag> : null}{p.request.goal ? <Tag>goal: {p.request.goal}</Tag> : null}
          </div>
          {p.error && <Banner kind="bad">{p.error}{/no_model|model/i.test(p.error) && <> · <a href="#" onClick={(e) => { e.preventDefault(); setTab('providers'); }}>Open Providers</a></>}</Banner>}
          {live && <small className="muted">Live — this page updates as the team works. Stage: {p.stage ?? '—'}.</small>}
        </div>
      </Card>
      {p.status === 'awaiting_approval' && <Approval b={b} p={p} reload={reload} />}
      {p.report && <Report p={p} />}
      {p.assets.length > 0 && <Assets assets={p.assets} />}
      {p.script && <Script p={p} />}
      {p.iterations.length > 0 && <Iterations p={p} />}
      {p.concepts.length > 0 && <Card title="Concepts" right={selected ? <small className="muted">Selected: {selected.title}</small> : undefined}>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>Scores are a transparent weighted sum of the lines shown (evidence 30%, novelty 20%, brand fit 25%, format fit 15%, safety 10%). They rank ideas against each other; they are not a prediction of reach or virality.</p>
        <div className="grid2">{p.concepts.map((c) => <Concept key={c.id} c={c} />)}</div>
      </Card>}
      <EvidenceCard p={p} />
    </>
  );
}

function Concept({ c }: { c: ConceptDto2 }) {
  return (
    <div className={`concept${c.status === 'selected' ? ' sel' : c.status === 'rejected' ? ' rej' : ''}`}>
      <div className="hstack" style={{ justifyContent: 'space-between', gap: 8 }}><h4>{c.title}</h4><b style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(c.score.total)}</b></div>
      <p className="hook">“{c.hook}”</p>
      <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}><Tag>{c.archetype.replace(/_/g, ' ')}</Tag><Tag>{c.tone}</Tag>{c.status === 'selected' && <Tag color="#5fc9b8">selected</Tag>}{c.status === 'rejected' && <Tag color="#8a99ab">rejected</Tag>}</div>
      <small className="muted">{c.angle}</small>
      <div className="stack" style={{ gap: 4 }}>{c.score.lines.map((l) => <div key={l.key} className="scoreline" title={l.why}><span>{l.label}</span><span className="bar"><i style={{ width: `${Math.round(l.value * 100)}%` }} /></span><span>{Math.round(l.value * 100)}</span></div>)}</div>
      {c.novelty.closest && c.novelty.similarity >= 0.05 && <small className="muted">Closest earlier idea: “{c.novelty.closest}” ({Math.round(c.novelty.similarity * 100)}% overlap)</small>}
      {c.rejectReason && <small style={{ color: 'var(--amber)' }}>Rejected: {c.rejectReason}</small>}
      {c.evidence.length > 0 && <small className="muted">Cites {c.evidence.map((e) => e.label).slice(0, 3).join(' · ')}{c.evidence.length > 3 ? ` +${c.evidence.length - 3}` : ''}</small>}
    </div>
  );
}

function Script({ p }: { p: CreativeProjectDto }) {
  const s = p.script!; const target = p.request.durationSec;
  const off = target ? Math.abs(s.estSpeechSec - target) / target : 0;
  return (
    <Card title={`Script · iteration ${s.iteration}`} right={target ? <Tag color={off <= 0.1 ? '#5fc9b8' : '#e3b45f'}>{s.estSpeechSec.toFixed(1)}s spoken / {target}s target</Tag> : undefined}>
      <div style={{ overflowX: 'auto' }}><table className="beats"><thead><tr><th>Time</th><th>Visual</th><th>Voiceover</th><th>On screen</th></tr></thead>
        <tbody>{s.beats.map((x, i) => <tr key={i}><td className="t">{x.t0}–{x.t1}s</td><td>{x.visual}</td><td>{x.voiceover || <span className="dim">—</span>}</td><td>{x.onScreen || <span className="dim">—</span>}</td></tr>)}</tbody></table></div>
      <div className="stack" style={{ gap: 6, marginTop: 12 }}>
        <div><b style={{ fontWeight: 600 }}>Caption</b><p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{s.caption}</p></div>
        {s.hashtags.length > 0 && <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{s.hashtags.map((h) => <Tag key={h}>{h.startsWith('#') ? h : `#${h}`}</Tag>)}</div>}
        {s.cta && <small className="muted">CTA: {s.cta}</small>}
        <small className="muted">{s.wordCount} spoken words · image prompt: {s.imagePrompt || '—'}</small>
      </div>
    </Card>
  );
}

function Issues({ issues }: { issues: CritiqueIssue[] }) {
  if (!issues.length) return <small className="muted">No issues raised.</small>;
  return <div>{issues.map((x, i) => <div key={i} className="issue"><Tag color={SEV[x.severity]}>{x.severity}</Tag><span><b>{x.area}</b> — {x.detail}{x.fix && <span className="muted"> Fix: {x.fix}</span>} <small className="dim">({x.source === 'rule' ? 'rule check' : AGENT_NAME.ava})</small></span></div>)}</div>;
}

function Iterations({ p }: { p: CreativeProjectDto }) {
  return (
    <Card title={`Critique rounds (${p.iterations.length} of max 3)`}>
      <div className="stack" style={{ gap: 14 }}>{p.iterations.map((it) => (
        <div key={it.n} className="stack" style={{ gap: 6 }}>
          <div className="hstack" style={{ gap: 8 }}><b style={{ fontWeight: 600 }}>Round {it.n}</b><Tag color={it.verdict === 'approve' ? '#5fc9b8' : '#e3b45f'}>{it.verdict === 'approve' ? 'passed' : 'revise'}</Tag><small className="muted">{ago(it.createdAt)}</small></div>
          <small className="muted">Why this round: {it.reason}</small>
          <Issues issues={it.issues} />
        </div>))}</div>
    </Card>
  );
}

function Approval({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct();
  const plan = useLoad<PlanItem[]>(() => studio.plan(b, p.id), [b, p.id, p.updatedAt]);
  const unresolved = (p.iterations.at(-1)?.issues ?? []).filter((x) => x.severity !== 'minor');
  const alternatives = p.concepts.filter((c) => c.status === 'candidate');
  const [alt, setAlt] = useState('');
  const missing = [...new Set((plan.data ?? []).flatMap((x) => x.missing.map((m) => m.envKey)))];
  const decide = (d: 'approve' | 'reject' | 'request_changes', comment?: string, conceptId?: string) => run(d, () => studio.decide(b, p.id, d, comment, conceptId), d === 'approve' ? 'Approved — production started' : d === 'reject' ? 'Project rejected' : 'Sent back for changes').then(reload);
  const changes = async () => { const c = await askText('What should change?\n\ne.g. “Make the hook about the 2-minute routine, drop the discount line.” Mira revises the script and Ava reviews it again.'); if (c?.trim()) await decide('request_changes', c.trim()); };
  const switchTo = async () => { const c = p.concepts.find((x) => x.id === alt); if (c && await ask(`Switch to “${c.title}”?\n\nMira writes a new script for it and Ava reviews it again before it comes back to you.`)) await decide('request_changes', `Switch to concept: ${c.title}`, c.id); };
  return (
    <Card title="Approve production" right={<Tag color="#e3b45f">waiting for you</Tag>}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>Approving starts image / video / audio generation with the providers below. Each paid call happens once per slot, even if a job retries.</p>
        {plan.loading && !plan.data ? <Loading /> : <table className="beats"><thead><tr><th>Deliverable</th><th>Provider</th><th>Est. cost</th></tr></thead><tbody>
          {(plan.data ?? []).map((x) => <tr key={x.slot}><td>{x.slot}</td><td>{x.provider ? x.provider.label : <span style={{ color: 'var(--amber)' }}>Skipped — {x.reason}</span>}</td><td>{x.provider?.estCostUsd ?? '—'}</td></tr>)}</tbody></table>}
        {missing.length > 0 && <Banner kind="warn">Missing keys: <b>{missing.join(', ')}</b>. Those deliverables will be marked “missing key” rather than faked. Add keys in Settings → Integrations, then approve.</Banner>}
        {unresolved.length > 0 && <div><b style={{ fontWeight: 600 }}>Unresolved after {p.iterations.length} round(s)</b><Issues issues={unresolved} /></div>}
        <div className="hstack" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Btn kind="primary" onClick={() => void decide('approve')} disabled={!!busy}>{busy === 'approve' ? 'Approving…' : 'Approve & produce'}</Btn>
          <Btn onClick={() => void changes()} disabled={!!busy || p.iterations.length >= 3} title={p.iterations.length >= 3 ? 'The 3-iteration limit is reached — approve, switch concept or reject' : undefined}>Request changes</Btn>
          <Btn kind="danger" onClick={() => void decide('reject')} disabled={!!busy}>Reject</Btn>
        </div>
        {alternatives.length > 0 && p.iterations.length < 3 && <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select value={alt} onChange={(e) => setAlt(e.target.value)} aria-label="Alternative concept" style={{ maxWidth: 360 }}><option value="">Switch to another concept…</option>{alternatives.map((c) => <option key={c.id} value={c.id}>{c.title} ({Math.round(c.score.total)})</option>)}</select>
          <Btn onClick={() => void switchTo()} disabled={!alt || !!busy}>Switch</Btn></div>}
      </div>
    </Card>
  );
}

function Assets({ assets }: { assets: AssetDto[] }) {
  const color: Record<AssetDto['status'], string> = { pending: 'var(--dim)', generating: 'var(--cyan)', ready: 'var(--teal)', failed: 'var(--red)', missing_key: 'var(--amber)', skipped: 'var(--dim)' };
  return (
    <Card title="Assets">
      <div className="assetgrid">{assets.map((a) => (
        <div key={a.id} className="asset">
          <div className="media">{a.url ? (a.kind === 'image' ? <img src={a.url} alt={`${String(a.meta.slot ?? a.kind)} asset`} loading="lazy" /> : a.kind === 'video' ? <video src={a.url} controls preload="metadata" /> : <audio src={a.url} controls preload="metadata" style={{ width: '90%' }} />)
            : <small className="muted" style={{ padding: 12, textAlign: 'center' }}>{a.status === 'missing_key' ? 'Not generated — missing API key' : a.status === 'failed' ? 'Generation failed' : a.status === 'generating' ? 'Generating…' : a.status}</small>}</div>
          <div className="meta">
            <span className="hstack" style={{ justifyContent: 'space-between' }}><b style={{ fontWeight: 600 }}>{String(a.meta.slot ?? a.kind)}</b><Status color={color[a.status]} live={a.status === 'generating'}>{a.status.replace('_', ' ')}</Status></span>
            <span className="muted">{[a.provider, a.model].filter(Boolean).join(' · ') || '—'}{a.width ? ` · ${a.width}×${a.height}` : ''}{a.durationSec ? ` · ${a.durationSec.toFixed(1)}s` : ''}</span>
            {a.error && <span style={{ color: a.status === 'missing_key' ? 'var(--amber)' : 'var(--red)' }}>{a.error}</span>}
            {a.qa && <span>{a.qa.checks.map((c) => <span key={c.label} title={c.detail} style={{ marginRight: 8, color: c.ok ? 'var(--teal)' : 'var(--red)' }}>{c.ok ? '✓' : '✗'} {c.label}</span>)}</span>}
            {a.url && <a href={a.url} target="_blank" rel="noreferrer noopener">Open file</a>}
          </div>
        </div>))}</div>
    </Card>
  );
}

function Report({ p }: { p: CreativeProjectDto }) {
  const r = p.report!;
  return (
    <Card title="Report">
      <div className="stack" style={{ gap: 12 }}>
        <p style={{ margin: 0 }}>{r.summary}</p>
        <KeyFigures items={[{ label: 'Assets ready', value: `${r.assets.filter((a) => a.status === 'ready').length}/${r.assets.length}` }, { label: 'Critique rounds', value: r.iterations.length }, { label: 'Model calls', value: r.modelCalls }, { label: 'Model cost', value: money(r.costUsd) }]} />
        {r.missingKeys.length > 0 && <Banner kind="warn">Not produced for lack of keys: {r.missingKeys.join(', ')}</Banner>}
        {r.assets.some((a) => a.url) && <div className="hstack" style={{ flexWrap: 'wrap', gap: 8 }}>{r.assets.filter((a) => a.url).map((a) => <a key={a.id} className="btn" href={a.url!} target="_blank" rel="noreferrer noopener">{a.kind} file</a>)}</div>}
        <small className="muted">{r.performanceNote}</small>
        <small className="dim">Generated {ago(r.generatedAt)}</small>
      </div>
    </Card>
  );
}

function EvidenceCard({ p }: { p: CreativeProjectDto }) {
  const pack = p.evidencePack; if (!pack) return null;
  return (
    <Card title={`Evidence used (${pack.evidence.length})`}>
      {pack.evidence.length ? <div className="stack" style={{ gap: 6 }}>{pack.evidence.map((e) => (
        <div key={e.id} className="hstack" style={{ gap: 8, alignItems: 'baseline' }}><Tag>{KIND_LABEL[e.kind] ?? e.kind}</Tag><span>{e.label}</span>{e.url && <a href={e.url} target="_blank" rel="noreferrer noopener" className="muted" style={{ fontSize: 12 }}>source</a>}</div>))}</div>
        : <Banner kind="warn">No grounded evidence for this brand yet — concepts are marked with low evidence scores. Run research first for stronger, cited ideas.</Banner>}
      {pack.gaps.length > 0 && <div style={{ marginTop: 12 }}><b style={{ fontWeight: 600 }}>Gaps</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{pack.gaps.map((g) => <li key={g.key}><span>{g.label}</span>{g.detail && <small className="muted"> — {g.detail}</small>}</li>)}</ul></div>}
    </Card>
  );
}
