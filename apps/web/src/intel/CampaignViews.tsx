import { useMemo, useState } from 'react';
import type { CampaignDto, ConceptDto, DraftDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Loading, Modal, PageHeader, Tag, ago } from '../ui';
import { intel } from './api';
import { ClaimTag, Download, HBars, NeedBrand, PLATFORMS, num, useAct, useBrand, useLoad } from './common';

function Page({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) { return <div className="view"><div className="view-inner"><PageHeader title={title} sub={sub} right={right} />{children}</div></div>; }
const withBrand = (title: string, C: (p: { b: string }) => JSX.Element) => function V() { const b = useBrand(); return b ? <C b={b} /> : <Page title={title}><NeedBrand /></Page>; };
const WLABEL: Record<string, string> = { brandFit: 'Brand fit', audienceResonance: 'Audience resonance', evidenceStrength: 'Evidence strength', culturalRelevance: 'Cultural relevance', distinctiveness: 'Distinctiveness', feasibility: 'Feasibility', brandSafety: 'Brand safety' };
const FORMATS = ['short_video', 'video', 'image', 'carousel', 'meme', 'ugc', 'story', 'text'];

/* ───────── Campaign Studio ───────── */
export const StudioView = withBrand('Campaign Studio', ({ b }) => {
  const list = useLoad(() => intel.campaigns(b), [b]); const [sel, setSel] = useState<string | null>(null); const [create, setCreate] = useState<{ name: string; objective: string; platforms: string[] } | null>(null); const { busy, run } = useAct();
  const cur = (list.data ?? []).find((c) => c.id === sel) ?? list.data?.[0];
  return (
    <Page title="Campaign Studio" sub="Concepts built on evidence, ranked by an explainable 100-point opportunity score. The score prioritises — it never promises reach or virality." right={<Btn kind="primary" onClick={() => setCreate({ name: '', objective: '', platforms: ['instagram'] })}>＋ New campaign</Btn>}>
      {list.loading ? <Loading /> : !(list.data ?? []).length ? <Card><Empty title="No campaigns yet" action={<Btn kind="primary" onClick={() => setCreate({ name: '', objective: '', platforms: ['instagram'] })}>Plan a campaign</Btn>}>Give it a name and an objective; Bobo proposes at least three distinct concepts and Ava reviews them.</Empty></Card> : (
        <div className="split">
          <Card title="Campaigns">{(list.data ?? []).map((c) => <div key={c.id} className={`list-item${cur?.id === c.id ? ' sel' : ''}`} onClick={() => setSel(c.id)} role="button" tabIndex={0}><b>{c.name}</b><small className="muted">{c.status.replace(/_/g, ' ')} · {c.concepts.length} concepts · {ago(c.createdAt)}</small></div>)}</Card>
          {cur && <CampaignDetail b={b} c={cur} reload={list.reload} />}
        </div>)}
      {create && <Modal onClose={() => setCreate(null)} label="New campaign"><h3 style={{ marginTop: 0 }}>New campaign</h3>
        <Field label="Name"><input value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} placeholder="e.g. Do Nothing Day" /></Field>
        <Field label="Objective"><textarea rows={3} value={create.objective} onChange={(e) => setCreate({ ...create, objective: e.target.value })} placeholder="What should this campaign achieve, for whom?" /></Field>
        <Field label="Platforms"><div className="hstack" style={{ flexWrap: 'wrap' }}>{PLATFORMS.map((p) => <label key={p} className="hstack" style={{ gap: 4, fontSize: 12.5 }}><input type="checkbox" checked={create.platforms.includes(p)} onChange={(e) => setCreate({ ...create, platforms: e.target.checked ? [...create.platforms, p] : create.platforms.filter((x) => x !== p) })} />{p}</label>)}</div></Field>
        <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={() => setCreate(null)}>Cancel</Btn><Btn kind="primary" disabled={!create.name.trim() || create.objective.trim().length < 3 || !!busy} onClick={() => run('c', () => intel.createCampaign(b, { name: create.name.trim(), objective: create.objective.trim(), brief: { platforms: create.platforms } }), 'Campaign created').then((c) => { setCreate(null); if (c) setSel(c.id); list.reload(); })}>Create</Btn></div></Modal>}
    </Page>
  );
});
function CampaignDetail({ b, c, reload }: { b: string; c: CampaignDto; reload: () => void }) {
  const { busy, run } = useAct(); const [w, setW] = useState<Record<string, number> | null>(null); const [manual, setManual] = useState(false); const setTab = useStore((s) => s.setTab);
  const wsum = w ? Object.values(w).reduce((a, x) => a + x, 0) : 100;
  return <div className="stack">
    <Card title={c.name} right={<span className="hstack"><Btn small kind="primary" disabled={busy === 'gen'} onClick={() => run('gen', () => intel.generate(b, c.id), 'Concepts proposed and scored').then(reload)}>{busy === 'gen' ? 'Bobo is thinking…' : '✦ Generate concepts'}</Btn><Btn small onClick={() => setManual(true)}>＋ Add concept</Btn><Btn small onClick={() => setW({ ...c.weights })}>Weights</Btn><Btn small kind="ghost" onClick={() => setTab('production')}>Production →</Btn></span>}>
      <p className="muted" style={{ marginTop: 0 }}>{c.objective}</p>
      {!c.concepts.length ? <Empty compact title="No concepts yet" /> : <div className="stack">{c.concepts.map((k, i) => <ConceptCard key={k.id} b={b} k={k} rank={i + 1} onChange={reload} />)}</div>}
    </Card>
    {w && <Modal onClose={() => setW(null)} label="Score weights"><h3 style={{ marginTop: 0 }}>Opportunity score weights</h3><p className="muted">Must add up to 100. Concepts are re-scored immediately.</p>
      {Object.keys(WLABEL).map((k) => <div key={k} className="wrow"><span>{WLABEL[k]}</span><input type="range" min={0} max={60} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} /><b>{w[k]}</b></div>)}
      <p style={{ color: wsum === 100 ? 'var(--good)' : 'var(--bad)' }}>Total {wsum}/100</p>
      <div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn onClick={() => setW(null)}>Cancel</Btn><Btn kind="primary" disabled={wsum !== 100} onClick={() => run('w', () => intel.setWeights(b, c.id, w), 'Weights saved — concepts re-scored').then(() => { setW(null); reload(); })}>Save</Btn></div></Modal>}
    {manual && <ManualConcept b={b} c={c} onClose={() => { setManual(false); reload(); }} />}
  </div>;
}
function ConceptCard({ b, k, rank, onChange }: { b: string; k: ConceptDto; rank: number; onChange: () => void }) {
  const { busy, run } = useAct(); const [open, setOpen] = useState(rank === 1); const setTab = useStore((s) => s.setTab);
  const s = k.score;
  return <div className={`concept ${k.status}`}>
    <div className="hstack" style={{ alignItems: 'flex-start', gap: 14 }}>
      <div className={`score-ring ${s.total >= 70 ? 'hi' : s.total >= 50 ? 'mid' : 'lo'}`} title={s.caveat}><b>{Math.round(s.total)}</b><small>/100</small></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="hstack" style={{ justifyContent: 'space-between' }}><b style={{ fontSize: 15 }}>{k.title}</b><span className="hstack"><Tag>{k.format.replace('_', ' ')}</Tag>{k.platforms.map((p) => <Tag key={p}>{p}</Tag>)}<Tag color={k.status === 'approved' ? '#5be3a8' : k.status === 'rejected' ? '#94a3b8' : '#ffc15e'}>{k.status}</Tag></span></div>
        <p style={{ margin: '6px 0' }}>{k.idea}</p>
        {k.hook && <p className="muted" style={{ margin: 0 }}>Hook: “{k.hook}”</p>}
        <small className="muted">confidence {s.confidence} · evidence coverage {Math.round(s.coverage * 100)}% · {k.method.startsWith('model:') ? `by ${k.author}` : k.method}</small>
        {k.risks.length > 0 && <div className="risks">{k.risks.map((r, i) => <div key={i}>⚠ {r}</div>)}</div>}
      </div>
    </div>
    <div className="hstack" style={{ marginTop: 10, justifyContent: 'space-between' }}>
      <button className="linkbtn" onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : 'Why this score?'}</button>
      <span className="hstack">
        {k.status === 'proposed' && <><Btn small kind="primary" disabled={!!busy} onClick={() => run('a', () => intel.decideConcept(b, k.id, 'approved'), 'Concept approved').then(onChange)}>Approve</Btn><Btn small kind="ghost" disabled={!!busy} onClick={() => run('r', () => intel.decideConcept(b, k.id, 'rejected'), 'Concept rejected').then(onChange)}>Reject</Btn></>}
        {k.status === 'approved' && <Btn small kind="primary" disabled={busy === 'p'} onClick={() => run('p', () => intel.produce(b, k.id), 'Drafts ready for review').then(() => setTab('production'))}>{busy === 'p' ? 'Nia is drafting…' : 'Produce drafts'}</Btn>}
      </span>
    </div>
    {open && <div className="breakdown">
      {s.components.map((x) => <div key={x.key} className="bd-row"><div className="bd-h"><span>{x.label}</span><b>{x.points.toFixed(1)}<small>/{x.weight}</small></b></div><div className="bar"><i style={{ width: `${x.value * 100}%`, background: x.value >= 0.7 ? 'var(--good)' : x.value >= 0.4 ? 'var(--warn)' : 'var(--bad)' }} /></div><small className="muted">{x.explanation}</small>{x.signals.length > 0 && <div className="signals">{x.signals.map((sg, i) => <span key={i}>{sg}</span>)}</div>}</div>)}
      {k.rationale && <p className="muted"><b>Rationale:</b> {k.rationale}</p>}
      {k.evidence.length > 0 && <div><b style={{ fontSize: 12.5 }}>Evidence cited</b><ul className="plain">{k.evidence.map((e) => <li key={e.id}>{e.label}</li>)}</ul></div>}
      <p className="muted" style={{ fontSize: 12 }}>{s.caveat}</p>
    </div>}
  </div>;
}
function ManualConcept({ b, c, onClose }: { b: string; c: CampaignDto; onClose: () => void }) {
  const [d, setD] = useState({ title: '', idea: '', hook: '', format: 'short_video', platforms: ((c.brief.platforms as string[]) ?? ['instagram']) }); const { run } = useAct();
  const facts = useLoad(() => intel.facts(b, { status: 'grounded' }), [b]); const [ids, setIds] = useState<string[]>([]);
  return <Modal onClose={onClose} label="Add concept"><div className="modal-wide"><h3 style={{ marginTop: 0 }}>Add your own concept</h3><p className="muted">It is scored with the same transparent rubric as generated concepts. Cite evidence to raise evidence strength.</p>
    <div className="grid2"><Field label="Title"><input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></Field><Field label="Format"><select value={d.format} onChange={(e) => setD({ ...d, format: e.target.value })}>{FORMATS.map((f) => <option key={f}>{f}</option>)}</select></Field></div>
    <Field label="Idea"><textarea rows={3} value={d.idea} onChange={(e) => setD({ ...d, idea: e.target.value })} /></Field><Field label="Hook"><input value={d.hook} onChange={(e) => setD({ ...d, hook: e.target.value })} /></Field>
    <Field label={`Evidence (${ids.length} selected)`}><div className="pick">{(facts.data ?? []).filter((f) => f.claimType !== 'hypothesis').slice(0, 80).map((f) => <label key={f.id}><input type="checkbox" checked={ids.includes(f.id)} onChange={(e) => setIds(e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id))} /><ClaimTag t={f.claimType} /> {f.statement}</label>)}</div></Field>
    <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={d.title.length < 2 || d.idea.length < 5} onClick={() => run('m', () => intel.addConcept(b, c.id, { ...d, hook: d.hook || null, factIds: ids }), 'Concept added and scored').then(onClose)}>Add & score</Btn></div></div></Modal>;
}

