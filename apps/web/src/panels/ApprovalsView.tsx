import { useState } from 'react';
import type { ApprovalDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Tag, ago, useAsync } from '../ui';
import { Page } from '../intel/common';
import { Portrait } from '../art';
import { Avatar, TEAM_COLOR, hasFace } from '../xray/brand';

const ST: Record<string, string> = { approved: '#0f7a24', rejected: '#c23526', changes_requested: '#a35a00', pending: '#0a1623' };

export function ApprovalsView() {
  const pending = useStore((s) => s.approvals); const agents = useStore((s) => s.agents); const workflows = useStore((s) => s.workflows);
  const { data: all, reload } = useAsync(() => api.approvals('all'), [pending.length]);
  const history = (all ?? []).filter((a) => a.status !== 'pending'); const approved = history.filter((a) => a.status === 'approved');
  const [tab, setTab] = useState<'pending' | 'approved' | 'history'>('pending');
  const rows = tab === 'approved' ? approved : history;
  const TABS = [['pending', 'Pending', pending.length], ['approved', 'Approved', approved.length], ['history', 'History', history.length]] as const;
  return (
    <Page eyebrow="Your decisions" title="Approvals" sub="Agents stop and wait here before doing anything you have marked as “Approval required”. The backend will not execute the action until you decide.">
      <div className="ig-filters ap-tabs" role="tablist" aria-label="Approvals">{TABS.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{label}<span>{n}</span></button>)}</div>
      {tab === 'pending' ? (pending.length === 0 ? <Card><Empty art="approval" title="All clear">Nothing is waiting for your decision. Agents will stop here before any action you have marked “Approval required”.</Empty></Card> : pending.map((a) => <ApprovalCard key={a.id} a={a} agentName={agents[a.agentId]?.name ?? a.agentId} workflow={a.workflowId ? workflows[a.workflowId]?.title : undefined} onDone={reload} />))
        : <Card title={tab === 'approved' ? 'Approved' : 'Decision history'}>{rows.length === 0 ? <Empty art="approval" compact>{tab === 'approved' ? 'Nothing approved yet.' : 'No decisions yet.'}</Empty> : <table className="t"><thead><tr><th>When</th><th>Agent</th><th>Request</th><th>Decision</th><th>Comment</th></tr></thead><tbody>{rows.map((a) => <tr key={a.id}><td>{ago(a.resolvedAt)}</td><td>{agents[a.agentId]?.name ?? a.agentId}</td><td>{a.title}</td><td><Tag color={ST[a.status]}>{a.status.replace('_', ' ')}</Tag></td><td className="muted">{a.decisionComment ?? ''}</td></tr>)}</tbody></table>}</Card>}
    </Page>
  );
}

function ApprovalCard({ a, agentName, workflow, onDone }: { a: ApprovalDto; agentName: string; workflow?: string; onDone: () => void }) {
  const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const toast = useStore((s) => s.toast); const esc = a.kind === 'escalation'; const agent = useStore((s) => s.agents[a.agentId]);
  const decide = async (d: 'approve' | 'reject' | 'request_changes') => {
    if (d === 'request_changes' && !comment.trim()) { toast({ kind: 'warn', title: 'Describe the changes you want first' }); return; }
    setBusy(true); try { await api.decide(a.id, d, comment.trim() || undefined); useStore.setState((s) => ({ approvals: s.approvals.filter((x) => x.id !== a.id) })); toast({ kind: d === 'approve' ? 'success' : 'info', title: d === 'approve' ? 'Approved' : d === 'reject' ? 'Rejected' : 'Changes requested', body: a.title }); onDone(); } catch (e) { toast({ kind: 'error', title: 'Could not record decision', body: (e as Error).message }); } finally { setBusy(false); }
  };
  const act = a.proposedAction as { tool?: string; args?: Record<string, unknown> }; const harness = a.kind === 'harness_change'; const regress = harness && a.description.includes('REGRESSES');
  const kind = harness ? { t: 'Harness change', c: '#0a1623' } : esc ? { t: 'Escalation', c: '#a35a00' } : { t: 'Action approval', c: '#a35a00' };
  return (
    <section className="card approval" style={{ ['--accent' as string]: agent?.appearance.accent ?? '#a35a00' }} aria-label={`Approval: ${a.title}`}>
      <div className="hstack" style={{ gap: 14, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        {agent ? (hasFace(agent.id) ? <Avatar id={agent.id} name={agent.name} size={56} ring={TEAM_COLOR[agent.id]} /> : <Portrait look={agent.appearance} size={56} />) : <span className="avatar-tile">{harness ? '⌬' : '?'}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="hstack" style={{ justifyContent: 'space-between' }}><Tag color={kind.c}>{kind.t}</Tag><small className="mono">{ago(a.createdAt)}</small></div>
          <h3 style={{ fontSize: 18, margin: '6px 0 2px', color: 'var(--hi)' }}>{harness ? a.title : `${agentName}: ${a.title}`}</h3>
          {workflow && <div className="muted" style={{ fontSize: 12.5 }}>Workflow · {workflow}</div>}
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 14, gridTemplateColumns: !esc && act.tool ? '1.2fr 1fr' : '1fr' }}>
        <div><small className="lbl">Context</small><pre className="block" style={{ marginTop: 6 }}>{a.description}</pre></div>
        {!esc && act.tool && <div><small className="lbl">Action details</small><div className="hstack" style={{ margin: '6px 0' }}><Tag color="#a35a00">{act.tool}</Tag></div><pre className="block">{JSON.stringify(act.args, null, 2)}</pre></div>}
      </div>
      <div className="stack" style={{ marginTop: 14, gap: 10 }}>
        <input value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Comment" placeholder={esc ? 'Optional guidance (required for “Request changes”)…' : 'Comment or requested changes (required for “Request changes”)…'} />
        <div className="hstack"><Btn kind="primary" disabled={busy || (regress && !comment.trim())} title={regress && !comment.trim() ? 'This change regresses on some cases — write a comment acknowledging that to approve' : undefined} onClick={() => decide('approve')}>{harness ? '✓ Approve & deploy' : esc ? '↻ Approve — retry / accept' : '✓ Approve'}</Btn><Btn kind="danger" disabled={busy} onClick={() => decide('reject')}>Reject</Btn><Btn disabled={busy} onClick={() => decide('request_changes')}>Request changes</Btn></div>
      </div>
    </section>
  );
}
