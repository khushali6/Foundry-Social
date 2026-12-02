import { useMemo, useState } from 'react';
import type { FoundryEvent } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Tag, ago } from '../ui';
import { Page } from '../intel/common';

type Cat = 'all' | 'messages' | 'tasks' | 'tools' | 'models' | 'problems' | 'approvals' | 'deliverables';
const CAT_OF = (t: string): Cat => t.startsWith('security.') ? 'problems' : t.startsWith('agent.message') ? 'messages' : t.startsWith('tool.') ? 'tools' : t.startsWith('model.') ? 'models' : t.startsWith('approval.') ? 'approvals' : t.startsWith('recovery.') || t === 'agent.task_failed' || t === 'budget.exceeded' || t === 'workflow.failed' || t === 'workflow.needs_attention' ? 'problems' : t.startsWith('deliverable') ? 'deliverables' : 'tasks';
const COLOR: Record<Cat, string> = { all: '#8d9fd6', messages: '#c58fb3', tasks: '#8d9fd6', tools: '#6fb0e8', models: '#74c7e6', problems: '#e57f78', approvals: '#e3b45f', deliverables: '#5fc9b8' };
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
    case 'deliverable.created': return `${who} produced deliverable “${p.title}” (${p.kind})`; case 'budget.exceeded': return `Budget limit: ${p.message}`; case 'system.notice': return String(p.message);
    default: return e.type;
  }
}

export function ActivityView() {
  const events = useStore((s) => s.events); const agents = useStore((s) => s.agents); const workflows = useStore((s) => s.workflows);
  const [cat, setCat] = useState<Cat>('all'); const [agent, setAgent] = useState(''); const [wf, setWf] = useState(''); const [more, setMore] = useState<FoundryEvent[] | null>(null);
  const nm = (id: string | null) => (id ? agents[id]?.name ?? id : '');
  const merged = useMemo(() => { const m = new Map<number, FoundryEvent>(); for (const e of [...(more ?? []), ...events]) m.set(e.seq, e); return [...m.values()].sort((a, b) => b.seq - a.seq); }, [events, more]);
  const rows = merged.filter((e) => !SKIP.has(e.type) && (cat === 'all' || CAT_OF(e.type) === cat) && (!agent || e.agentId === agent) && (!wf || e.workflowId === wf)).slice(0, 400);
  const cats: Cat[] = ['all', 'messages', 'tasks', 'tools', 'models', 'problems', 'approvals', 'deliverables'];
  return (
    <Page title="Activity" sub="A real-time, persisted audit trail of everything your team does: messages, tasks, tool calls, model calls, errors, retries, approvals and deliverables.">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Category">{cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>
        <select style={{ width: 150 }} value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Filter by agent"><option value="">All agents</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select style={{ width: 220 }} value={wf} onChange={(e) => setWf(e.target.value)} aria-label="Filter by workflow"><option value="">All workflows</option>{Object.values(workflows).map((w) => <option key={w.id} value={w.id}>{w.title.slice(0, 40)}</option>)}</select>
        <Btn small onClick={async () => setMore(await api.events({ limit: 1000 }))}>Load earlier</Btn>
      </div>
      <Card>{rows.length === 0 ? <Empty art="activity" compact>No activity yet.</Empty> : <div className="stack" style={{ gap: 4 }}>{rows.map((e) => { const c = CAT_OF(e.type); return (
        <div key={e.seq} style={{ display: 'grid', gridTemplateColumns: '78px 100px minmax(0, 1fr)', gap: 10, padding: '6px 4px', borderBottom: '1px solid rgba(167,139,250,.1)', alignItems: 'start' }}>
          <small title={e.ts}>{ago(e.ts)}</small><Tag color={COLOR[c]}>{c}</Tag><span style={{ fontSize: 13, lineHeight: 1.45, wordBreak: 'break-word' }}>{describe(e, nm)}</span>
        </div>); })}</div>}</Card>
    </Page>
  );
}
