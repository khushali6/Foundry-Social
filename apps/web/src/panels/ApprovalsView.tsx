import { useState } from 'react';
import type { ApprovalDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Tag, ago, useAsync } from '../ui';

const ST: Record<string, string> = { approved: '#34d399', rejected: '#f87171', changes_requested: '#fbbf24', pending: '#a78bfa' };

export function ApprovalsView() {
  const pending = useStore((s) => s.approvals); const agents = useStore((s) => s.agents); const workflows = useStore((s) => s.workflows);
  const { data: all, reload } = useAsync(() => api.approvals('all'), [pending.length]);
  const history = (all ?? []).filter((a) => a.status !== 'pending');
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Approval inbox</h2><div className="sub">Agents stop and wait here before doing anything you've marked as “Approval required”. The backend will not execute the action until you decide.</div></div>
      {pending.length === 0 ? <Card><Empty>✓ Nothing waiting for you.</Empty></Card> : pending.map((a) => <ApprovalCard key={a.id} a={a} agentName={agents[a.agentId]?.name ?? a.agentId} workflow={a.workflowId ? workflows[a.workflowId]?.title : undefined} onDone={reload} />)}
      <Card title="Decision history">{history.length === 0 ? <Empty>No decisions yet.</Empty> : <table className="t"><thead><tr><th>When</th><th>Agent</th><th>Request</th><th>Decision</th><th>Comment</th></tr></thead><tbody>{history.map((a) => <tr key={a.id}><td>{ago(a.resolvedAt)}</td><td>{agents[a.agentId]?.name ?? a.agentId}</td><td>{a.title}</td><td><Tag color={ST[a.status]}>{a.status.replace('_', ' ')}</Tag></td><td className="muted">{a.decisionComment ?? ''}</td></tr>)}</tbody></table>}</Card>
    </div></div>
  );
}

function ApprovalCard({ a, agentName, workflow, onDone }: { a: ApprovalDto; agentName: string; workflow?: string; onDone: () => void }) {
  const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const toast = useStore((s) => s.toast); const esc = a.kind === 'escalation';
  const decide = async (d: 'approve' | 'reject' | 'request_changes') => {
    if (d === 'request_changes' && !comment.trim()) { toast({ kind: 'warn', title: 'Describe the changes you want first' }); return; }
    setBusy(true); try { await api.decide(a.id, d, comment.trim() || undefined); useStore.setState((s) => ({ approvals: s.approvals.filter((x) => x.id !== a.id) })); onDone(); } catch (e) { toast({ kind: 'error', title: 'Could not record decision', body: (e as Error).message }); } finally { setBusy(false); }
  };
  const act = a.proposedAction as { tool?: string; args?: Record<string, unknown> }; const harness = a.kind === 'harness_change'; const regress = harness && a.description.includes('REGRESSES');
  return (
    <Card title={<span>{harness ? '🧬 Harness change' : esc ? '⚠ Escalation' : '✋ Action approval'} · {harness ? 'Improvement loop' : agentName}</span>} right={<small>{ago(a.createdAt)}</small>}>
      <h3 style={{ fontSize: 16, textTransform: 'none', letterSpacing: 0, color: 'var(--text)', marginBottom: 6 }}>{a.title}</h3>
      {workflow && <div className="muted" style={{ marginBottom: 8, fontSize: 12.5 }}>Workflow: {workflow}</div>}
      <pre className="block">{a.description}</pre>
      {!esc && act.tool && <div style={{ marginTop: 10 }}><small>PROPOSED ACTION</small><div className="hstack" style={{ marginTop: 4 }}><Tag color="#fbbf24">{act.tool}</Tag></div><pre className="block" style={{ marginTop: 6 }}>{JSON.stringify(act.args, null, 2)}</pre></div>}
      <div className="stack" style={{ marginTop: 12 }}>
        <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={esc ? 'Optional guidance (required for “Request changes”)…' : 'Comment or requested changes (required for “Request changes”)…'} />
        <div className="hstack"><Btn kind="primary" disabled={busy || (regress && !comment.trim())} title={regress && !comment.trim() ? 'This change regresses on some cases — write a comment acknowledging that to approve' : undefined} onClick={() => decide('approve')}>{harness ? '✓ Approve & deploy' : esc ? '↻ Approve — retry / accept' : '✓ Approve'}</Btn><Btn disabled={busy} onClick={() => decide('request_changes')}>✎ Request changes</Btn><Btn kind="danger" disabled={busy} onClick={() => decide('reject')}>✕ {esc ? 'Stop workflow' : 'Reject'}</Btn>{!harness && <Btn kind="ghost" onClick={() => useStore.getState().focus(a.agentId)}>◎ Show {agentName}</Btn>}{harness && <Btn kind="ghost" onClick={() => useStore.getState().setTab('improve')}>Open in Improvement Lab →</Btn>}</div>
      </div>
    </Card>
  );
}
