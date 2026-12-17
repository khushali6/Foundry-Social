import { useMemo, useState } from 'react';
import type { FoundryEvent } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Empty, ago } from '../ui';
import { Avatar } from '../xray/brand';
import { Page } from '../intel/common';

type Cat = 'all' | 'messages' | 'tasks' | 'tools' | 'models' | 'problems' | 'approvals' | 'deliverables';
const CAT_OF = (t: string): Cat => t.startsWith('security.') ? 'problems' : t.startsWith('agent.message') || t === 'agent.banter' ? 'messages' : t.startsWith('tool.') ? 'tools' : t.startsWith('model.') ? 'models' : t.startsWith('approval.') ? 'approvals' : t.startsWith('recovery.') || t === 'agent.task_failed' || t === 'budget.exceeded' || t === 'workflow.failed' || t === 'workflow.needs_attention' ? 'problems' : t.startsWith('deliverable') ? 'deliverables' : 'tasks';
const WORD: Record<Cat, string> = { all: 'All', messages: 'Message', tasks: 'Task', tools: 'Tool', models: 'Model', problems: 'Problem', approvals: 'Approval', deliverables: 'Deliverable' };
const LABEL: Record<Cat, string> = { all: 'All', messages: 'Messages', tasks: 'Tasks', tools: 'Tools', models: 'Models', problems: 'Problems', approvals: 'Approvals', deliverables: 'Deliverables' };
const dayOf = (ts: string) => { const d = new Date(ts); const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); };
const clock = (ts: string) => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const SKIP = new Set(['agent.status_changed', 'agent.moved', 'task.updated', 'task.created', 'agent.updated', 'memory.changed', 'model.call_started', 'tool.started', 'intel.updated', 'job.updated']);

export function describe(e: FoundryEvent, nm: (id: string | null) => string): string {
  const p = e.payload as Record<string, any>; const who = nm(e.agentId);
  switch (e.type) {
    case 'agent.message_created': { const m = p.message; return `${m.from === 'user' ? 'Owner' : nm(m.from)} → ${m.to === 'user' ? 'Owner' : nm(m.to)} (${String(m.type).replace(/_/g, ' ')}): ${m.content}`; }
    case 'agent.task_started': return `${who} started “${p.title}”${p.attempt > 1 ? ` (attempt ${p.attempt})` : ''}`;
    case 'agent.task_completed': return `${who} completed “${p.title}”${p.verdict ? ` — verdict: ${p.verdict}` : ''}${p.summary ? ` · ${p.summary}` : ''}`;
    case 'agent.task_failed': return `${who} failed “${p.title}” — ${p.kind}: ${p.error}`;
    case 'task.revision_requested': return `${who} must revise their work (round ${p.round}, ${p.issues} issue(s))`;
    case 'workflow.created': return `Workflow created: ${p.workflow?.title ?? ''}`; case 'workflow.plan_created': return `${who} produced a plan: ${p.title} (${(p.tasks as unknown[]).length} tasks)`;
    case 'workflow.completed': return `Workflow completed: ${p.title}`; case 'workflow.failed': return `Workflow failed: ${p.reason}`; case 'workflow.needs_attention': return `Workflow needs attention (${p.reason}${p.kind ? `: ${p.kind}` : ''})`;
    case 'workflow.paused': return 'Workflow paused'; case 'workflow.resumed': return 'Workflow resumed'; case 'workflow.cancelled': return 'Workflow stopped by owner'; case 'workflow.started': return `Workflow started: ${p.objective}`;
    case 'tool.completed': return `${who} used ${p.tool} (${p.level}) → ${p.summary}`; case 'tool.failed': return `${who}: ${p.tool} failed — ${p.error}`; case 'tool.denied': return `${who}: ${p.tool} was not executed (${p.reason})`;
    case 'model.call_completed': return `${who || 'System'} called ${p.model} for ${p.purpose} — ${(p.inputTokens + p.outputTokens).toLocaleString()} tokens${p.tokensReported ? '' : ' (estimated)'} in ${p.latencyMs}ms`; case 'model.call_failed': return `${who || 'System'}: model ${p.model} failed — ${p.kind}: ${p.error}`;
    case 'approval.requested': return `${who} requests approval: ${p.approval.title}`; case 'approval.resolved': return `Owner ${String(p.decision).replace('_', ' ')}: ${p.approval.title}`;
    case 'recovery.started': return `Recovery (${String(p.strategy).replace(/_/g, ' ')}) for ${who || 'system'}: ${p.detail ?? p.error}`; case 'recovery.completed': return `Recovery ${String(p.strategy).replace(/_/g, ' ')} → ${p.status}${p.detail ? `: ${p.detail}` : ''}`;
    case 'security.injection_suspected': return `Suspicious instruction-like content flagged for ${who} (${(p.patterns as string[] | undefined)?.join(', ') ?? ''}) — treated as data`; case 'security.blocked': return `Security: ${String(p.kind).replace(/_/g, ' ')}${p.tool ? ` — ${p.tool}` : ''}${p.reasons ? ` (${(p.reasons as string[]).join('; ')})` : ''}`; case 'security.kill_switch': return p.killed ? 'KILL SWITCH ENGAGED' : 'Kill switch released';
    case 'harness.version_changed': return `Harness ${String(p.kind).replace('_', ' ')} "${p.refId}" → v${p.version} (${p.reason})`; case 'eval.run_updated': return `Evaluation run ${p.status}${p.passRate !== undefined ? ` — ${Math.round(Number(p.passRate) * 100)}% pass` : ''}`; case 'improvement.updated': return 'Improvement proposal updated'; case 'replay.completed': return `Replay ${p.status} (same result: ${String(p.sameResult)})`;
    case 'agent.banter': return `${who} → ${nm(p.to)}, small talk: ${/^[“"]/.test(String(p.text)) ? p.text : `“${p.text}”`}`;
    case 'deliverable.created': return `${who} produced deliverable “${p.title}” (${p.kind})`; case 'budget.exceeded': return `Budget limit: ${p.message}`; case 'system.notice': return String(p.message);
    case 'agent.mood_changed': return `${who} is ${p.mood ?? 'calm'}${p.reason ? ` · ${p.reason}` : ''}`;
    default: return e.type.replace(/[._]/g, ' ');
  }
}