/* ───────── Content Production ───────── */
export const ProductionView = withBrand('Content Production', ({ b }) => {
  const camps = useLoad(() => intel.campaigns(b), [b]); const [cid, setCid] = useState<string>(''); const drafts = useLoad(() => intel.drafts(b, cid || undefined), [b, cid]);
  const [edit, setEdit] = useState<DraftDto | null>(null); const [sched, setSched] = useState<DraftDto | null>(null);
  return (
    <Page title="Content Production" sub="Nia drafts platform-native copy, Bobo writes an alternative, and Ava's QA checks platform limits, restrictions, claims and safety. Only drafts that pass can be scheduled."
      right={<select value={cid} onChange={(e) => setCid(e.target.value)} aria-label="Campaign" className="sel"><option value="">All campaigns</option>{(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}>
      {drafts.loading ? <Loading /> : !(drafts.data ?? []).length ? <Card><Empty title="No drafts yet">Approve a concept in Campaign Studio and choose “Produce drafts”.</Empty></Card> : <div className="grid2">{(drafts.data ?? []).map((d) => <DraftCard key={d.id} d={d} onEdit={() => setEdit(d)} onSchedule={() => setSched(d)} />)}</div>}
      {edit && <DraftEditor b={b} d={edit} onClose={() => { setEdit(null); drafts.reload(); }} />}
      {sched && <ScheduleModal b={b} d={sched} onClose={() => { setSched(null); drafts.reload(); }} />}
    </Page>
  );
});
function DraftCard({ d, onEdit, onSchedule }: { d: DraftDto; onEdit: () => void; onSchedule: () => void }) {
  const fails = d.qa?.checks.filter((c) => !c.passed) ?? [];
  return <Card title={<span className="hstack"><Tag>{d.platform}</Tag><Tag>{d.format.replace('_', ' ')}</Tag>{d.variantOf && <Tag color="#c9a3ff">alternative</Tag>}</span>} right={<Tag color={d.status === 'qa_passed' ? '#5be3a8' : d.status === 'qa_failed' ? '#ff7a8c' : d.status === 'scheduled' || d.status === 'published' ? '#5fd8e8' : '#94a3b8'}>{d.status.replace('_', ' ')}</Tag>}>
    <p style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px', fontSize: 13.5 }}>{d.caption}</p>
    {d.script && <details><summary className="muted">Script & shot list</summary><pre className="srctext">{d.script}</pre>{d.shotList.length > 0 && <ol className="plain">{d.shotList.map((s, i) => <li key={i}>{s}</li>)}</ol>}</details>}
    <div className="qa-list">{(d.qa?.checks ?? []).map((c) => <div key={c.key} className={c.passed ? 'ok' : c.severity === 'block' ? 'bad' : 'warn'} title={c.detail}>{c.passed ? '✓' : c.severity === 'block' ? '✕' : '!'} {c.label}{!c.passed && <small> — {c.detail}</small>}</div>)}</div>
    <div className="hstack" style={{ justifyContent: 'space-between', marginTop: 8 }}><small className="muted">by {d.author} · {d.method.startsWith('model:') ? 'model' : d.method}</small><span className="hstack"><Btn small onClick={onEdit} disabled={d.status === 'scheduled' || d.status === 'published'}>Edit</Btn><Btn small kind="primary" onClick={onSchedule} disabled={!d.qa?.passed || d.status === 'scheduled' || d.status === 'published'} title={fails.length ? 'Fix the failed QA checks first' : ''}>Schedule…</Btn></span></div>
  </Card>;
}
function DraftEditor({ b, d, onClose }: { b: string; d: DraftDto; onClose: () => void }) {
  const [x, setX] = useState({ caption: d.caption, script: d.script ?? '', altText: d.altText ?? '', mediaUrl: d.mediaUrl ?? '' }); const { run } = useAct();
  return <Modal onClose={onClose} label="Edit draft"><div className="modal-wide"><h3 style={{ marginTop: 0 }}>Edit {d.platform} draft</h3>
    <Field label={`Caption (${x.caption.length} chars)`}><textarea rows={6} value={x.caption} onChange={(e) => setX({ ...x, caption: e.target.value })} /></Field>
    <Field label="Script"><textarea rows={4} value={x.script} onChange={(e) => setX({ ...x, script: e.target.value })} /></Field>
    <div className="grid2"><Field label="Media URL" hint="Public https URL of the final asset (required for image/video posts)"><input value={x.mediaUrl} onChange={(e) => setX({ ...x, mediaUrl: e.target.value })} placeholder="https://…" /></Field><Field label="Alt text"><input value={x.altText} onChange={(e) => setX({ ...x, altText: e.target.value })} /></Field></div>
    <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={() => run('s', () => intel.updateDraft(b, d.id, { caption: x.caption, script: x.script || null, altText: x.altText || null, mediaUrl: x.mediaUrl || null }), 'Saved — Ava re-ran QA').then(onClose)}>Save & re-check</Btn></div></div></Modal>;
}
function ScheduleModal({ b, d, onClose }: { b: string; d: DraftDto; onClose: () => void }) {
  const acc = useLoad(() => intel.accounts(b), [b]); const ok = (acc.data ?? []).filter((a) => a.authorized && a.platform === d.platform);
  const [aid, setAid] = useState(''); const [when, setWhen] = useState(() => { const t = new Date(Date.now() + 86400_000); t.setMinutes(0, 0, 0); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }); const { run } = useAct();
  return <Modal onClose={onClose} label="Schedule"><h3 style={{ marginTop: 0 }}>Request to schedule</h3><p className="muted">This creates an approval request. Nothing is sent to Zernio until you approve the exact caption, account and time in Approvals.</p>
    {!ok.length ? <div className="banner warn">No authorized {d.platform} account is linked to this brand.</div> : <>
      <Field label="Account"><select value={aid} onChange={(e) => setAid(e.target.value)}><option value="">Choose…</option>{ok.map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}</select></Field>
      <Field label="When (your local time)"><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field></>}
    <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!aid} onClick={() => run('s', () => intel.schedule(b, { draftId: d.id, accountId: aid, scheduledFor: new Date(when).toISOString() }), 'Approval requested — see Approvals').then((r) => r && onClose())}>Request approval</Btn></div></Modal>;
}

/* ───────── Calendar & Publishing ───────── */
export const CalendarView = withBrand('Calendar & Publishing', ({ b }) => {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const from = new Date(month.getFullYear(), month.getMonth(), 1).toISOString(); const to = new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString();
  const jobs = useLoad(() => intel.publishing(b, from, to), [b, from]); const all = useLoad(() => intel.publishing(b), [b]); const { run } = useAct(); const setTab = useStore((s) => s.setTab);
  const days = useMemo(() => { const first = new Date(month); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7)); return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; }); }, [month]);
  const byDay = (d: Date) => (jobs.data ?? []).filter((j) => new Date(j.scheduledFor).toDateString() === d.toDateString());
  const COLOR: Record<string, string> = { awaiting_approval: '#ffc15e', approved: '#8db8ff', publishing: '#5fd8e8', scheduled: '#5fd8e8', published: '#5be3a8', partial: '#ffb36b', failed: '#ff7a8c', rejected: '#94a3b8', cancelled: '#94a3b8' };
  return (
    <Page title="Calendar & Publishing" sub="Every post needs your approval of the exact caption, account and time before it is handed to Zernio. Retries can never double-post (idempotency keys)."
      right={<><Btn small onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</Btn><b style={{ minWidth: 130, textAlign: 'center' }}>{month.toLocaleString(undefined, { month: 'long', year: 'numeric' })}</b><Btn small onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</Btn><Btn small onClick={() => setTab('approvals')}>Approvals</Btn></>}>
      <Card><div className="cal">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-h">{d}</div>)}{days.map((d) => <div key={d.toISOString()} className={`cal-d${d.getMonth() !== month.getMonth() ? ' out' : ''}${d.toDateString() === new Date().toDateString() ? ' today' : ''}`}><span>{d.getDate()}</span>{byDay(d).map((j) => <div key={j.id} className="cal-e" style={{ ['--c' as string]: COLOR[j.status] }} title={`${j.status} · ${j.caption ?? ''}`}>{new Date(j.scheduledFor).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {j.platform}</div>)}</div>)}</div></Card>
      <Card title="All scheduled posts">{!(all.data ?? []).length ? <p className="muted">Nothing scheduled yet. Schedule drafts from Content Production.</p> : <table className="t"><thead><tr><th>When</th><th>Platform</th><th>Caption</th><th>Status</th><th /></tr></thead><tbody>{(all.data ?? []).map((j) => <tr key={j.id}><td>{new Date(j.scheduledFor).toLocaleString()}</td><td>{j.platform}</td><td style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.caption}</td><td><span className="status" style={{ ['--c' as string]: COLOR[j.status] }}><i />{j.status.replace('_', ' ')}</span>{j.error && <div className="muted" style={{ fontSize: 11 }}>{j.error}</div>}{j.platformPostUrl && <a href={j.platformPostUrl} target="_blank" rel="noreferrer noopener"> view ↗</a>}</td><td>{['awaiting_approval', 'approved'].includes(j.status) && <button className="linkbtn" onClick={() => run('c', () => intel.cancelPost(b, j.id), 'Cancelled').then(all.reload)}>Cancel</button>}</td></tr>)}</tbody></table>}</Card>
    </Page>
  );
});

