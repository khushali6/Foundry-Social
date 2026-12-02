import { useEffect, useState } from 'react';
import type { FailureClusterDto, ProposalDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Drawer, Empty, Loading, Modal, Section, Tag, ago, fmtDate, useAsync } from '../ui';
import { Page } from '../intel/common';

const SRC: Record<string, string> = { review_issue: '#c58fb3', recovery: '#e3b45f', task_failure: '#e57f78', tool_error: '#6fb0e8', eval_failure: '#74c7e6', security: '#e57f78' };
const PST: Record<string, string> = { draft: '#8a99ab', evaluating: '#74c7e6', evaluated: '#74c7e6', pending_approval: '#e3b45f', rejected: '#e57f78', deployed: '#5fc9b8', rolled_back: '#e08e5c' };
const STEPS = ['draft', 'evaluated', 'pending_approval', 'deployed'];
const lbl = (s: string) => s.replace(/_/g, ' ');

export function DiffView({ diff }: { diff: { path: string; from: unknown; to: unknown }[] }) {
  if (!diff.length) return <p className="muted">No differences.</p>;
  return <div className="diff" role="table" aria-label="Configuration changes">{diff.map((d) => <div key={d.path} className="diff-row" role="row"><div className="diff-path mono">{d.path}</div><div className="diff-del mono">− {JSON.stringify(d.from)}</div><div className="diff-add mono">+ {JSON.stringify(d.to)}</div></div>)}</div>;
}

