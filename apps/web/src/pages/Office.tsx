import { lazy, Suspense, useMemo, useState } from 'react';
import type { FoundryEvent } from '@foundry/shared';
import { api } from '../api';
import { intel as intelApi } from '../intel/api';
import { studio } from '../studio/api';
import { useStore } from '../store';
import { activeWorkflow } from '../Shell';
import { backdropUrl } from '../office/materials';
import { STATUS_META } from '../office/status';
import { AgentPanel } from '../panels/AgentPanel';
import { I } from '../icons';
import { Avatar, TEAM_COLOR } from '../xray/brand';
import { Btn, Progress, dur, money, useAsync, useTick, ask } from '../ui';

const OfficeScene = lazy(() => import('../office/OfficeScene').then((m) => ({ default: m.OfficeScene })));
let backdropCache = '';
/** Phones and data-saver connections skip the 3D scene (about 1.4 MB) until asked; the office still works without it. */
const lightMode = () => { try { return matchMedia('(max-width: 760px)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData; } catch { return false; } };
const LIVE_TYPES = new Set(['agent.task_started', 'agent.task_completed', 'agent.task_failed', 'approval.requested', 'approval.resolved', 'workflow.completed', 'workflow.failed', 'workflow.needs_attention', 'deliverable.created', 'task.revision_requested', 'agent.message_created', 'research.updated']);
const COLOR: Record<string, string> = { 'agent.task_failed': 'var(--red)', 'workflow.failed': 'var(--red)', 'approval.requested': 'var(--amber)', 'workflow.needs_attention': 'var(--amber)', 'agent.task_completed': 'var(--teal)', 'workflow.completed': 'var(--teal)' };

/** One short, factual line per real event. */
function liveLine(e: FoundryEvent, nm: (id: string | null) => string): string | null {
  const p = e.payload as Record<string, any>; const who = nm(e.agentId);
  const t = (x: unknown, n = 44) => { const v = String(x ?? ''); return v.length > n ? `${v.slice(0, n - 1)}…` : v; };
  switch (e.type) {
    case 'agent.task_started': return `${who} started “${t(p.title)}”`;
    case 'agent.task_completed': return `${who} completed “${t(p.title)}”`;
    case 'agent.task_failed': return `${who} failed “${t(p.title)}”`;
    case 'task.revision_requested': return `${who} requested a revision`;
    case 'approval.requested': return `${who} is waiting for your approval`;
    case 'approval.resolved': return `You ${String(p.decision).replace('_', ' ')} “${t(p.approval?.title, 32)}”`;
    case 'deliverable.created': return `${who} delivered “${t(p.title, 36)}”`;
    case 'workflow.completed': return `Mission complete: ${t(p.title, 36)}`;
    case 'workflow.failed': return 'Mission failed';
    case 'workflow.needs_attention': return 'Mission needs your decision';
    case 'research.updated': return p.status === 'running' ? null : `Research run ${String(p.status).replace('_', ' ')}`;
    case 'agent.message_created': { const m = p.message; if (!m || m.from === 'user' || !['task_assignment', 'help_request', 'review_request', 'feedback'].includes(m.type)) return null; return `${nm(m.from)} → ${m.to === 'user' ? 'you' : nm(m.to)}: ${String(m.type).replace(/_/g, ' ')}`; }
    default: return null;
  }
}
const rel = (iso: string) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`; };

const ACTIVE_PROJECT = ['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'awaiting_approval', 'producing', 'qa'];
const PROJECT_STEPS = ['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'awaiting_approval', 'producing', 'qa', 'completed'];
const PROJECT_LABEL: Record<string, string> = { queued: 'Queued', gathering: 'Noah · gathering evidence', ideating: 'Mira · pitching concepts', scripting: 'Mira · writing the script', critiquing: 'Ava · reviewing', awaiting_approval: 'Waiting for your approval', producing: 'Leo · producing', qa: 'Ava · quality check' };

/** The team roster: one chip per teammate with their live status and what they are doing right now. Click to inspect. */
function Roster() {
  const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const presence = useStore((s) => s.presence); const selected = useStore((s) => s.selectedAgent);
  if (!order.length) return null;
  return (
    <nav className="hud hud-roster" aria-label="Your AI team">
      {order.map((id) => {
        const a = agents[id]; const p = presence[id]; if (!a) return null;
        const st = p?.paused ? 'paused' : p?.status ?? 'idle'; const meta = STATUS_META[st];
        const busy = !['idle', 'paused'].includes(st);
        return (
          <button key={id} className={`rs${selected === id ? ' on' : ''}${busy ? ' busy' : ''}`} style={{ ['--tc' as string]: TEAM_COLOR[id] ?? 'var(--cyan)', ['--sc' as string]: meta.color }} onClick={() => useStore.getState().selectAgent(selected === id ? null : id, selected !== id)} aria-pressed={selected === id} title={`${a.name} · ${a.title || a.role} · ${meta.label}${p?.caption ? ` — ${p.caption}` : ''}`}>
            <span className="rs-av"><Avatar id={id} name={a.name} size={34} /><i /></span>
            <span className="rs-t"><b>{a.name}</b><small>{p?.caption && busy ? p.caption : meta.label}</small></span>
          </button>
        );
      })}
    </nav>
  );
}

/** Home: the cinematic Office is the product. Panels are compact, solid and stay out of the characters' way. */
export function OfficePage() {
  const [scene, setScene] = useState(() => !lightMode());
  useTick(5000);
  if (!backdropCache) backdropCache = backdropUrl();
  const wf = useStore((s) => activeWorkflow(s.workflows)); const events = useStore((s) => s.events); const agents = useStore((s) => s.agents); const order = useStore((s) => s.order);
  const selected = useStore((s) => s.selectedAgent); const setTab = useStore((s) => s.setTab); const quality = useStore((s) => s.quality); const showLabels = useStore((s) => s.showLabels);
  const brandId = useStore((s) => s.activeBrandId); const rev = useStore((s) => s.intelRev); const toast = useStore((s) => s.toast); const setupRequired = useStore((s) => s.setupRequired);
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 1000); const [busy, setBusy] = useState(false);
  const { data: an, reload } = useAsync(() => api.analytics().catch(() => null), [rev]);
  const { data: runs } = useAsync(() => (brandId ? intelApi.runs(brandId).catch(() => []) : Promise.resolve([])), [brandId, rev]);
  const run = (runs ?? [])[0] && ['queued', 'running', 'needs_input', 'paused'].includes((runs ?? [])[0].status) ? (runs ?? [])[0] : null;
  const { data: projects } = useAsync(() => (brandId ? studio.projects(brandId).catch(() => []) : Promise.resolve([])), [brandId, rev]);
  const proj = (projects ?? []).find((p) => ACTIVE_PROJECT.includes(p.status)) ?? null;
  const nm = (id: string | null) => (id ? agents[id]?.name ?? id : 'Foundry');
  const live = useMemo(() => { const out: { e: FoundryEvent; line: string }[] = []; for (let i = events.length - 1; i >= 0 && out.length < 12; i--) { const e = events[i]; if (!LIVE_TYPES.has(e.type)) continue; const line = liveLine(e, nm); if (line) out.push({ e, line }); } return out; }, [events, agents]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (a: 'pause' | 'resume' | 'stop') => { if (!wf) return; setBusy(true); try { await api.wfAction(wf.id, a); await useStore.getState().refreshWorkflows(); reload(); } catch (e) { toast({ kind: 'error', title: `Could not ${a} the mission`, body: (e as Error).message }); } finally { setBusy(false); } };
  const running = wf && ['planning', 'running', 'needs_attention'].includes(wf.status); const paused = wf?.status === 'paused';
  const runDone = run ? run.stages.filter((s) => !['pending', 'running'].includes(s.status)).length : 0;
  const cur = wf ? wf.tasks.find((t) => t.status === 'running') ?? wf.tasks.find((t) => t.status === 'waiting_approval') : null;
  const u = an?.usage; const tok = u ? u.totals.inputTokens + u.totals.outputTokens : 0; const finished = an ? an.tasks.done + an.tasks.failed : 0;
  const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
  return (
    <div className={`office${selected ? ' inspecting' : ''}`} style={{ backgroundImage: `url(${backdropCache})` }}>
      <div className="scene">{scene ? <Suspense fallback={null}><OfficeScene /></Suspense> : (
        <div style={{ position: 'absolute', left: '50%', top: '38%', transform: 'translateX(-50%)', zIndex: 2 }}><button className="btn" onClick={() => setScene(true)}>Show the 3D office (about 1.4 MB)</button></div>
      )}</div>

      <section className="hud hud-mission" aria-label="Current project">
        <span className="k">{proj ? 'Project' : wf ? 'Mission' : run ? 'Brand research' : 'Studio'}</span>
        {proj ? <><span className="t">{proj.title}</span><Progress value={(PROJECT_STEPS.indexOf(proj.status) + 1) / PROJECT_STEPS.length} /><span className="row"><span>{PROJECT_LABEL[proj.status] ?? proj.status}</span><button className="linkbtn" onClick={() => useStore.getState().openProject(proj.id)}>{proj.status === 'awaiting_approval' ? 'Review' : 'Open'}</button></span></>
        : wf ? <><span className="t">{wf.title}</span><Progress value={wf.progress} /><span className="row"><span>{Math.round(wf.progress * 100)}%</span><span>{cur ? cur.title.slice(0, 34) : wf.status.replace('_', ' ')}</span></span></>
          : run ? <><span className="t">{run.stages.find((s) => s.status === 'running')?.title ?? (run.status === 'needs_input' ? 'Needs your input' : 'Starting…')}</span><Progress value={runDone / run.stages.length} /><span className="row"><span>{runDone}/{run.stages.length} stages</span><button className="linkbtn" onClick={() => setTab('research')}>Open</button></span></>
          : <><span className="t">Your team is ready.</span><span className="sub">No active project. Press Run with a short brief and the team takes it from there.</span>{setupRequired && <span className="row" style={{ color: 'var(--amber)', fontFamily: 'var(--font)' }}>No AI model connected</span>}</>}
        {finished > 0 && <div className="hud-stats" aria-label="Team statistics"><span>Success <b>{Math.round((an?.tasks.successRate ?? 0) * 100)}%</b></span><span>Avg task <b>{an?.tasks.avgDurationMs ? dur(an.tasks.avgDurationMs) : '—'}</b></span><span>Tokens <b>{fmtTok(tok)}</b></span><span>Cost <b>{u ? money(u.totals.costUsd) : '—'}</b></span></div>}
      </section>

      <button className="iconbtn hud hud-toggle" style={{ display: open ? 'none' : undefined }} onClick={() => setOpen(true)} aria-label="Show activity"><I n="pulse" /></button>
      <section className={`hud hud-activity${open ? ' open' : ''}`} aria-label="Live activity" style={{ display: open ? undefined : 'none' }}>
        <header><span>Activity</span><span className="hstack" style={{ gap: 2 }}><button className="linkbtn" onClick={() => setTab('activity')}>All</button><Btn small kind="ghost" icon="x" ariaLabel="Hide activity" onClick={() => setOpen(false)} /></span></header>
        {live.length === 0 ? <div className="hud-empty">Nothing yet. Agent activity appears here as it happens.</div> : <ul>{live.map(({ e, line }) => <li key={e.seq}><i style={{ ['--c' as string]: COLOR[e.type] }} /><span>{line}</span><time>{rel(e.ts)}</time></li>)}</ul>}
      </section>

      <div className="office-dock">
      <div className="hud hud-controls" role="toolbar" aria-label="Office controls">
        {running ? <Btn small kind="ghost" icon="pause" disabled={busy} onClick={() => void act('pause')}>Pause</Btn> : paused ? <Btn small kind="primary" icon="play" disabled={busy} onClick={() => void act('resume')}>Resume</Btn> : <Btn small kind="primary" icon="play" onClick={() => useStore.getState().requestCompose()}>Run</Btn>}
        <Btn small kind="ghost" icon="stop" disabled={busy || !wf} onClick={async () => { if (await ask('Stop this mission? Work in progress is cancelled.')) void act('stop'); }}>Stop</Btn>
        <span className="sep" />
        <select aria-label="Focus an agent" value="" onChange={(e) => e.target.value && useStore.getState().selectAgent(e.target.value, true)}><option value="">Focus agent…</option>{order.map((id) => <option key={id} value={id}>{agents[id]?.name} · {STATUS_META[useStore.getState().presence[id]?.status ?? 'idle'].label}</option>)}</select>
        <Btn small kind="ghost" icon="reset" title="Reset camera" onClick={() => useStore.getState().resetCamera()} />
        <Btn small kind="ghost" icon="zoomout" title="Zoom out" onClick={() => useStore.getState().zoomBy(1 / 1.25)} /><Btn small kind="ghost" icon="zoomin" title="Zoom in" onClick={() => useStore.getState().zoomBy(1.25)} />
        <span className="sep" />
        <Btn small kind="ghost" title="Toggle name labels" onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))}>{showLabels ? 'Labels on' : 'Labels off'}</Btn>
        <Btn small kind="ghost" title={quality === 'high' ? 'Reflections, shadows and ambient occlusion are on' : 'Effects are off'} onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')}>{quality === 'high' ? 'Effects on' : 'Effects off'}</Btn>
      </div>

      <Roster />
      </div>
      {selected && <div className="office-drawer"><AgentPanel id={selected} /></div>}
    </div>
  );
}
