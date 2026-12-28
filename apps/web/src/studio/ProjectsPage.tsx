import { useEffect, useRef, useState } from 'react';
import type { AssetDto, ClaimFinding, ConceptDto2, CraftResearch, CreativeProjectDto, CritiqueIssue, EvidenceRef, IdeaRefinement, PolicyFinding, ProjectStatus, RetentionReview } from '@ovelle/shared';
import { ugcStyle } from '@ovelle/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, KeyFigures, Loading, Status, Tag, ago, askText, ask, cx, money } from '../ui';
import { AGENT_NAME, NeedBrand, Page, useAct, useBrand, useLoad } from '../intel/common';
import { BriefForm } from './BriefForm';
import { studio, type MediaProvider, type PlanItem } from './api';
import { HookTestPanel, ShootPanel } from '../intel/growth';

const FLOW: { key: ProjectStatus; label: string }[] = [
  { key: 'gathering', label: 'Evidence' }, { key: 'ideating', label: 'Ideas' }, { key: 'scripting', label: 'Script' }, { key: 'critiquing', label: 'Critique' },
  { key: 'awaiting_approval', label: 'Your approval' }, { key: 'producing', label: 'Production' }, { key: 'qa', label: 'QA' }, { key: 'completed', label: 'Report' },
];
/** Where in FLOW a project's recorded stage sits. */
const STAGE_STEP: Record<string, number> = { evidence: 0, ideas: 1, script: 2, revision: 2, critique: 3, approval: 4, production: 5, resumed: 5, retry: 5, qa: 6 };
const STATUS_COLOR: Record<ProjectStatus, string> = {
  queued: 'var(--dim)', gathering: 'var(--cyan)', ideating: 'var(--cyan)', scripting: 'var(--cyan)', critiquing: 'var(--cyan)', awaiting_approval: 'var(--amber)',
  producing: 'var(--cyan)', qa: 'var(--cyan)', completed: 'var(--teal)', failed: 'var(--red)', cancelled: 'var(--dim)', rejected: 'var(--dim)', paused_budget: 'var(--amber)', paused_confirm: 'var(--amber)',
};
const STATUS_LABEL: Record<ProjectStatus, string> = {
  queued: 'Waiting to start', gathering: 'Collecting facts', ideating: 'Coming up with ideas', scripting: 'Writing the script', critiquing: 'Reviewing the script', awaiting_approval: 'Needs your approval',
  producing: 'Making the media', qa: 'Checking quality', completed: 'Done', failed: 'Stopped — can be retried', cancelled: 'Cancelled', rejected: 'Declined', paused_budget: 'Paused: budget limit reached', paused_confirm: 'Paused: needs your OK',
};
const LIVE = new Set<ProjectStatus>(['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'producing', 'qa']);
const SEV: Record<CritiqueIssue['severity'], string> = { blocker: '#c23526', major: '#a35a00', minor: '#6b7280' };
const KIND_LABEL: Record<EvidenceRef['kind'], string> = { fact: 'Fact', trend: 'Trend', theme: 'Comment theme', competitor: 'Competitor', learning: 'Learning', reference: 'Reference', feedback: 'Your feedback', pain: 'Audience pain', question: 'Audience question', objection: 'Objection', history: 'Your history', story: 'Your true story', live_trend: 'Live trend' };
const POL: Record<PolicyFinding['severity'], string> = { blocker: '#c23526', major: '#a35a00', minor: '#6b7280', info: '#0f1f35' };

export function ProjectsView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Create" sub="Short videos from research or your own idea. Nothing paid is made until you approve the plan and cost."><NeedBrand what="creative projects" /></Page>; }

function Inner({ b }: { b: string }) {
  const sel = useStore((s) => s.selectedProject); const open = useStore((s) => s.openProject); const setTab = useStore((s) => s.setTab);
  const list = useLoad(() => studio.projects(b), [b]);
  const [creating, setCreating] = useState(() => { const pending = useStore.getState().briefPending; if (pending) useStore.setState({ briefPending: false }); return pending; });
  const rows = list.data ?? [];
  useEffect(() => { if (sel && list.data && !list.data.some((p) => p.id === sel)) list.reload(); }, [sel, list.data]); // a just-created project
  const current = rows.find((p) => p.id === sel) ?? null;
  // On wide screens the detail pane is never blank: open what needs the owner first, else the newest project.
  useEffect(() => {
    if (sel || creating || !rows.length || !window.matchMedia('(min-width: 1000px)').matches) return;
    open((rows.find((p) => p.status === 'awaiting_approval') ?? rows.find((p) => LIVE.has(p.status)) ?? rows[0]).id);
  }, [sel, creating, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const showForm = creating || (!current && !rows.length && !list.loading);
  const waiting = rows.filter((p) => p.status === 'awaiting_approval').length; const running = rows.filter((p) => LIVE.has(p.status)).length;
  return (
    <div className="view"><div className="view-inner cs">
      <header className="cs-head">
        <div><h1>Create</h1>
          <p>Short videos from research or from your own idea: three scripts written and compared, the best one checked and timed. Nothing paid is made until you approve the plan and cost.</p></div>
        <div className="cs-head-r">
          {rows.length > 0 && <div className="cs-counts"><span><b>{rows.length}</b> project{rows.length === 1 ? '' : 's'}</span><span><b>{running}</b> in progress</span><span className={waiting ? 'warn' : ''}><b>{waiting}</b> need you</span></div>}
          <Btn kind="primary" onClick={() => { setCreating(true); open(null); }}>New video</Btn>
        </div>
      </header>
      {list.error && !list.data && <Banner kind="bad">{list.error}</Banner>}
      <div className="cs-grid">
        <nav className="cs-rail" aria-label="Projects">
          <span className="cs-rail-h mono">Projects</span>
          {list.loading && !list.data ? <Loading /> : !rows.length ? <p className="cs-rail-empty">No projects yet. Write a brief or choose one from <button className="linkbtn" onClick={() => setTab('opportunities')}>Ideas</button>.</p> :
            <div className="plist" role="list">{rows.map((p) => (
              <button key={p.id} role="listitem" className={p.id === sel && !showForm ? 'on' : ''} onClick={() => { setCreating(false); open(p.id); }}>
                <b>{p.title}</b>
                <Status color={statusColor(p)} live={LIVE.has(p.status)}>{statusText(p)}</Status>
                <small>{p.request.platform} · {p.request.ugc ? `product video · ${ugcStyle(p.request.ugc.style)?.label.toLowerCase() ?? p.request.ugc.style}` : p.request.deliverables.join(', ')} · {ago(p.createdAt)}</small>
              </button>))}</div>}
        </nav>
        <div className="cs-main">
          {showForm ? <section className="cs-new">
              <div className="cs-new-h"><span className="mono">New video</span><h2>What should the team make?</h2><p className="muted">Start from research or from your own idea. You approve the script, plan and cost before anything paid is made.</p></div>
              <BriefForm brandId={b} onCreated={(p) => { setCreating(false); list.reload(); open(p.id); }} onCancel={rows.length ? () => setCreating(false) : undefined} />
            </section>
            : current ? <Detail b={b} p={current} reload={list.reload} />
            : <p className="hm-note cs-pick">Select a project to see its evidence, concepts, script and assets.</p>}
        </div>
      </div>
    </div></div>
  );
}

function Steps({ p }: { p: CreativeProjectDto }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => { const ol = ref.current; const now = ol?.querySelector<HTMLElement>('.now, .bad'); if (ol && now && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = now.offsetLeft - ol.clientWidth / 2 + now.offsetWidth / 2; }, [p.status]);
  // Paused, failed or cancelled projects are placed at the stage they had reached, so finished steps still show as done.
  const atStage = STAGE_STEP[(p.stage ?? '').split(' ')[0]] ?? (p.assets.length ? 5 : p.script ? 4 : p.concepts.length ? 2 : 0);
  const idx = FLOW.findIndex((s) => s.key === p.status) >= 0 ? FLOW.findIndex((s) => s.key === p.status) : atStage; const terminalBad = ['failed', 'cancelled', 'rejected'].includes(p.status);
  const reached = (i: number) => (p.status === 'completed' ? true : idx >= 0 ? i < idx : false);
  return <ol ref={ref} className="pipe" aria-label="Project progress" tabIndex={0}>
    <li className="done"><i aria-hidden>✓</i><span>Brief</span></li>
    {FLOW.map((s, i) => { const st = (p.status === s.key || (i === idx && !FLOW.some((f) => f.key === p.status) && !terminalBad)) && s.key !== 'completed' ? 'now' : reached(i) ? 'done' : ''; return <li key={s.key} className={cx(st, s.key === 'awaiting_approval' && 'gate')} aria-current={st === 'now' ? 'step' : undefined}><i aria-hidden>{st === 'done' ? '✓' : i + 2}</i><span>{s.label}</span></li>; })}
    {terminalBad && <li className="bad"><i aria-hidden>!</i><span>{STATUS_LABEL[p.status]}</span></li>}</ol>;
}

/** One line telling the owner what happens next, so the long project page has a clear focus. */
function NextUp({ p }: { p: CreativeProjectDto }) {
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const m: [string, string, string?] | null =
    p.status === 'awaiting_approval' ? ['Your turn', 'The script is ready. Review the plan and approve, ask for changes, or reject.', 'cs-approval']
    : LIVE.has(p.status) ? ['Your team is working', `${STATUS_LABEL[p.status]}. You can leave this page — the project keeps going.`]
    : p.status === 'completed' && p.assets.length > 0 && !p.assets.some((a) => a.status === 'ready') ? ['Nothing was made', 'No part could be produced. Use “Retry failed parts” below — you see the cost and approve it before anything is paid for.']
    : p.status === 'completed' && p.assets.some((a) => a.status !== 'ready' && a.status !== 'skipped') ? ['Finished with gaps', 'Some parts could not be made. Retry them below, or use what is ready.', p.report ? 'cs-report' : 'cs-assets']
    : p.status === 'completed' ? ['Finished', 'Read the report, download the parts, or schedule it.', p.report ? 'cs-report' : 'cs-assets']
    : p.status === 'paused_budget' || p.status === 'paused_confirm' ? ['Paused for you', 'Answer the request in Approvals to continue — everything made so far is kept.']
    : null;
  if (!m) return null;
  return <div className={cx('cs-next', p.status === 'awaiting_approval' && 'warn')}><span className="mono">{m[0]}</span><p>{m[1]}</p>{m[2] && <button className="linkbtn" onClick={() => jump(m[2]!)}>Go there →</button>}</div>;
}

/** "Completed" alone would overstate a run where keys were missing; say how much was actually produced. */
function statusText(p: CreativeProjectDto) {
  if (p.status !== 'completed' || !p.assets.length) return STATUS_LABEL[p.status];
  const ready = p.assets.filter((a) => a.status === 'ready').length;
  return ready === p.assets.length ? 'Done' : ready === 0 ? 'Finished · nothing could be made' : `Done · ${ready} of ${p.assets.length} parts made`;
}
/** Errors arrive as "code: message"; the owner needs the message, not the code. */
function plainError(e: string) { return e.replace(/^[a-z][a-z0-9_]*:\s*/, ''); }
function statusColor(p: CreativeProjectDto) { return p.status === 'completed' && p.assets.length && !p.assets.every((a) => a.status === 'ready') ? 'var(--amber)' : STATUS_COLOR[p.status]; }

function Detail({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab);
  const live = LIVE.has(p.status);
  const selected = p.concepts.find((c) => c.status === 'selected') ?? null;
  const retry = () => run('retry', () => studio.retry(b, p.id), 'Retrying — the chosen idea is kept').then(reload);
  const broken = p.status === 'completed' ? p.assets.filter((a) => ['failed', 'missing_key', 'skipped'].includes(a.status)) : [];
  const cancel = async () => { if (await ask('Cancel this project?\n\nRunning work stops. Nothing already produced is deleted.')) await run('cancel', () => studio.cancel(b, p.id), 'Project cancelled').then(reload); };
  return (
    <>
      <section className="cs-proj">
        <div className="cs-proj-top">
          <div><span className="mono cs-meta">{p.request.platform} · {p.request.preset.replace(/_/g, ' ')} · started {ago(p.createdAt)}</span><h2>{p.title}</h2></div>
          <span className="hstack" style={{ gap: 8 }}><Status color={statusColor(p)} live={live}>{statusText(p)}</Status>{(live || ['awaiting_approval', 'paused_budget', 'paused_confirm'].includes(p.status)) && <Btn small kind="ghost" onClick={() => void cancel()} disabled={busy === 'cancel'}>Cancel</Btn>}</span>
        </div>
        <Steps p={p} />
        <blockquote className="cs-brief">{p.request.brief}</blockquote>
        <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>
          {p.request.deliverables.map((d) => <Tag key={d}>{d}</Tag>)}
          {p.request.durationSec ? <Tag>{p.request.durationSec}s</Tag> : null}{p.request.goal ? <Tag>goal: {p.request.goal}</Tag> : null}
          <Tag title="An estimate: model calls at your configured prices plus media at the providers' list prices. Providers don't report exact charges — check their billing pages for the real amount.">estimated spend ≈ {money(p.spentUsd)}{p.budgetUsd ? ` of ${money(p.budgetUsd)} cap` : ''}</Tag>
          {(p.request.extraPresets ?? []).map((x) => <Tag key={x}>+ {x.replace(/_/g, ' ')}</Tag>)}
        </div>
        {p.error && <Banner kind="bad">{plainError(p.error)}{/no_model|model/i.test(p.error) && <> · <a href="#" onClick={(e) => { e.preventDefault(); setTab('providers'); }}>Open Providers</a></>}{p.status === 'failed' && <> · <Btn small kind="ghost" onClick={() => void retry()} disabled={busy === 'retry'}>Retry</Btn></>}</Banner>}
        <NextUp p={p} />
        {live && <small className="muted">Updates live. Current stage: {p.stage ?? 'starting'}.</small>}
      </section>
      {p.status === 'paused_confirm' && <Banner kind="warn">Paused before paying twice: Ovelle stopped while a part was being made and can't tell whether that attempt was charged. Choose in <a href="#" onClick={(e) => { e.preventDefault(); setTab('approvals'); }}>Approvals</a> whether to make it again or skip it — everything already made is kept.</Banner>}
      {broken.length > 0 && <RetryParts b={b} p={p} broken={broken} reload={reload} />}
      {p.status === 'completed' && broken.length === 0 && p.assets.some((a) => a.meta.slot === 'video' && a.status === 'ready') && <Reassemble b={b} p={p} reload={reload} />}
      {p.status === 'paused_budget' && <Banner kind="warn">Paused at the budget cap. Answer the budget request in <a href="#" onClick={(e) => { e.preventDefault(); setTab('approvals'); }}>Approvals</a> to raise the cap and continue, or reject it to stop here — everything made so far is kept.</Banner>}
      {(p.claims.length > 0 || p.policy.length > 0) && <Checks claims={p.claims} policy={p.policy} />}
      {p.craft?.research && <ResearchCard r={p.craft.research} />}
      {p.craft?.idea && <IdeaCard idea={p.craft.idea} p={p} />}
      {p.craft?.tournament && p.craft.tournament.entries.length > 1 && <Tournament b={b} p={p} reload={reload} />}
      {p.status === 'awaiting_approval' && p.script && <Script p={p} />}
      {p.status === 'awaiting_approval' && <div id="cs-approval" className="cs-anchor"><Approval b={b} p={p} reload={reload} /></div>}
      {(p.status === 'awaiting_approval' || p.status === 'completed') && p.script && <EditBox b={b} p={p} reload={reload} />}
      {p.scripts.length > 1 && <Versions b={b} p={p} reload={reload} />}
      {p.status === 'completed' && <Schedule b={b} p={p} />}
      {p.status === 'completed' && p.assets.some((a) => a.meta.slot === 'video' && a.status === 'ready') && <HookTestPanel b={b} projectId={p.id} />}
      {(p.status === 'awaiting_approval' || p.status === 'completed') && p.script && p.request.deliverables.includes('video') && <details className="adv"><summary>Film it yourself instead</summary><ShootPanel b={b} projectId={p.id} /></details>}
      {p.report && <div id="cs-report" className="cs-anchor"><Report p={p} /></div>}
      {p.assets.length > 0 && <div id="cs-assets" className="cs-anchor"><Assets assets={p.assets} /></div>}
      {p.script && p.status !== 'awaiting_approval' && <Script p={p} />}
      {p.status !== 'queued' && <details className="cs-more" open={!p.script && (p.iterations.length > 0 || p.concepts.length > 0)}>
        <summary><b>How the team got here</b><small>{[p.concepts.length && `${p.concepts.length} ideas considered`, p.iterations.length && `${p.iterations.length} critique round${p.iterations.length === 1 ? '' : 's'}`, 'run log: every model call, cost and limit'].filter(Boolean).join(' · ')}</small></summary>
        <div className="stack" style={{ gap: 16, marginTop: 14 }}>
          {p.iterations.length > 0 && <Iterations p={p} />}
          {p.concepts.length > 0 && <Concepts p={p} selected={selected} />}
          <RunLog b={b} p={p} />
        </div>
      </details>}
      <EvidenceCard p={p} />
    </>
  );
}

const RESEARCH_WORD: Record<CraftResearch['status'], [string, string]> = { fresh: ['Fresh research', '#0f7a24'], reused: ['Recent research reused', '#3f6a99'], skipped: ['Research skipped', '#6b7280'], failed: ['Research found nothing usable', '#a35a00'] };
/** Research mode: what was looked up for this brief, what each step found, and honest gaps. */
function ResearchCard({ r }: { r: CraftResearch }) {
  const [label, color] = RESEARCH_WORD[r.status];
  return (
    <Card title="Research for this video" right={<Tag color={color}>{label}</Tag>}>
      <p style={{ margin: 0 }}>{r.detail}</p>
      <div className="hstack" style={{ gap: 6, flexWrap: 'wrap', marginTop: 10 }}><Tag>{r.facts} fact{r.facts === 1 ? '' : 's'} with a source</Tag><Tag>{r.sources} source{r.sources === 1 ? '' : 's'} read</Tag></div>
      {r.stages.length > 0 && <ul className="craft-stages">{r.stages.map((x) => <li key={x.key} className={x.status}><b>{x.title}</b> <small className="muted">{x.status === 'completed' ? 'done' : x.status.replace(/_/g, ' ')}{x.reason ? `: ${x.reason}` : ''}</small></li>)}</ul>}
      {r.facts > 0 && <small className="muted">The facts the ideas used are listed under Evidence used, each with its source.</small>}
    </Card>
  );
}

/** Idea mode: the owner's idea, what had to stay, and what each sharper version changed and why. */
function IdeaCard({ idea, p }: { idea: IdeaRefinement; p: CreativeProjectDto }) {
  const statusOf = (id: string | null) => p.concepts.find((c) => c.id === id)?.status;
  const order = (s?: string) => (s === 'selected' ? 0 : s === 'shortlisted' ? 1 : s === 'candidate' ? 2 : 3);
  const versions = [...idea.versions].sort((a, b) => order(statusOf(a.conceptId)) - order(statusOf(b.conceptId)));
  return (
    <Card title="Your idea, sharpened">
      <div className="craft-idea">
        <div><span className="mono cs-meta">Your idea</span><blockquote className="cs-brief" style={{ margin: '4px 0 0' }}>{idea.raw}</blockquote></div>
        {idea.core && <div><span className="mono cs-meta">The core we kept</span><p style={{ margin: '4px 0 0' }}>{idea.core}</p></div>}
        {idea.mustKeep.length > 0 && <div className="hstack" style={{ gap: 6, flexWrap: 'wrap' }}><small className="muted">Must stay:</small>{idea.mustKeep.map((k) => <Tag key={k}>{k}</Tag>)}</div>}
      </div>
      <div className="craft-versions">{versions.map((v, i) => { const st = statusOf(v.conceptId); const c = p.concepts.find((x) => x.id === v.conceptId); return (
        <div key={v.conceptId ?? i} className={cx('craft-version', st === 'selected' && 'sel', st === 'rejected' && 'rej')}>
          <div className="hstack" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
            <h4>{v.original ? 'Your idea, as written' : v.title}</h4>
            <span className="hstack" style={{ gap: 6 }}>{st === 'selected' ? <Tag color="#0f7a24">chosen</Tag> : st === 'shortlisted' ? <Tag color="#3f6a99">top 3</Tag> : st === 'rejected' ? <Tag color="#6b7280">dropped</Tag> : <Tag color="#6b7280">not in top 3</Tag>}</span>
          </div>
          <p className="hook">“{v.hook}”</p>
          {!v.original && v.changed && <p className="craft-changed"><b>What changed and why:</b> {v.changed}</p>}
          {!v.original && <small className="muted">Keeps {Math.round(v.keeps * 100)}% of the words that must stay</small>}
          {st === 'rejected' && c?.rejectReason && <small style={{ color: 'var(--amber)' }}>{c.rejectReason}</small>}
        </div>); })}</div>
      {idea.note && <small className="muted">{idea.note}</small>}
    </Card>
  );
}

/** The script comparison: three finished scripts, checked and compared by Ava in both orders. Runner-ups can be swapped in for free. */
function Tournament({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const t = p.craft!.tournament!; const { busy, run } = useAct();
  const current = p.concepts.find((c) => c.status === 'selected')?.id;
  const sorted = [...t.entries].sort((a, c) => (a.conceptId === current ? -1 : c.conceptId === current ? 1 : 0) || ['winner', 'runner_up', 'out'].indexOf(a.verdict) - ['winner', 'runner_up', 'out'].indexOf(c.verdict));
  const canSwap = p.status === 'awaiting_approval';
  const use = (id: string, title: string) => run(`use-${id}`, () => studio.useScript(b, p.id, id), `Now using the script for “${title}”`).then(reload);
  return (
    <Card title={`${t.entries.length} scripts compared`} right={<small className="muted">{t.judged ? (t.consistent ? `${AGENT_NAME.ava} picked the same winner in both orders` : 'The two orders disagreed, so the checks decided') : 'Compared by the checks only'}</small>}>
      <div className="craft-tour">{sorted.map((e) => { const now = e.conceptId === current; return (
        <div key={e.conceptId} className={cx('craft-entry', now && 'sel', e.verdict === 'out' && 'rej')}>
          <div className="hstack" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
            <h4>{e.title}</h4>
            {now ? <Tag color="#0f7a24">in use</Tag> : e.verdict === 'winner' ? <Tag color="#0f7a24">best by our checks</Tag> : e.verdict === 'runner_up' ? <Tag color="#3f6a99">runner-up</Tag> : <Tag color="#6b7280">out</Tag>}
          </div>
          <p className="hook">“{e.hook}”</p>
          <p className="craft-why">{e.why}</p>
          <div className="hstack" style={{ gap: 6, flexWrap: 'wrap' }}>
            <Tag>{e.checklist.passed}/{e.checklist.total} attention checks</Tag>
            <Tag color={e.issues.blocker ? '#a35a00' : e.issues.major ? '#a35a00' : '#0f7a24'}>{e.issues.blocker ? `${e.issues.blocker} hard fail` : e.issues.major ? `${e.issues.major} to fix` : 'no major issues'}</Tag>
            {e.fixed && <Tag>fixed once</Tag>}
            {e.ranks.length === 2 && <Tag title={`${AGENT_NAME.ava}'s rank when the scripts were shown in one order, then reversed`}>ranked {e.ranks.join(' and ')}</Tag>}
          </div>
          {e.issues.top.length > 0 && <small className="muted">{e.issues.top.slice(0, 2).join(' · ')}</small>}
          <details><summary className="muted" style={{ fontSize: 13, cursor: 'pointer' }}>Read the script ({e.draft.beats.length} beats)</summary>
            <ol className="craft-beats">{e.draft.beats.map((x, i) => <li key={i}><small className="muted">{x.t0}–{x.t1}s</small> {x.voiceover ? `“${x.voiceover}”` : <span className="dim">no voice</span>}<br /><small className="muted">{x.visual}</small></li>)}</ol></details>
          {canSwap && !now && e.verdict !== 'out' && <Btn small onClick={() => void use(e.conceptId, e.title)} disabled={!!busy}>{busy === `use-${e.conceptId}` ? 'Switching…' : 'Use this script instead'}</Btn>}
        </div>); })}</div>
      <small className="muted">{t.note} Switching is free: no new writing, and the checks run again.</small>
    </Card>
  );
}

const secs = (ms: number) => (ms < 1000 ? `${ms}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`);
const tok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const MEDIA_STATUS: Record<string, string> = { charged: 'charged', released: 'not charged', reserved: 'in progress', unknown: 'unclear if charged' };

/** Every model call, paid media call and limit behind this project, so the owner can see exactly what ran and what it cost. */
function RunLog({ b, p }: { b: string; p: CreativeProjectDto }) {
  const log = useLoad(() => studio.runlog(b, p.id), [b, p.id, p.status, p.iterations.length, p.assets.length]);
  const d = log.data;
  return (
    <Card title="Run log" right={<small className="muted">Estimates at your configured prices</small>}>
      {log.error && !d ? <Banner kind="bad">{log.error}</Banner> : !d ? <Loading /> : <div className="stack runlog" style={{ gap: 14 }}>
        <KeyFigures items={[
          { label: 'Model calls', value: d.totals.calls, note: d.totals.failed ? `${d.totals.failed} failed and retried or skipped` : 'none failed' },
          { label: 'Tokens', value: <span className="mono">{tok(d.totals.inputTokens)} in · {tok(d.totals.outputTokens)} out</span> },
          { label: 'Estimated spend', value: <span className="mono">{money(d.totals.modelUsd + d.totals.mediaUsd)}</span>, note: d.totals.mediaUncertainUsd ? `plus up to ${money(d.totals.mediaUncertainUsd)} not confirmed` : `${money(d.totals.modelUsd)} models · ${money(d.totals.mediaUsd)} media` },
          { label: 'Elapsed', value: <span className="mono">{secs(d.totals.elapsedMs)}</span> },
        ]} />
        {d.steps.length === 0 ? <p className="muted">No model calls recorded yet.</p> :
          <div className="tbl-wrap"><table className="t"><thead><tr><th>Step</th><th>Calls</th><th>Tokens</th><th>Time</th><th>Est. cost</th></tr></thead>
            <tbody>{d.steps.map((s) => <tr key={s.purpose}>
              <td><b>{s.label}</b><small className="muted runlog-models">{s.models.join(', ')}</small></td>
              <td className="mono">{s.calls}{s.failed ? <span className="runlog-fail"> · {s.failed} failed</span> : null}</td>
              <td className="mono">{tok(s.inputTokens + s.outputTokens)}</td><td className="mono">{secs(s.ms)}</td><td className="mono">{money(s.costUsd)}</td>
            </tr>)}</tbody></table></div>}
        {d.media.length > 0 && <div className="tbl-wrap"><table className="t"><thead><tr><th>Media</th><th>Provider</th><th>Attempt</th><th>Status</th><th>Est. cost</th></tr></thead>
          <tbody>{d.media.map((m, i) => <tr key={i}><td>{m.slot ?? m.kind}</td><td>{m.provider}</td><td className="mono">{m.attempt ?? 1}</td><td>{MEDIA_STATUS[m.status] ?? m.status}</td><td className="mono">{money(m.usd)}</td></tr>)}</tbody></table></div>}
        <div className="runlog-guards"><span className="mono">Limits that applied</span>
          <dl>{d.guardrails.map((g) => <div key={g.label}><dt>{g.label}</dt><dd>{g.value}</dd></div>)}</dl></div>
      </div>}
    </Card>
  );
}

function Concepts({ p, selected }: { p: CreativeProjectDto; selected: ConceptDto2 | null }) {
  const [showRough, setShowRough] = useState(false);
  const dev = p.concepts.filter((c) => c.status === 'selected' || c.status === 'shortlisted');
  const rough = p.concepts.filter((c) => c.status === 'candidate'); const rej = p.concepts.filter((c) => c.status === 'rejected');
  return (
    <Card title="Concepts" right={selected ? <small className="muted">Selected: {selected.title}</small> : undefined}>
      <div className="hstack funnel" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <Tag>{p.concepts.length} rough ideas</Tag><span className="muted">→</span><Tag color="#6b7280">{rej.length} dropped by rules</Tag><span className="muted">→</span>
        <Tag>{rough.length + dev.length} judged by {AGENT_NAME.ava}</Tag><span className="muted">→</span><Tag color="#0f7a24">top {dev.length} developed with 10 hooks each</Tag>
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>Score = transparent rules (evidence, novelty, brand fit, format fit, safety, your own post history, your feedback) 60% + {AGENT_NAME.ava}'s rubric 40%. It ranks ideas against each other; it is not a prediction of reach or virality.</p>
      {dev.length > 0 ? <div className="grid2">{dev.map((c) => <Concept key={c.id} c={c} />)}</div> : <div className="grid2">{p.concepts.map((c) => <Concept key={c.id} c={c} />)}</div>}
      {dev.length > 0 && (rough.length + rej.length) > 0 && <div style={{ marginTop: 12 }}>
        <Btn small kind="ghost" onClick={() => setShowRough((x) => !x)} aria-expanded={showRough}>{showRough ? 'Hide' : 'Show'} the other {rough.length + rej.length} rough ideas</Btn>
        {showRough && <table className="beats" style={{ marginTop: 8 }}><thead><tr><th>Idea</th><th>Archetype</th><th>Score</th><th>Status</th></tr></thead><tbody>
          {[...rough, ...rej].map((c) => <tr key={c.id}><td><b style={{ fontWeight: 600 }}>{c.title}</b><br /><small className="muted">“{c.hook}”</small></td><td>{c.archetype.replace(/_/g, ' ')}{c.device ? <><br /><small className="muted">{c.device.replace(/_/g, ' ')}</small></> : null}</td><td>{c.status === 'rejected' ? '—' : Math.round(c.score.total)}{c.judge && <small className="muted" title={c.judge.why}> · judge {Math.round(c.judge.score * 100)}</small>}</td>
            <td>{c.status === 'rejected' ? <small style={{ color: 'var(--amber)' }}>{c.rejectReason}</small> : <small className="muted">not shortlisted</small>}</td></tr>)}</tbody></table>}
      </div>}
    </Card>
  );
}

function Concept({ c }: { c: ConceptDto2 }) {
  return (
    <div className={`concept${c.status === 'selected' ? ' sel' : c.status === 'rejected' ? ' rej' : ''}`}>
      <div className="hstack" style={{ justifyContent: 'space-between', gap: 8 }}><h4>{c.title}</h4><b style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(c.score.total)}</b></div>
      <p className="hook">“{c.hook}”</p>
      <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}><Tag>{c.archetype.replace(/_/g, ' ')}</Tag>{c.device && <Tag color="#6d28d9">{c.device.replace(/_/g, ' ')}</Tag>}<Tag>{c.tone}</Tag>{c.status === 'selected' && <Tag color="#0f7a24">selected</Tag>}{c.status === 'rejected' && <Tag color="#6b7280">rejected</Tag>}</div>
      <small className="muted">{c.angle}</small>
      {c.twist && <small><b style={{ fontWeight: 600 }}>Twist:</b> {c.twist}</small>}
      <div className="stack" style={{ gap: 4 }}>{c.score.lines.map((l) => <div key={l.key} className="scoreline" title={l.why}><span>{l.label}</span><span className="bar"><i style={{ width: `${Math.round(l.value * 100)}%` }} /></span><span>{Math.round(l.value * 100)}</span></div>)}</div>
      {c.novelty.closest && c.novelty.similarity >= 0.05 && <small className="muted">Closest earlier idea: “{c.novelty.closest}” ({Math.round(c.novelty.similarity * 100)}% overlap)</small>}
      {c.rejectReason && <small style={{ color: 'var(--amber)' }}>Rejected: {c.rejectReason}</small>}
      {c.evidence.length > 0 && <small className="muted">Cites {c.evidence.map((e) => e.label).slice(0, 3).join(' · ')}{c.evidence.length > 3 ? ` +${c.evidence.length - 3}` : ''}</small>}
      {c.judge && <small className="muted" title={Object.entries(c.judge.rubric).map(([k, v]) => `${k.replace('_', ' ')} ${v}/10`).join(' · ')}>{AGENT_NAME.ava}'s rubric: {Math.round(c.judge.score * 100)}/100 — {c.judge.why}</small>}
      {c.hooks.length > 1 && <details><summary className="muted" style={{ fontSize: 13, cursor: 'pointer' }}>{c.hooks.length} candidate hooks</summary>
        <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>{c.hooks.map((h, i) => <li key={i} title={h.why} style={{ fontWeight: h.chosen ? 600 : 400 }}>{h.text} <span className="muted">({Math.round(h.score * 100)}{h.chosen ? ' · chosen' : ''})</span></li>)}</ol></details>}
    </div>
  );
}

function Script({ p }: { p: CreativeProjectDto }) {
  const s = p.script!; const target = p.request.durationSec;
  const off = target ? Math.abs(s.estSpeechSec - target) / target : 0;
  return (
    <Card className="paper cs-script" title={`Script · iteration ${s.iteration}`} right={target ? <Tag color={off <= 0.1 ? '#0f7a24' : '#a35a00'}>{s.estSpeechSec.toFixed(1)}s spoken / {target}s target</Tag> : undefined}>
      <div style={{ overflowX: 'auto' }}><table className="beats wide"><thead><tr><th>Time</th><th>Visual</th><th>Voiceover</th><th>On screen</th></tr></thead>
        <tbody>{s.beats.map((x, i) => <tr key={i}><td className="t">{x.t0}–{x.t1}s</td><td>{x.visual}</td><td className="vo">{x.voiceover ? `“${x.voiceover}”` : <span className="dim">—</span>}</td><td>{x.onScreen || <span className="dim">—</span>}</td></tr>)}</tbody></table></div>
      <div className="stack" style={{ gap: 6, marginTop: 12 }}>
        <div><b style={{ fontWeight: 600 }}>Caption</b><p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{s.caption}</p></div>
        {s.hashtags.length > 0 && <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{s.hashtags.map((h) => <Tag key={h}>{h.startsWith('#') ? h : `#${h}`}</Tag>)}</div>}
        {s.cta && <small className="muted">CTA: {s.cta}</small>}
        <small className="muted">{s.wordCount} spoken words · image prompt: {s.imagePrompt || '—'}</small>
      </div>
      {s.review && s.review.total > 0 && <Review review={s.review} />}
    </Card>
  );
}

function Issues({ issues }: { issues: CritiqueIssue[] }) {
  if (!issues.length) return <small className="muted">No issues raised.</small>;
  return <div>{issues.map((x, i) => <div key={i} className="issue"><Tag color={SEV[x.severity]}>{x.severity}</Tag><span><b>{x.area}</b> — {x.detail}{x.fix && <span className="muted"> Fix: {x.fix}</span>} <small className="dim">({x.source === 'rule' ? 'rule check' : AGENT_NAME.ava})</small></span></div>)}</div>;
}

/** Every saved script version; an earlier one can be brought back (it goes through checks and approval again). */
function Versions({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct(); const canRestore = ['awaiting_approval', 'completed'].includes(p.status);
  const list = [...p.scripts].sort((x, y) => y.iteration - x.iteration);
  return (
    <Card title="Script versions">
      <div className="tbl-wrap"><table className="t"><tbody>{list.map((s) => (
        <tr key={s.id}><td>Version {s.iteration}</td><td className="muted">{ago(s.createdAt)}</td><td className="muted">{(s.beats[0]?.voiceover ?? s.caption).slice(0, 90)}</td>
          <td>{s.id === p.script?.id ? <Tag>current</Tag> : canRestore ? <Btn small disabled={!!busy} onClick={async () => { if (await ask(`Restore version ${s.iteration}? It is checked again and needs your approval before anything is re-made.`)) { await run(`restore-${s.id}`, () => studio.restoreScript(b, p.id, s.id), `Version ${s.iteration} restored`); reload(); } }}>Restore</Btn> : null}</td></tr>
      ))}</tbody></table></div>
      {!canRestore && <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>Versions can be restored once the project is waiting for approval or finished.</div>}
    </Card>
  );
}

function Iterations({ p }: { p: CreativeProjectDto }) {
  return (
    <Card title={`Critique rounds (${p.iterations.length} of max 3)`}>
      <div className="stack" style={{ gap: 14 }}>{p.iterations.map((it) => (
        <div key={it.n} className="stack" style={{ gap: 6 }}>
          <div className="hstack" style={{ gap: 8 }}><b style={{ fontWeight: 600 }}>Round {it.n}</b><Tag color={it.verdict === 'approve' ? '#0f7a24' : '#a35a00'}>{it.verdict === 'approve' ? 'passed' : 'revise'}</Tag><small className="muted">{ago(it.createdAt)}</small></div>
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
  const alternatives = p.concepts.filter((c) => c.status === 'shortlisted' || c.status === 'candidate').sort((a, b2) => (a.status === 'shortlisted' ? -1 : 0) - (b2.status === 'shortlisted' ? -1 : 0));
  const blocked = p.claims.filter((c) => !c.supported);
  const paid = (plan.data ?? []).filter((x) => x.source === 'generate' && x.provider); const est = paid.reduce((a, x) => a + (x.estUsd ?? 0), 0);
  const [alt, setAlt] = useState('');
  const missing = [...new Set((plan.data ?? []).flatMap((x) => x.missing.map((m) => m.envKey)))];
  const decide = (d: 'approve' | 'reject' | 'request_changes', comment?: string, conceptId?: string) => run(d, () => studio.decide(b, p.id, d, comment, conceptId), d === 'approve' ? 'Approved — production started' : d === 'reject' ? 'Project rejected' : 'Sent back for changes').then(reload);
  const changes = async () => { const c = await askText('What should change?\n\ne.g. “Make the hook about the 2-minute routine, drop the discount line.” Mira revises the script and Ava reviews it again.', { ok: 'Send to Mira' }); if (c?.trim()) await decide('request_changes', c.trim()); };
  const switchTo = async () => { const c = p.concepts.find((x) => x.id === alt); if (c && await ask(`Switch to “${c.title}”?\n\nMira writes a new script for it and Ava reviews it again before it comes back to you.`)) await decide('request_changes', `Switch to concept: ${c.title}`, c.id); };
  return (
    <Card title="Approve production" right={<Tag color="#a35a00">waiting for you</Tag>}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Approving starts image / video / audio generation with the providers below. Each paid call happens once per slot, even if a job retries.</p>
        {blocked.length > 0 && <Banner kind="bad">Production is blocked: {blocked.length} health, money or comparison claim{blocked.length === 1 ? ' is' : 's are'} not supported by evidence. Approving sends the script back for a revision that removes or supports {blocked.length === 1 ? 'it' : 'them'}; you can also edit the script below.</Banner>}
        {plan.loading && !plan.data ? <Loading /> : <table className="beats"><thead><tr><th>Deliverable</th><th>Source</th><th>Est. cost</th></tr></thead><tbody>
          {(plan.data ?? []).map((x) => <tr key={x.slot}><td>{x.slot}</td><td>{x.source === 'brand' ? <span>Your asset “{x.brandAsset?.filename}”</span> : x.source === 'assemble' ? (x.reason.startsWith('SKIP') ? <span style={{ color: 'var(--amber)' }}>Skipped — {x.reason.slice(5)}</span> : <span>Edited locally (FFmpeg): clips + voice-over + captions</span>) : x.source === 'resize' ? <span>{x.reason}</span> : x.provider ? x.provider.label : <span style={{ color: 'var(--amber)' }}>Skipped — {x.reason}</span>}</td>
            <td>{x.source === 'generate' ? (x.provider?.estCostUsd ?? '—') : 'free'}</td></tr>)}</tbody></table>}
        {paid.length > 0 && <small className="muted">Estimated media cost ≈ {money(est)}. A slot that fails the vision check may be re-generated once (Settings → Providers), at the same price each time.{p.budgetUsd ? ` Project cap ${money(p.budgetUsd)} — production pauses and asks if it would be crossed.` : ''}</small>}
        {missing.length > 0 && <Banner kind="warn">Missing keys: <b>{missing.join(', ')}</b>. Those deliverables will be marked “missing key” rather than faked. Add keys in Providers, then approve.</Banner>}
        {unresolved.length > 0 && <div><b style={{ fontWeight: 600 }}>Unresolved after {p.iterations.length} round(s)</b><Issues issues={unresolved} /></div>}
        <div className="hstack" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Btn kind="primary" onClick={() => void decide('approve')} disabled={!!busy}>{busy === 'approve' ? 'Approving…' : blocked.length ? 'Send back to fix the claims' : 'Approve & produce'}</Btn>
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
  const color: Record<AssetDto['status'], string> = { pending: 'var(--dim)', generating: 'var(--cyan)', ready: 'var(--teal)', failed: 'var(--red)', missing_key: 'var(--amber)', skipped: 'var(--dim)', stale: 'var(--amber)' };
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
            {a.vision && <span style={{ color: a.vision.skipped ? 'var(--dim)' : a.vision.ok ? 'var(--teal)' : 'var(--amber)' }} title={a.vision.issues.map((x) => `${x.severity}: ${x.detail}`).join('\n')}>{a.vision.skipped ? a.vision.note : a.vision.ok ? `Vision check passed${a.attempts > 1 ? ` after ${a.attempts} attempts` : ''}` : `Vision check: ${a.vision.issues.map((x) => x.detail).join('; ')}`}</span>}
            {a.status === 'stale' && <span style={{ color: 'var(--amber)' }}>Out of date after your edit — re-made once you approve</span>}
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
        <KeyFigures items={[{ label: 'Assets ready', value: `${r.assets.filter((a) => a.status === 'ready').length}/${r.assets.length}` }, { label: 'Critique rounds', value: r.iterations.length }, { label: 'Model calls', value: r.modelCalls }, { label: 'Model cost', value: money(r.costUsd) }, ...(r.spendUsd !== undefined ? [{ label: 'Total spend (est.)', value: money(r.spendUsd) }] : [])]} />
        {r.aiDisclosure && <Banner kind="warn">{r.aiDisclosure}</Banner>}
        {r.missingKeys.length > 0 && <Banner kind="warn">Not produced for lack of keys: {r.missingKeys.join(', ')}</Banner>}
        {r.assets.some((a) => a.url) && <div className="hstack" style={{ flexWrap: 'wrap', gap: 8 }}>{r.assets.filter((a) => a.url).map((a) => <a key={a.id} className="btn" href={a.url!} target="_blank" rel="noreferrer noopener">{a.kind} file</a>)}</div>}
        {r.look && <small className="muted">Look every shot followed: {r.look}</small>}
        {r.review && r.review.total > 0 && <Review review={r.review} />}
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
        <div key={e.id} className="hstack" style={{ gap: 8, alignItems: 'baseline' }}><Tag>{KIND_LABEL[e.kind] ?? e.kind}</Tag><span>{e.label}{e.date && <small className="muted"> · {e.date}</small>}</span>{e.url && <a href={e.url} target="_blank" rel="noreferrer noopener" className="muted" style={{ fontSize: 12 }}>source</a>}</div>))}</div>
        : <Banner kind="warn">No grounded evidence for this brand yet — concepts are marked with low evidence scores. Run research first for stronger, cited ideas.</Banner>}
      {pack.gaps.length > 0 && <div style={{ marginTop: 12 }}><b style={{ fontWeight: 600 }}>Gaps</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{pack.gaps.map((g) => <li key={g.key}><span>{g.label}</span>{g.detail && <small className="muted"> — {g.detail}</small>}</li>)}</ul></div>}
    </Card>
  );
}

/** The attention checklist: observable checks on the script, each with its source. Never shown as a score or a forecast. */
function Review({ review }: { review: RetentionReview }) {
  const open = review.checks.filter((c) => c.status === 'fail');
  return (
    <details className="cs-review" style={{ marginTop: 12 }} open={open.length > 0}>
      <summary><b style={{ fontWeight: 600 }}>Attention checklist</b> <small className="muted">{review.passed} of {review.total} passed</small></summary>
      <div className="stack" style={{ gap: 6, marginTop: 8 }}>
        {review.checks.map((c) => <div key={c.key} className="issue"><Tag color={c.status === 'pass' ? '#0f7a24' : c.status === 'fail' ? '#a35a00' : '#6b7280'}>{c.status === 'pass' ? 'yes' : c.status === 'fail' ? 'not yet' : 'n/a'}</Tag><span><b>{c.label}</b> — {c.why}{c.fix && <span className="muted"> {c.fix}</span>} <small className="dim">({c.source})</small></span></div>)}
        <small className="muted">{review.note}</small>
      </div>
    </details>
  );
}

function Checks({ claims, policy }: { claims: ClaimFinding[]; policy: PolicyFinding[] }) {
  return (
    <Card title="Claims, policy and rights">
      <div className="stack" style={{ gap: 8 }}>
        {claims.map((c, i) => <div key={i} className="issue"><Tag color={c.supported ? '#0f7a24' : '#c23526'}>{c.supported ? 'supported' : 'blocked'}</Tag><span><b>{c.category} claim</b> — “{c.sentence}”{c.support ? <small className="muted"> Evidence: {c.support}</small> : <small className="muted"> No evidence states this. Health, money and comparison claims need evidence or they cannot be produced.</small>}</span></div>)}
        {policy.map((f) => <div key={f.key} className="issue"><Tag color={POL[f.severity]}>{f.severity}</Tag><span>{f.detail} <span className="muted">{f.fix}</span></span></div>)}
      </div>
    </Card>
  );
}

function EditBox({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct(); const [text, setText] = useState('');
  const go = () => run('edit', () => studio.edit(b, p.id, text.trim()), 'Edit applied').then(() => { setText(''); reload(); });
  return (
    <Card title="Edit in plain words">
      <div className="stack" style={{ gap: 8 }}>
        <small className="muted">Only the parts you mention change (e.g. “make the hook a question”, “shorter caption”, “warmer visuals”); everything else stays word for word. {p.status === 'completed' ? 'If the edit touches visuals or the voice-over, only the affected files are re-made — after you approve again.' : 'The approval request is replaced with the edited script.'}</small>
        <div className="hstack" style={{ gap: 8 }}><input value={text} onChange={(e) => setText(e.target.value)} maxLength={800} placeholder="What should change?" aria-label="Edit instruction" onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length >= 4) void go(); }} />
          <Btn kind="primary" onClick={() => void go()} disabled={text.trim().length < 4 || busy === 'edit'}>{busy === 'edit' ? 'Editing…' : 'Apply'}</Btn></div>
      </div>
    </Card>
  );
}

function Schedule({ b, p }: { b: string; p: CreativeProjectDto }) {
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab); const [url, setUrl] = useState('');
  const go = () => run('sched', () => studio.schedule(b, p.id, { mediaUrl: url.trim() || null }), 'Draft created').then(() => setTab('calendar'));
  return (
    <Card title="Publish">
      <div className="stack" style={{ gap: 8 }}>
        <small className="muted">Creates a draft with this caption and hashtags. Scheduling it then asks for your approval of the exact post; after it goes out, results are collected automatically after 1, 3 and 7 days (needs Zernio) and feed the next ideas. Zernio needs the media at a public https link.</small>
        <div className="hstack" style={{ gap: 8 }}><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Public https link to the media (optional)" aria-label="Media URL" />
          <Btn kind="primary" onClick={() => void go()} disabled={busy === 'sched'}>Create draft</Btn></div>
      </div>
    </Card>
  );
}

/** Rebuild the finished video from the clips and voice-over already made (free, FFmpeg only; asks approval first). */
function Reassemble({ b, p, reload }: { b: string; p: CreativeProjectDto; reload: () => void }) {
  const { busy, run } = useAct();
  const go = () => run('reassemble', () => studio.reassemble(b, p.id), 'Approval requested: approve it to rebuild the video (free)').then(reload);
  return (
    <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
      <small className="muted grow">Rebuild the final video from the clips and voice-over already made, with the latest captions, timing and sound level. Nothing is generated again or charged.</small>
      <Btn small onClick={() => void go()} disabled={busy === 'reassemble'}>Rebuild video (free)</Btn>
    </div>
  );
}

/** A finished project with parts that failed: re-make only those, optionally with another provider (asks approval first). */
function RetryParts({ b, p, broken, reload }: { b: string; p: CreativeProjectDto; broken: AssetDto[]; reload: () => void }) {
  const { busy, run } = useAct(); const [provs, setProvs] = useState<MediaProvider[]>([]); const [pick, setPick] = useState<Record<string, string>>({});
  useEffect(() => { studio.mediaProviders().then(setProvs).catch(() => setProvs([])); }, []);
  const kinds = [...new Set(broken.map((a) => a.kind))].filter((k): k is 'image' | 'video' | 'audio' => k === 'image' || k === 'video' || k === 'audio');
  const go = () => run('retry-parts', () => studio.retryParts(b, p.id, Object.keys(pick).length ? pick : undefined), 'Approval requested — nothing is made until you approve').then(reload);
  return (
    <Banner kind="warn">
      <div className="stack" style={{ gap: 8 }}>
        <span>{broken.length} part{broken.length === 1 ? '' : 's'} didn't finish: {broken.map((a) => `${a.meta.slot ?? a.kind} (${a.error ?? (a.status === 'missing_key' ? 'no API key' : 'skipped')})`).join('; ')}. You can make just {broken.length === 1 ? 'that part' : 'those parts'} again — finished parts are kept and not paid for again. You'll see the cost and approve first.</span>
        <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
          {kinds.map((k) => { const opts = provs.filter((x) => x.kind === k && x.enabled && x.configured); return opts.length > 1 ? (
            <label key={k} className="hstack" style={{ gap: 6 }}><small>{k} with</small>
              <select value={pick[k] ?? ''} onChange={(e) => setPick((s) => { const n = { ...s }; if (e.target.value) n[k] = e.target.value; else delete n[k]; return n; })}>
                <option value="">same as before</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.label} ({o.estCostUsd})</option>)}
              </select></label>) : null; })}
          <Btn small kind="primary" onClick={() => void go()} disabled={busy === 'retry-parts'}>Retry failed parts</Btn>
        </div>
      </div>
    </Banner>
  );
}