export function ImprovementLab() {
  const clusters = useAsync(() => api.clusters(), []); const proposals = useAsync(() => api.proposals(), []); const toast = useStore((s) => s.toast); const events = useStore((s) => s.events.length); const agents = useStore((s) => s.agents);
  const [open, setOpen] = useState<string | null>(null); const [ev, setEv] = useState<FailureClusterDto | null>(null);
  useEffect(() => { proposals.reload(); }, [events]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = (proposals.data ?? []).some((p) => p.status === 'evaluating'); useEffect(() => { if (!busy) return; const t = setInterval(proposals.reload, 2000); return () => clearInterval(t); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const propose = async (c: FailureClusterDto) => { try { const p = await api.propose(c.id); proposals.reload(); setEv(null); setOpen((p as { id?: string })?.id ?? null); toast({ kind: 'success', title: 'Proposal drafted', body: 'Nothing is deployed until you approve it.' }); } catch (e) { toast({ kind: 'warn', title: 'No proposal', body: (e as Error).message }); } };
  const cur = (proposals.data ?? []).find((p) => p.id === open);
  return (
    <Page title="Improvement" sub="Repeated failures become evidence-backed harness changes: cluster, diagnose, propose a bounded change, regression-test it against the current version on identical inputs, then you approve. Agents can never edit their own harness, and proposals cannot touch tools, network or safety settings.">
      <Section title="Proposal queue" sub="Nothing is deployed without your approval.">
        {!proposals.data ? <Loading /> : !proposals.data.length ? <Card><Empty compact title="No proposals">Draft one from a recurring failure below.</Empty></Card> :
          <DataTable label="Proposals" rows={proposals.data} rowKey={(p) => p.id} onRow={(p) => setOpen(p.id)} selectedKey={open} pageSize={8} cols={[
            { key: 't', header: 'Proposal', render: (p) => <b style={{ fontWeight: 600 }}>{p.title}</b> },
            { key: 's', header: 'Status', render: (p) => <Tag color={PST[p.status]}>{lbl(p.status)}</Tag> },
            { key: 'p', header: 'Progress', render: (p) => <Pipeline p={p} /> },
            { key: 'c', header: 'Created', render: (p) => ago(p.createdAt) }]} />}
      </Section>
      <Section title="Failure clusters" sub="Live work, last 90 days. Grouped by recurring cause.">
        {!clusters.data ? <Loading label="Analysing…" /> : !clusters.data.length ? <Card><Empty compact title="No failures recorded">Nothing to improve yet.</Empty></Card> :
          <DataTable label="Failure clusters" rows={clusters.data} rowKey={(c) => c.id} onRow={setEv} pageSize={8} cols={[
            { key: 'k', header: 'Failure', render: (c) => <div><b style={{ fontWeight: 600, textTransform: 'capitalize' }}>{lbl(c.kind)}</b><div className="dim" style={{ fontSize: 12.5, maxWidth: 520 }}>{c.hypothesis}</div></div> },
            { key: 'src', header: 'Source', render: (c) => <Tag color={SRC[c.source]}>{lbl(c.source)}</Tag> },
            { key: 'a', header: 'Agent', render: (c) => (c.agentId ? agents[c.agentId]?.name ?? c.agentId : '—') },
            { key: 'n', header: 'Count', num: true, sort: (a, b) => a.count - b.count, render: (c) => <b style={{ color: c.count >= 3 ? 'var(--red)' : 'inherit' }}>{c.count}×</b> },
            { key: 'l', header: 'Last seen', render: (c) => ago(c.lastSeen) },
            { key: 'f', header: '', render: (c) => (c.actionable ? <Btn small onClick={() => void propose(c)}>Draft a fix</Btn> : <span className="dim">not fixable by harness</span>) }]} />}
      </Section>
      {ev && <Drawer title={<span style={{ textTransform: 'capitalize' }}>{lbl(ev.kind)}</span>} sub={`${ev.count} occurrence${ev.count === 1 ? '' : 's'} · last ${ago(ev.lastSeen)}`} onClose={() => setEv(null)} footer={ev.actionable ? <Btn kind="primary" onClick={() => void propose(ev)}>Draft a fix</Btn> : undefined}>
        <div className="stack lg"><p style={{ margin: 0, lineHeight: 1.6 }}>{ev.hypothesis}</p>
          <div><h4 className="sh">Evidence</h4><div className="stack sm">{ev.examples.map((e, i) => <div key={i} className="evid"><div className="dim" style={{ fontSize: 12 }}>{ago(e.ts)}{e.traceId && <> · <button className="linkbtn" onClick={() => useStore.getState().openTrace(e.traceId!)}>open trace</button></>}</div><div style={{ marginTop: 4 }}>{e.text}</div></div>)}</div></div></div></Drawer>}
      {cur && <ProposalDrawer key={cur.id} p={cur} onClose={() => setOpen(null)} reload={proposals.reload} />}
    </Page>
  );
}

function Pipeline({ p }: { p: ProposalDto }) {
  const idx = p.status === 'rolled_back' ? 3 : Math.max(0, STEPS.indexOf(p.status === 'evaluating' || p.status === 'rejected' ? 'draft' : p.status));
  return <div className="pipe" aria-label={`Stage ${idx + 1} of 4`}>{STEPS.map((s, i) => <i key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''} title={lbl(s)} />)}</div>;
}

function ProposalDrawer({ p, onClose, reload }: { p: ProposalDto; onClose: () => void; reload: () => void }) {
  const toast = useStore((s) => s.toast); const models = useAsync(() => api.providers(), []); const suites = useAsync(() => api.suites(), []); const [model, setModel] = useState(''); const [guards, setGuards] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<'eval' | 'rollback' | null>(null);
  const diff = useAsync(() => (p.candidateVersionId ? api.diff(p.baseVersionId, p.candidateVersionId) : Promise.resolve([])), [p.id, p.candidateVersionId]);
  const act = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast({ kind: 'success', title: ok }); reload(); } catch (e) { toast({ kind: 'error', title: 'Failed', body: (e as Error).message }); } finally { setBusy(false); setAsk(null); } };
  const c = p.comparison as (typeof p.comparison & { aTotals?: { passRate: number; cases: number }; bTotals?: { passRate: number } }) | null; const regress = (c?.regressions?.length ?? 0) > 0;
  return (
    <Drawer wide title={p.title} sub={`${lbl(p.status)} · ${fmtDate(p.createdAt)}`} onClose={onClose}
      footer={<>
        {p.status === 'draft' && <><Btn disabled={busy || !!p.regressionSuiteId} onClick={() => void act(() => api.genRegression(p.id), 'Regression suite generated')}>1 · Generate regression suite</Btn><Btn kind="primary" disabled={busy || !p.regressionSuiteId} onClick={() => setAsk('eval')}>2 · Evaluate</Btn></>}
        {p.status === 'evaluating' && <Tag color="#74c7e6">evaluating: two suite runs</Tag>}
        {p.status === 'evaluated' && <><Btn disabled={busy} onClick={() => void act(() => api.evaluateProposal(p.id, { modelConfigId: model || null }), 'Re-evaluating')}>Re-evaluate</Btn><Btn kind="primary" disabled={busy} onClick={() => void act(() => api.requestApproval(p.id), 'Sent to the approval inbox')}>3 · Request approval</Btn></>}
        {p.status === 'pending_approval' && <Btn kind="primary" onClick={() => useStore.getState().setTab('approvals')}>Open Approvals</Btn>}
        {p.status === 'deployed' && <Btn kind="danger" disabled={busy} onClick={() => setAsk('rollback')}>Roll back</Btn>}</>}>
      <div className="stack lg">
        <Pipeline p={p} />
        <div><h4 className="sh">Why</h4><p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{p.rationale}</p></div>
        <div><h4 className="sh">Proposed change</h4>{p.candidateVersionId ? (diff.data ? <DiffView diff={diff.data} /> : <Loading />) : <p className="muted">No candidate version yet.</p>}</div>
        {p.status === 'draft' && <Card title="Evaluation settings"><div className="stack">
          <label className="field"><span>Model for baseline and candidate</span><select value={model} onChange={(e) => setModel(e.target.value)}><option value="">Each agent's own model</option>{(models.data?.models ?? []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
          <label className="field"><span>Also check these suites for regressions</span><select value="" onChange={(e) => e.target.value && setGuards((g) => [...new Set([...g, e.target.value])])}><option value="">{guards.length ? `${guards.length} guard suite(s) selected, add another…` : 'Add a guard suite…'}</option>{(suites.data ?? []).filter((s) => s.id !== p.regressionSuiteId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div></Card>}
        {c?.aTotals && <Banner kind={regress ? 'bad' : 'ok'}><div><b>Measured on {c.aTotals.cases} identical case(s):</b> baseline {Math.round(c.aTotals.passRate * 100)}% → candidate {Math.round((c.bTotals?.passRate ?? 0) * 100)}% · token change {c.tokenDelta}<br />Improved: {c.improvements?.length || 'none'} · Regressions: {c.regressions?.length ? c.regressions.join(', ') : 'none'}</div></Banner>}
        {p.monitor && <Banner kind={p.monitor.verdict === 'worse' ? 'bad' : undefined}><div><b>Post-deployment monitor:</b> {lbl(p.monitor.verdict)}<br /><span className="dim">{p.monitor.note}</span></div></Banner>}
      </div>
      {ask === 'eval' && <Modal label="Run evaluation" onClose={() => setAsk(null)}><h3>Run the evaluation?</h3><p className="muted">This runs the regression suite twice (baseline and candidate) with real model calls and spends credits. Tools run against fixtures only.</p><div className="modal-f"><Btn onClick={() => setAsk(null)}>Cancel</Btn><Btn kind="primary" onClick={() => void act(() => api.evaluateProposal(p.id, { modelConfigId: model || null, guardSuiteIds: guards }), 'Evaluation started')}>Run evaluation</Btn></div></Modal>}
      {ask === 'rollback' && <Modal label="Roll back" onClose={() => setAsk(null)}><h3>Restore the previous version?</h3><p className="muted">New tasks will use the version that was active before this proposal.</p><div className="modal-f"><Btn onClick={() => setAsk(null)}>Cancel</Btn><Btn kind="danger" onClick={() => void act(() => api.rollbackProposal(p.id), 'Rolled back')}>Roll back</Btn></div></Modal>}
    </Drawer>
  );
}