export function ActivityView() {
  const events = useStore((s) => s.events); const agents = useStore((s) => s.agents); const workflows = useStore((s) => s.workflows);
  const [cat, setCat] = useState<Cat>('all'); const [agent, setAgent] = useState(''); const [wf, setWf] = useState(''); const [more, setMore] = useState<FoundryEvent[] | null>(null); const [talk, setTalk] = useState(false);
  const nm = (id: string | null) => (id ? agents[id]?.name ?? id : '');
  const merged = useMemo(() => { const m = new Map<number, FoundryEvent>(); for (const e of [...(more ?? []), ...events]) m.set(e.seq, e); return [...m.values()].sort((a, b) => b.seq - a.seq); }, [events, more]);
  const rows = merged.filter((e) => !SKIP.has(e.type) && (cat === 'all' || CAT_OF(e.type) === cat) && (!agent || e.agentId === agent) && (!wf || e.workflowId === wf) && (talk || e.type !== 'agent.banter')).slice(0, 400);
  const groups = useMemo(() => { const g = new Map<string, FoundryEvent[]>(); for (const e of rows) { const k = dayOf(e.ts); g.set(k, [...(g.get(k) ?? []), e]); } return [...g.entries()]; }, [rows]);
  const cats: Cat[] = ['all', 'messages', 'tasks', 'tools', 'models', 'problems', 'approvals', 'deliverables'];
  return (
    <Page title="Activity" sub="Every message, task, tool call, model call, approval and error, as it happens.">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Category">{cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} aria-pressed={cat === c} onClick={() => setCat(c)}>{LABEL[c]}</button>)}</div>
        <select style={{ width: 150 }} value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Filter by agent"><option value="">All agents</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select style={{ width: 220 }} value={wf} onChange={(e) => setWf(e.target.value)} aria-label="Filter by workflow"><option value="">All workflows</option>{Object.values(workflows).map((w) => <option key={w.id} value={w.id}>{w.title.slice(0, 40)}</option>)}</select>
        <label className="hstack act-talk" title="Idle chat between teammates, written from templates. It is not work."><input type="checkbox" checked={talk} onChange={(e) => setTalk(e.target.checked)} /> Small talk</label>
        <Btn small onClick={async () => setMore(await api.events({ limit: 1000 }))}>Load earlier</Btn>
      </div>
      {rows.length === 0 ? <div className="card"><Empty art="activity" compact>No activity yet.</Empty></div> : <div className="act-log">{groups.map(([day, list]) => (
        <section key={day} className="act-day" aria-label={day}><h3>{day}</h3><ol>{list.map((e) => { const c = CAT_OF(e.type); return (
          <li key={e.seq} className={`act-row c-${c}`}>
            <time dateTime={e.ts} title={ago(e.ts)}>{clock(e.ts)}</time>
            <span className="act-who">{e.agentId && agents[e.agentId] ? <Avatar id={e.agentId} name={agents[e.agentId].name} size={22} /> : <i className="act-sys" aria-hidden="true" />}</span>
            <span className="act-text">{describe(e, nm)}</span>
            <span className="act-cat">{WORD[c]}</span>
          </li>); })}</ol></section>))}</div>}
    </Page>
  );
}