/* ───────── Performance & Learning ───────── */
export const PerformanceView = withBrand('Performance & Learning', ({ b }) => {
  const p = useLoad(() => intel.performance(b), [b]); const l = useLoad(() => intel.learnings(b), [b]); const g = useLoad(() => intel.guidelines(b), [b]); const { busy, run } = useAct(); const [txt, setTxt] = useState('');
  const d = p.data;
  return (
    <Page title="Performance & Learning" sub="Metrics normalised against each account's own baseline. Learnings state their sample size; turning one into a brand guideline needs your approval."
      right={<><Download href={intel.exportUrl(b, 'performance')}>Export CSV</Download><Btn kind="primary" disabled={busy === 'l'} onClick={() => run('l', () => intel.learn(b), 'Learnings updated').then(l.reload)}>Derive learnings</Btn></>}>
      {!d ? <Loading /> : !d.items ? <Card><Empty title="No performance data yet">Sync authorized accounts or import a CSV in the Content Library.</Empty></Card> : <>
        <div className="grid4" style={{ marginBottom: 16 }}>{[['Posts', d.items], ['Views', d.totals.views ?? 0], ['Likes', d.totals.likes ?? 0], ['Comments', d.totals.comments ?? 0]].map(([k, v]) => <div key={String(k)} className="stat"><span>{k}</span><b>{num(Number(v))}</b></div>)}</div>
        <div className="grid3">
          <Card title="By format (median index)"><HBars rows={d.byFormat.map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}`, color: x.medianIndex >= 1 ? 'var(--good)' : 'var(--warn)' }))} fmt={(v) => `${v.toFixed(2)}×`} /></Card>
          <Card title="By platform"><HBars rows={d.byPlatform.map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}` }))} fmt={(v) => `${v.toFixed(2)}×`} /></Card>
          <Card title="By weekday"><HBars rows={d.byWeekday.map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}` }))} fmt={(v) => `${v.toFixed(2)}×`} /></Card>
        </div>
        <Card title="Top posts vs. their account baseline"><table className="t"><thead><tr><th>Date</th><th>Platform</th><th>Format</th><th>Caption</th><th>Index</th></tr></thead><tbody>{d.top.map((t) => <tr key={t.id}><td>{t.publishedAt?.slice(0, 10)}</td><td>{t.platform}</td><td>{t.kind}</td><td style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.caption}</td><td><b>{t.index.toFixed(2)}×</b></td></tr>)}</tbody></table><p className="muted" style={{ fontSize: 12 }}>{d.method}</p></Card>
      </>}
      <div className="grid2">
        <Card title="Learnings">{!(l.data ?? []).length ? <p className="muted">Derive learnings once there are at least 3 posts per format.</p> : <div className="stack" style={{ gap: 8 }}>{(l.data ?? []).map((x) => <div key={x.id} className="fact"><div className="hstack" style={{ gap: 10, alignItems: 'flex-start' }}><ClaimTag t={x.claimType} /><div style={{ flex: 1 }}><div className="fact-s">{x.statement}</div>{x.proposedGuideline && <div className="muted fact-m">Proposed guideline: {x.proposedGuideline}</div>}</div>
          {x.proposedGuideline && x.status === 'proposed' && <Btn small onClick={() => run('p', () => intel.proposeGuideline(b, x.id), 'Sent for your approval').then(l.reload)}>Propose</Btn>}{x.status !== 'proposed' && <Tag color={x.status === 'accepted' ? '#5be3a8' : x.status === 'rejected' ? '#94a3b8' : '#ffc15e'}>{x.status.replace('_', ' ')}</Tag>}</div></div>)}</div>}</Card>
        <Card title="Brand guidelines">{(g.data ?? []).length ? <ul className="plain">{(g.data ?? []).map((x) => <li key={x.id} className="hstack" style={{ justifyContent: 'space-between' }}><span>{x.text} <small className="muted">({x.origin})</small></span><button className="linkbtn" onClick={() => run('r', () => intel.removeGuideline(b, x.id)).then(g.reload)}>Remove</button></li>)}</ul> : <p className="muted">None yet. Guidelines are used by Ava's QA.</p>}
          <div className="hstack" style={{ marginTop: 10 }}><input style={{ flex: 1 }} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Add a guideline, e.g. Never use the word ‘cheap’" /><Btn small disabled={txt.trim().length < 3} onClick={() => run('a', () => intel.addGuideline(b, txt.trim()), 'Guideline added').then(() => { setTxt(''); g.reload(); })}>Add</Btn></div></Card>
      </div>
    </Page>
  );
});

/* ───────── Reports ───────── */
export const ReportsView = withBrand('Reports', ({ b }) => {
  const list = useLoad(() => intel.reports(b), [b]); const camps = useLoad(() => intel.campaigns(b), [b]); const [kind, setKind] = useState('brand'); const [ref, setRef] = useState(''); const { busy, run } = useAct();
  return (
    <Page title="Reports" sub="Reports freeze the evidence at generation time, with sources, methodology, coverage and limitations. Open one and use your browser's “Save as PDF”.">
      <Card title="New report" right={<span className="hstack"><select className="sel" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Report kind"><option value="brand">Brand intelligence</option><option value="campaign">Campaign</option><option value="performance">Performance & learning</option></select>
        {kind === 'campaign' && <select className="sel" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Campaign"><option value="">Choose campaign…</option>{(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <Btn kind="primary" disabled={busy === 'g' || (kind === 'campaign' && !ref)} onClick={() => run('g', () => intel.createReport(b, kind, ref || undefined), 'Report generated').then(list.reload)}>Generate</Btn></span>}>
        <div className="hstack" style={{ flexWrap: 'wrap' }}><span className="muted">CSV exports:</span>{['facts', 'sources', 'content', 'audience', 'performance'].map((w) => <Download key={w} href={intel.exportUrl(b, w)}>{w}</Download>)}</div>
      </Card>
      <Card title="Generated reports">{!(list.data ?? []).length ? <p className="muted">No reports yet.</p> : <table className="t"><thead><tr><th>Title</th><th>Kind</th><th>Generated</th><th /></tr></thead><tbody>{(list.data ?? []).map((r) => <tr key={r.id}><td>{r.title}</td><td><Tag>{r.kind}</Tag></td><td>{ago(r.createdAt)}</td><td className="hstack"><a className="btn small" href={intel.reportHtmlUrl(b, r.id)} target="_blank" rel="noreferrer noopener">Open / PDF</a><button className="linkbtn" onClick={() => run('d', () => intel.deleteReport(b, r.id)).then(list.reload)}>Delete</button></td></tr>)}</tbody></table>}</Card>
    </Page>
  );
});
