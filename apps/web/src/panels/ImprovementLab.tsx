import { useEffect, useState } from 'react';
import type { FailureClusterDto, ProposalDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Tag, ago, useAsync } from '../ui';

const SRC: Record<string, string> = { review_issue: '#f472b6', recovery: '#fbbf24', task_failure: '#f87171', tool_error: '#60a5fa', eval_failure: '#22d3ee', security: '#ef4444' };
const PST: Record<string, string> = { draft: '#94a3b8', evaluating: '#60a5fa', evaluated: '#22d3ee', pending_approval: '#fbbf24', rejected: '#f87171', deployed: '#34d399', rolled_back: '#fb923c' };

export function ImprovementLab() {
  const clusters = useAsync(() => api.clusters(), []); const proposals = useAsync(() => api.proposals(), []); const toast = useStore((s) => s.toast); const events = useStore((s) => s.events.length);
  useEffect(() => { proposals.reload(); }, [events]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = (proposals.data ?? []).some((p) => p.status === 'evaluating'); useEffect(() => { if (!busy) return; const t = setInterval(proposals.reload, 2000); return () => clearInterval(t); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const propose = async (c: FailureClusterDto) => { try { await api.propose(c.id); proposals.reload(); toast({ kind: 'success', title: 'Proposal drafted', body: 'Nothing is deployed — evaluate it first.' }); } catch (e) { toast({ kind: 'warn', title: 'No proposal', body: (e as Error).message }); } };
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Improvement Lab</h2><div className="sub">Turns repeated failures into evidence-backed harness changes: cluster the failures → diagnose → propose a bounded change → regression-test it against the current version on identical inputs → <b>you approve</b> → deploy → monitor → roll back if it gets worse. Agents can never edit their own harness, and proposals cannot touch tools, network or safety settings.</div></div>
      <Card title="Failure clusters (live work, last 90 days)">
        {!clusters.data ? <Empty art="lab" compact>Analysing…</Empty> : clusters.data.length === 0 ? <Empty art="lab" compact>No failures recorded — nothing to improve yet.</Empty> : <div className="stack" style={{ gap: 8 }}>{clusters.data.map((c) => <ClusterRow key={c.id} c={c} onPropose={() => propose(c)} />)}</div>}
      </Card>
      <Card title="Proposals">{!proposals.data?.length ? <Empty art="lab" compact>No proposals. Draft one from a recurring cluster above.</Empty> : <div className="stack">{proposals.data.map((p) => <Proposal key={p.id} p={p} reload={proposals.reload} />)}</div>}</Card>
    </div></div>
  );
}

function ClusterRow({ c, onPropose }: { c: FailureClusterDto; onPropose: () => void }) {
  const [open, setOpen] = useState(false); const agents = useStore((s) => s.agents);
  return (
    <div className="list-item" style={{ cursor: 'default' }}>
      <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <span className="hstack"><Tag color={SRC[c.source]}>{c.source.replace('_', ' ')}</Tag><b>{c.kind.replace(/_/g, ' ')}</b>{c.agentId && <Tag>{agents[c.agentId]?.name ?? c.agentId}</Tag>}<Tag color={c.count >= 3 ? '#f87171' : '#94a3b8'}>{c.count}×</Tag><small>last {ago(c.lastSeen)}</small></span>
        <span className="hstack"><Btn small onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Evidence'}</Btn>{c.actionable ? <Btn small kind="primary" onClick={onPropose}>Draft a fix</Btn> : <Tag>not fixable by harness</Tag>}</span>
      </div>
      <div className="muted" style={{ fontSize: 12.5 }}>{c.hypothesis}</div>
      {open && c.examples.map((e, i) => <div key={i} className="msg"><div className="who">{ago(e.ts)}{e.traceId && <a href="#" onClick={(ev) => { ev.preventDefault(); useStore.getState().openTrace(e.traceId!); }}>open trace →</a>}</div>{e.text}</div>)}
    </div>
  );
}

function Proposal({ p, reload }: { p: ProposalDto; reload: () => void }) {
  const toast = useStore((s) => s.toast); const models = useAsync(() => api.providers(), []); const suites = useAsync(() => api.suites(), []); const [model, setModel] = useState(''); const [guards, setGuards] = useState<string[]>([]); const [show, setShow] = useState(false); const [busy, setBusy] = useState(false);
  const diff = useAsync(() => (show && p.candidateVersionId ? api.diff(p.baseVersionId, p.candidateVersionId) : Promise.resolve([])), [show, p.id]);
  const act = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast({ kind: 'success', title: ok }); reload(); } catch (e) { toast({ kind: 'error', title: 'Failed', body: (e as Error).message }); } finally { setBusy(false); } };
  const c = p.comparison as (typeof p.comparison & { aTotals?: { passRate: number; cases: number }; bTotals?: { passRate: number } }) | null;
  const steps = ['draft', 'evaluated', 'pending_approval', 'deployed']; const idx = p.status === 'rolled_back' ? 3 : Math.max(0, steps.indexOf(p.status === 'evaluating' ? 'draft' : p.status === 'rejected' ? 'draft' : p.status));
  return (
    <div className="list-item" style={{ cursor: 'default' }}>
      <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><b>{p.title}</b><span className="hstack"><Tag color={PST[p.status]}>{p.status.replace('_', ' ')}</Tag><small>{ago(p.createdAt)}</small></span></div>
      <div className="hstack" style={{ fontSize: 12 }}>{steps.map((s, i) => <span key={s} style={{ color: i <= idx ? 'var(--text)' : 'var(--dim)', fontWeight: i === idx ? 700 : 400 }}>{i > 0 && '→ '}{s.replace('_', ' ')} </span>)}</div>
      <pre className="block" style={{ maxHeight: 130 }}>{p.rationale}</pre>
      <div className="hstack"><Btn small onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'} proposed change</Btn>{p.regressionSuiteId && <Tag color="#22d3ee">regression suite generated</Tag>}</div>
      {show && (diff.data?.length ? <pre className="block">{diff.data.map((d) => `${d.path}\n  − ${JSON.stringify(d.from)}\n  + ${JSON.stringify(d.to)}`).join('\n')}</pre> : <div className="muted">Loading…</div>)}
      {c && c.aTotals && <div className="banner" style={{ color: 'var(--text)', background: (c.regressions?.length ?? 0) ? 'rgba(248,113,113,.1)' : 'rgba(52,211,153,.08)', borderColor: (c.regressions?.length ?? 0) ? 'rgba(248,113,113,.5)' : 'rgba(52,211,153,.4)', flexDirection: 'column', alignItems: 'flex-start' }}>
        <div><b>Measured on {c.aTotals.cases} identical case(s):</b> baseline {Math.round(c.aTotals.passRate * 100)}% → candidate {Math.round((c.bTotals?.passRate ?? 0) * 100)}% · tokens Δ {c.tokenDelta}</div>
        <div>Improved: {c.improvements?.length ? c.improvements.length : 'none'} · <b style={{ color: c.regressions?.length ? 'var(--bad)' : undefined }}>Regressions: {c.regressions?.length ? c.regressions.join(', ') : 'none'}</b></div></div>}
      {p.monitor && <div className="banner" style={{ color: 'var(--text)', flexDirection: 'column', alignItems: 'flex-start', borderColor: p.monitor.verdict === 'worse' ? 'rgba(248,113,113,.5)' : undefined }}><div><b>Post-deployment monitor:</b> <Tag color={{ improved: '#34d399', no_change: '#94a3b8', worse: '#f87171', insufficient_data: '#fbbf24' }[p.monitor.verdict]}>{p.monitor.verdict.replace('_', ' ')}</Tag></div><div className="muted">{p.monitor.note}</div></div>}
      <div className="hstack">
        {p.status === 'draft' && <><Btn small disabled={busy || !!p.regressionSuiteId} onClick={() => act(() => api.genRegression(p.id), 'Regression suite generated')}>1 · Generate regression suite</Btn>
          <select style={{ width: 200 }} value={model} onChange={(e) => setModel(e.target.value)} title="Model used for both baseline and candidate"><option value="">Agents' own models</option>{(models.data?.models ?? []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
          <select style={{ width: 190 }} multiple={false} value="" onChange={(e) => e.target.value && setGuards((g) => [...new Set([...g, e.target.value])])} title="Also check these suites for regressions"><option value="">＋ Guard suite…</option>{(suites.data ?? []).filter((s) => s.id !== p.regressionSuiteId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{guards.length > 0 && <Tag>{guards.length} guard suite(s)</Tag>}
          <Btn small kind="primary" disabled={busy || !p.regressionSuiteId} onClick={() => { if (confirm('Evaluation runs the regression suite twice (baseline + candidate) with REAL model calls and spends credits. Continue?')) void act(() => api.evaluateProposal(p.id, { modelConfigId: model || null, guardSuiteIds: guards }), 'Evaluation started'); }}>2 · Evaluate (baseline vs candidate)</Btn></>}
        {p.status === 'evaluating' && <Tag color="#60a5fa">evaluating… (two suite runs)</Tag>}
        {p.status === 'evaluated' && <><Btn small kind="primary" disabled={busy} onClick={() => act(() => api.requestApproval(p.id), 'Sent to the approval inbox')}>3 · Request approval</Btn><Btn small disabled={busy} onClick={() => act(() => api.evaluateProposal(p.id, { modelConfigId: model || null }), 'Re-evaluating')}>Re-evaluate</Btn></>}
        {p.status === 'pending_approval' && <><Tag color="#fbbf24">waiting for you in the Approvals inbox</Tag><Btn small onClick={() => useStore.getState().setTab('approvals')}>Open inbox →</Btn></>}
        {p.status === 'deployed' && <Btn small kind="danger" disabled={busy} onClick={() => confirm('Restore the previous version?') && act(() => api.rollbackProposal(p.id), 'Rolled back')}>↩ Roll back</Btn>}
      </div>
    </div>
  );
}
