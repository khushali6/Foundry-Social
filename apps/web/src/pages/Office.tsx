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

/**
 * The team, as data: each teammate's real status, what they are doing and on which task, and whether something of theirs
 * is waiting for you. Everything here comes from presence, workflows and approvals; nothing is simulated.
 */
function TeamList() {
  const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const presence = useStore((s) => s.presence);
  const selected = useStore((s) => s.selectedAgent); const workflows = useStore((s) => s.workflows); const approvals = useStore((s) => s.approvals);
  if (!order.length) return null;
  const taskTitle = (wfId?: string | null, taskId?: string | null) => (wfId && taskId ? workflows[wfId]?.tasks.find((t) => t.id === taskId)?.title ?? null : null);
  return (
    <ul className="op-team" aria-label="Team status">
      {order.map((id) => {
        const a = agents[id]; const p = presence[id]; if (!a) return null;
        const st = p?.paused ? 'paused' : p?.status ?? 'idle'; const meta = STATUS_META[st]; const busy = !['idle', 'paused'].includes(st);
        const task = taskTitle(p?.workflowId, p?.taskId); const waiting = approvals.filter((x) => x.agentId === id && x.status === 'pending').length;
        return (
          <li key={id}>
            <button className={`op-mate${selected === id ? ' on' : ''}`} style={{ ['--tc' as string]: TEAM_COLOR[id] ?? 'var(--line-2)', ['--sc' as string]: meta.color }}
              onClick={() => useStore.getState().selectAgent(selected === id ? null : id, selected !== id)} aria-pressed={selected === id}>
              <span className="op-av"><Avatar id={id} name={a.name} size={36} /><i aria-hidden /></span>
              <span className="op-t">
                <span className="op-n"><b>{a.name}</b><span className="muted">{a.title || a.role}</span></span>
                <span className="op-s"><span className="op-st">{meta.label}</span>{busy && p?.since && <span className="dim"> · {rel(p.since)}</span>}</span>
                {busy && (p?.caption || task) && <span className="op-c">{p?.caption ?? task}{task && p?.caption && p.caption !== task ? <span className="dim"> · {task}</span> : null}</span>}
              </span>
              {waiting > 0 && <span className="op-need" aria-label={`${waiting} waiting for your approval`}>Needs you</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** My AI Team: the 3D office beside one panel that says what is happening, who is doing it, and what needs you. */
export function OfficePage() {
  const [scene, setScene] = useState(() => !lightMode());
  useTick(5000);
  if (!backdropCache) backdropCache = backdropUrl();
  const wf = useStore((s) => activeWorkflow(s.workflows)); const events = useStore((s) => s.events); const agents = useStore((s) => s.agents); const order = useStore((s) => s.order);
  const selected = useStore((s) => s.selectedAgent); const setTab = useStore((s) => s.setTab); const quality = useStore((s) => s.quality); const showLabels = useStore((s) => s.showLabels);
  const brandId = useStore((s) => s.activeBrandId); const rev = useStore((s) => s.intelRev); const toast = useStore((s) => s.toast); const setupRequired = useStore((s) => s.setupRequired);
  const pending = useStore((s) => s.approvals.filter((a) => a.status === 'pending').length);
  const [busy, setBusy] = useState(false);
  const { data: an, reload } = useAsync(() => api.analytics().catch(() => null), [rev]);
  const { data: runs } = useAsync(() => (brandId ? intelApi.runs(brandId).catch(() => []) : Promise.resolve([])), [brandId, rev]);
  const run = (runs ?? [])[0] && ['queued', 'running', 'needs_input', 'paused'].includes((runs ?? [])[0].status) ? (runs ?? [])[0] : null;
  const { data: projects } = useAsync(() => (brandId ? studio.projects(brandId).catch(() => []) : Promise.resolve([])), [brandId, rev]);
  const proj = (projects ?? []).find((p) => ACTIVE_PROJECT.includes(p.status)) ?? null;
  const nm = (id: string | null) => (id ? agents[id]?.name ?? id : 'Foundry');
  const live = useMemo(() => { const out: { e: FoundryEvent; line: string }[] = []; for (let i = events.length - 1; i >= 0 && out.length < 20; i--) { const e = events[i]; if (!LIVE_TYPES.has(e.type)) continue; const line = liveLine(e, nm); if (line) out.push({ e, line }); } return out; }, [events, agents]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (a: 'pause' | 'resume' | 'stop') => { if (!wf) return; setBusy(true); try { await api.wfAction(wf.id, a); await useStore.getState().refreshWorkflows(); reload(); } catch (e) { toast({ kind: 'error', title: `Could not ${a} the mission`, body: (e as Error).message }); } finally { setBusy(false); } };
  const running = wf && ['planning', 'running', 'needs_attention'].includes(wf.status); const paused = wf?.status === 'paused';
  const runDone = run ? run.stages.filter((s) => !['pending', 'running'].includes(s.status)).length : 0;
  const cur = wf ? wf.tasks.find((t) => t.status === 'running') ?? wf.tasks.find((t) => t.status === 'waiting_approval') : null;
  const u = an?.usage; const tok = u ? u.totals.inputTokens + u.totals.outputTokens : 0; const finished = an ? an.tasks.done + an.tasks.failed : 0;
  const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
  return (
    <div className={`office${selected ? ' inspecting' : ''}`}>
      <div className={`office-stage${scene ? '' : ' lite'}`} style={{ backgroundImage: `url(${backdropCache})` }}>
        <div className="scene">{scene ? <Suspense fallback={null}><OfficeScene /></Suspense> : (
          <div className="office-light"><Btn onClick={() => setScene(true)}>Show the 3D office (about 1.4 MB)</Btn></div>
        )}</div>
        {scene && <div className="hud hud-controls" role="toolbar" aria-label="Camera">
          <select aria-label="Focus a teammate" value="" onChange={(e) => e.target.value && useStore.getState().selectAgent(e.target.value, true)}><option value="">Focus…</option>{order.map((id) => <option key={id} value={id}>{agents[id]?.name}</option>)}</select>
          <Btn small kind="ghost" icon="reset" title="Reset camera" ariaLabel="Reset camera" onClick={() => useStore.getState().resetCamera()} />
          <Btn small kind="ghost" icon="zoomout" title="Zoom out" ariaLabel="Zoom out" onClick={() => useStore.getState().zoomBy(1 / 1.25)} /><Btn small kind="ghost" icon="zoomin" title="Zoom in" ariaLabel="Zoom in" onClick={() => useStore.getState().zoomBy(1.25)} />
          <span className="sep" />
          <Btn small kind="ghost" pressed={showLabels} onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))}>Labels</Btn>
          <Btn small kind="ghost" pressed={quality === 'high'} title="Reflections, shadows and ambient occlusion" onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')}>Effects</Btn>
        </div>}
      </div>

      <aside className="office-panel" aria-label="Team workspace">
        <section className="op-now" aria-label="Current work">
          <span className="op-k">{proj ? 'Project' : wf ? 'Mission' : run ? 'Brand research' : 'Now'}</span>
          {proj ? <><b className="op-title">{proj.title}</b><Progress value={(PROJECT_STEPS.indexOf(proj.status) + 1) / PROJECT_STEPS.length} /><span className="op-row"><span>{PROJECT_LABEL[proj.status] ?? proj.status}</span><button className="linkbtn" onClick={() => useStore.getState().openProject(proj.id)}>{proj.status === 'awaiting_approval' ? 'Review' : 'Open'}</button></span></>
            : wf ? <><b className="op-title">{wf.title}</b><Progress value={wf.progress} /><span className="op-row"><span>{Math.round(wf.progress * 100)}%{cur ? ` · ${cur.title.slice(0, 40)}` : ` · ${wf.status.replace('_', ' ')}`}</span></span></>
            : run ? <><b className="op-title">{run.stages.find((s) => s.status === 'running')?.title ?? (run.status === 'needs_input' ? 'Needs your input' : 'Starting')}</b><Progress value={runDone / run.stages.length} /><span className="op-row"><span>{runDone} of {run.stages.length} stages</span><button className="linkbtn" onClick={() => setTab('research')}>Open</button></span></>
            : <><b className="op-title">Nothing running</b><span className="op-sub">Run a brief and the team starts on it.{setupRequired ? ' No AI model is connected, so the built-in rules are used.' : ''}</span></>}
          <div className="op-actions">
            {running ? <Btn small icon="pause" disabled={busy} onClick={() => void act('pause')}>Pause</Btn> : paused ? <Btn small kind="primary" icon="play" disabled={busy} onClick={() => void act('resume')}>Resume</Btn> : <Btn small kind="primary" icon="play" onClick={() => useStore.getState().requestCompose()}>Run a brief</Btn>}
            {wf && <Btn small kind="ghost" icon="stop" disabled={busy} onClick={async () => { if (await ask('Stop this mission? Work in progress is cancelled.')) void act('stop'); }}>Stop</Btn>}
            {pending > 0 && <button className="op-pending" onClick={() => setTab('approvals')}>{pending} waiting for approval</button>}
          </div>
        </section>

        <section className="op-sec" aria-labelledby="op-team-h">
          <h2 id="op-team-h" className="op-h">Team</h2>
          <TeamList />
        </section>

        <section className="op-sec op-feed" aria-labelledby="op-act-h">
          <div className="op-h-row"><h2 id="op-act-h" className="op-h">Activity</h2><button className="linkbtn" onClick={() => setTab('activity')}>All activity</button></div>
          {live.length === 0 ? <p className="op-empty">No activity yet. Task starts, hand-offs, approvals and results appear here as they happen.</p>
            : <ul aria-live="polite">{live.map(({ e, line }) => <li key={e.seq}><i style={{ ['--c' as string]: COLOR[e.type] }} /><span>{line}</span><time dateTime={e.ts}>{rel(e.ts)}</time></li>)}</ul>}
        </section>

        {finished > 0 && <dl className="op-stats" aria-label="Totals"><div><dt>Tasks done</dt><dd>{Math.round((an?.tasks.successRate ?? 0) * 100)}%</dd></div><div><dt>Avg task</dt><dd>{an?.tasks.avgDurationMs ? dur(an.tasks.avgDurationMs) : '—'}</dd></div><div><dt>Tokens</dt><dd>{fmtTok(tok)}</dd></div><div><dt>Cost</dt><dd>{u ? money(u.totals.costUsd) : '—'}</dd></div></dl>}
      </aside>
      {selected && <div className="office-drawer"><AgentPanel id={selected} /></div>}
    </div>
  );
}
