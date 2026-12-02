import { useEffect, useState } from 'react';
import { ASSERTION_TYPES, type Assertion, type EvalCaseDto, type EvalComparisonDto, type EvalRunDto, type EvalSuiteDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Drawer, Empty, Field, KeyFigures, Loading, Modal, Progress, Section, Tabs, Tag, ago, dur, fmtDate, money, useAsync, ask } from '../ui';
import { Page } from '../intel/common';

export function EvalLab() {
  const suites = useAsync(() => api.suites(), []); const runs = useAsync(() => api.evalRuns(), []); const [sel, setSel] = useState<string | null>(null); const toast = useStore((s) => s.toast);
  const suite = suites.data?.find((s) => s.id === sel) ?? suites.data?.[0];
  const running = (runs.data ?? []).some((r) => r.status === 'running');
  useEffect(() => { if (!running) return; const t = setInterval(runs.reload, 1500); return () => clearInterval(t); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cmp, setCmp] = useState<EvalComparisonDto | null>(null); const [pick, setPick] = useState<string[]>([]);
  const [ask, setAsk] = useState(false); const [name, setName] = useState(''); const [openRun, setOpenRun] = useState<string | null>(null);
  const create = async () => { try { const x = await api.createSuite({ name, description: '' }); setSel(x.id); setAsk(false); setName(''); suites.reload(); } catch (e) { toast({ kind: 'error', title: 'Could not create', body: (e as Error).message }); } };
  const rs = runs.data ?? [];
  return (
    <Page title="Evaluation Lab" sub="Repeatable benchmarks run through the real agent loop in isolation: fixture-backed network, scratch files, no external effects, your memory untouched. Deterministic assertions decide pass or fail; an optional model judge adds a separate, labelled score. Every number comes from an actual run."
      right={<Btn kind="primary" onClick={() => setAsk(true)}>New suite</Btn>}>
      <div className="split" style={{ gridTemplateColumns: '300px minmax(0, 1fr)' }}>
        <div className="plist" style={{ position: 'static', maxHeight: 'none' }} role="list" aria-label="Suites">
          {(suites.data ?? []).map((s) => <button key={s.id} role="listitem" className={s.id === suite?.id ? 'on' : ''} onClick={() => setSel(s.id)}><div><b>{s.name}</b><small className="dim" style={{ display: 'block' }}>{s.cases.length} case{s.cases.length === 1 ? '' : 's'} · {s.hash}</small></div></button>)}
          {!suites.data?.length && <p className="muted">No suites yet.</p>}
        </div>
        {suite ? <SuiteView key={suite.id} suite={suite} reload={suites.reload} onRun={runs.reload} /> : <Card><Empty title="No suite selected" action={<Btn kind="primary" onClick={() => setAsk(true)}>Create a suite</Btn>}>A suite is a set of tasks with assertions that decide pass or fail.</Empty></Card>}
      </div>
      <Section title="Runs" sub="Tick two runs of the same suite to see what regressed and what improved." right={<Btn kind="primary" disabled={pick.length !== 2} onClick={async () => setCmp(await api.compareRuns(pick[0], pick[1]))}>Compare selected</Btn>}>
        {!rs.length ? <Card><Empty compact title="No runs yet">Run a suite above. Runs call your configured model, so nothing starts automatically.</Empty></Card> :
          <DataTable label="Evaluation runs" rows={rs} rowKey={(r) => r.id} pageSize={10} onRow={(r) => setOpenRun(r.id)} cols={[
            { key: 'p', header: '', width: 44, render: (r) => <input type="checkbox" aria-label={`Select ${r.label}`} checked={pick.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => setPick((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p.slice(-1), r.id]))} /> },
            { key: 'l', header: 'Run', render: (r) => <b style={{ fontWeight: 600 }}>{r.label}</b> },
            { key: 's', header: 'Status', render: (r) => <Tag color={RUN_C[r.status]}>{r.status}</Tag> },
            { key: 'pr', header: 'Pass rate', num: true, render: (r) => (r.totals ? <b style={{ color: r.totals.passRate === 1 ? 'var(--teal)' : r.totals.passRate === 0 ? 'var(--red)' : 'var(--amber)' }}>{Math.round(r.totals.passRate * 100)}% <span className="dim" style={{ fontWeight: 400 }}>({r.totals.passed}/{r.totals.cases})</span></b> : '—') },
            { key: 'tk', header: 'Tokens', num: true, render: (r) => (r.totals ? r.totals.tokens.toLocaleString() : '—') },
            { key: 'c', header: 'Cost', num: true, render: (r) => (r.totals && r.totals.costUsd > 0 ? money(r.totals.costUsd) : '—') },
            { key: 'ev', header: 'Evaluator', render: (r) => r.evaluatorVersion }, { key: 'w', header: 'Started', render: (r) => ago(r.startedAt) },
            { key: 'a', header: '', render: (r) => (r.status === 'running' ? <Btn small onClick={async () => { await api.cancelEval(r.id); runs.reload(); }}>Cancel</Btn> : null) }]} />}
      </Section>
      {cmp && <Comparison c={cmp} onClose={() => setCmp(null)} />}
      {openRun && <RunDrawer id={openRun} onClose={() => setOpenRun(null)} />}
      {ask && <Modal label="New suite" onClose={() => setAsk(false)}><h3>New suite</h3><div style={{ marginTop: 16 }}><Field label="Name"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim().length > 1 && void create()} /></Field></div><div className="modal-f"><Btn onClick={() => setAsk(false)}>Cancel</Btn><Btn kind="primary" disabled={name.trim().length < 2} onClick={() => void create()}>Create</Btn></div></Modal>}
    </Page>
  );
}

function RunDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useAsync(() => api.evalRun(id), [id]); const run = data;
  return <Drawer wide title={run?.label ?? 'Run'} sub={run && `${run.status} · ${fmtDate(run.startedAt)} · ${run.evaluatorVersion}`} onClose={onClose}>
    {!run ? <Loading /> : <div className="stack lg">
      {run.error && <Banner kind="warn">{run.error}</Banner>}
      {run.totals && <KeyFigures items={[{ label: 'Pass rate', value: `${Math.round(run.totals.passRate * 100)}%`, note: `${run.totals.passed} of ${run.totals.cases}` }, { label: 'Tokens', value: run.totals.tokens.toLocaleString() }, { label: 'Avg steps', value: run.totals.avgSteps.toFixed(1) }, { label: 'Cost', value: run.totals.costUsd > 0 ? money(run.totals.costUsd) : '—' }]} />}
      {run.results.map((x) => <Card key={x.id} title={<span className="hstack"><Tag color={x.passed ? '#5fc9b8' : '#e57f78'}>{x.passed ? 'pass' : 'fail'}</Tag>{x.caseName}</span>} right={x.traceId ? <Btn small onClick={() => useStore.getState().openTrace(x.traceId!)}>Open trace</Btn> : undefined}>
        <div className="stack sm">{x.deterministic.map((d, i) => <div key={i} style={{ fontSize: 13.5, color: d.passed ? 'var(--teal)' : 'var(--red)' }}>{d.passed ? '✓' : '✕'} {d.label} <span className="dim">— {d.detail}</span></div>)}
          {x.judged && <div style={{ fontSize: 13.5 }}><Tag color="#74c7e6">judge {x.judged.model}</Tag> {x.judged.score.toFixed(2)}</div>}{x.error && <Banner kind="warn">{x.error}</Banner>}
          <div className="dim" style={{ fontSize: 12.5 }}>{x.steps} steps · {x.tokens.toLocaleString()} tokens · {dur(x.latencyMs)} · score {x.score.toFixed(2)}</div></div></Card>)}
    </div>}</Drawer>;
}

const RUN_C: Record<string, string> = { completed: '#5fc9b8', running: '#74c7e6', failed: '#e57f78', cancelled: '#8a99ab' };
function Comparison({ c, onClose }: { c: EvalComparisonDto; onClose: () => void }) {
  const col = c.verdict === 'regression' ? 'var(--red)' : c.verdict === 'improvement' ? 'var(--teal)' : 'var(--text-2)'; const pct = (r?: number) => `${Math.round((r ?? 0) * 100)}%`;
  return (
    <Drawer wide title="Run comparison" sub={`${c.a.label}  →  ${c.b.label}`} onClose={onClose}>
      <div className="stack lg">
        {c.a.suiteId !== c.b.suiteId && <Banner kind="bad">These runs are from different suites, so the comparison is not meaningful.</Banner>}
        <div className="cmpgrid">
          <div className="cmpcol"><span>A · {c.a.label}</span><b>{pct(c.a.totals?.passRate)}</b><small>{(c.a.totals?.tokens ?? 0).toLocaleString()} tokens · {(c.a.totals?.avgSteps ?? 0).toFixed(1)} avg steps</small></div>
          <div className="cmpcol mid"><span>Verdict (B against A)</span><b style={{ color: col, textTransform: 'capitalize' }}>{c.verdict.replace('_', ' ')}</b><small>pass rate {c.passRateDelta >= 0 ? '+' : ''}{Math.round(c.passRateDelta * 100)} pts · tokens {c.tokenDelta >= 0 ? '+' : ''}{c.tokenDelta.toLocaleString()}</small></div>
          <div className="cmpcol"><span>B · {c.b.label}</span><b>{pct(c.b.totals?.passRate)}</b><small>{(c.b.totals?.tokens ?? 0).toLocaleString()} tokens · {(c.b.totals?.avgSteps ?? 0).toFixed(1)} avg steps</small></div>
        </div>
        <div className="grid2"><Card title="Regressions"><p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Passed in A, fail in B.</p>{c.regressions.length ? <div className="stack sm">{c.regressions.map((r) => <div key={r}><Tag color="#e57f78">{r}</Tag></div>)}</div> : <span className="dim">None</span>}</Card>
          <Card title="Improvements"><p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Failed in A, pass in B.</p>{c.improvements.length ? <div className="stack sm">{c.improvements.map((r) => <div key={r}><Tag color="#5fc9b8">{r}</Tag></div>)}</div> : <span className="dim">None</span>}</Card></div>
      </div>
    </Drawer>
  );
}

function SuiteView({ suite, reload, onRun }: { suite: EvalSuiteDto; reload: () => void; onRun: () => void }) {
  const toast = useStore((s) => s.toast); const agents = useStore((s) => s.agents); const models = useAsync(() => api.providers(), []); const profiles = useAsync(async () => { const ps = await api.profiles(); return (await Promise.all(ps.map(async (p) => (await api.versions('profile', p.id)).map((v) => ({ v, p }))))).flat(); }, []);
  const [cfg, setCfg] = useState({ modelConfigId: '', profileVersionId: '', judgeModelConfigId: '', maxTokens: '', repeat: 1 }); const [edit, setEdit] = useState<EvalCaseDto | 'new' | null>(null);
  const run = async () => { if (!await ask(`Run "${suite.name}" (${suite.cases.length} case(s) × ${cfg.repeat})?\n\nThis makes REAL model calls with your API key and spends credits. Tools run against fixtures only.`)) return; try { await api.startEval({ suiteId: suite.id, modelConfigId: cfg.modelConfigId || null, profileVersionId: cfg.profileVersionId || null, judgeModelConfigId: cfg.judgeModelConfigId || null, maxTokens: cfg.maxTokens ? Number(cfg.maxTokens) : null, repeat: cfg.repeat }); toast({ kind: 'info', title: 'Run started' }); onRun(); } catch (e) { toast({ kind: 'error', title: 'Could not start', body: (e as Error).message }); } };
  const mo = models.data?.models ?? [];
  return (
    <div className="stack">
      <Card title={suite.name} right={<span className="hstack"><Tag>hash {suite.hash}</Tag><Btn small kind="danger" onClick={async () => { if (await ask('Delete suite, its cases and runs?')) { await api.deleteSuite(suite.id); reload(); } }}>Delete</Btn></span>}>
        <div className="muted" style={{ marginBottom: 10 }}>{suite.description}</div>
        {suite.cases.length === 0 ? <Empty compact title="No cases yet">Add a task and the assertions that decide whether it passed.</Empty> : <div className="tbl-wrap"><table className="t"><thead><tr><th>Case</th><th>Agent</th><th>Assertions</th><th /></tr></thead><tbody>{suite.cases.map((c) => <tr key={c.id}><td style={{ minWidth: 240 }}><b>{c.name}</b> {c.generated && <Tag color="#e3b45f">generated — review</Tag>}{c.judge && <Tag color="#74c7e6">judged</Tag>}<div className="muted" style={{ fontSize: 12 }}>{c.prompt.slice(0, 140)}{c.prompt.length > 140 ? '…' : ''}</div></td><td>{agents[c.agentId]?.name}</td><td><div className="hstack" style={{ maxWidth: 380 }}>{c.assertions.map((a, i) => <span key={i} className="clip" title={`${a.type}${a.value !== undefined ? `: ${String(a.value)}` : ''}`}><Tag>{a.type}{a.value !== undefined ? `: ${String(a.value)}` : ''}</Tag></span>)}</div></td><td><span className="hstack"><Btn small onClick={() => setEdit(c)}>Edit</Btn><Btn small kind="danger" onClick={async () => { await api.deleteCase(c.id); reload(); }}>✕</Btn></span></td></tr>)}</tbody></table></div>}
        <div style={{ marginTop: 12 }}><Btn small onClick={() => setEdit('new')}>Add case</Btn></div>
      </Card>
      {edit && <CaseEditor suiteId={suite.id} c={edit === 'new' ? null : edit} onDone={() => { setEdit(null); reload(); }} />}
      <Card title="Run this suite">
        <Banner kind="warn">Runs call your configured model and spend credits. Tools are fixture-backed; emails and other external effects are blocked in evaluation mode.</Banner><div style={{ height: 12 }} />
        <div className="row3"><Field label="Model (blank = each agent's own)"><select value={cfg.modelConfigId} onChange={(e) => setCfg({ ...cfg, modelConfigId: e.target.value })}><option value="">Agent's configured model</option>{mo.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
          <Field label="Harness profile version (blank = active)"><select value={cfg.profileVersionId} onChange={(e) => setCfg({ ...cfg, profileVersionId: e.target.value })}><option value="">Active version of each agent's profile</option>{(profiles.data ?? []).map(({ v, p }) => <option key={v.id} value={v.id}>{p.name} v{v.version}{v.active ? ' (active)' : ''}{v.note ? ` — ${v.note}` : ''}</option>)}</select></Field>
          <Field label="Judge model (optional)"><select value={cfg.judgeModelConfigId} onChange={(e) => setCfg({ ...cfg, judgeModelConfigId: e.target.value })}><option value="">No model judging</option>{mo.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field></div>
        <div className="row3" style={{ marginTop: 10 }}><Field label="Token cap for the run"><input type="number" value={cfg.maxTokens} onChange={(e) => setCfg({ ...cfg, maxTokens: e.target.value })} placeholder="none" /></Field><Field label="Repeats per case"><input type="number" min={1} max={5} value={cfg.repeat} onChange={(e) => setCfg({ ...cfg, repeat: Number(e.target.value) })} /></Field><div style={{ alignSelf: 'end' }}><Btn kind="primary" disabled={!suite.cases.length} onClick={run}>▶ Run suite</Btn></div></div>
      </Card>
    </div>
  );
}

function CaseEditor({ suiteId, c, onDone }: { suiteId: string; c: EvalCaseDto | null; onDone: () => void }) {
  const agents = useStore((s) => s.agents); const toast = useStore((s) => s.toast);
  const [f, setF] = useState({ name: c?.name ?? '', agentId: c?.agentId ?? 'noah', prompt: c?.prompt ?? '', assertions: (c?.assertions ?? [{ type: 'completed' }]) as Assertion[], fixtures: JSON.stringify(c?.fixtures ?? { search: [], pages: {} }, null, 2), criteria: (c?.judge?.criteria ?? []).map((x) => `${x.name}: ${x.description}`).join('\n') });
  const save = async () => {
    try {
      const fixtures = JSON.parse(f.fixtures); const criteria = f.criteria.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [name, ...d] = l.split(':'); return { name: name.trim(), description: d.join(':').trim() || name.trim(), weight: 1 }; });
      const body = { name: f.name, agentId: f.agentId, prompt: f.prompt, assertions: f.assertions, fixtures, judge: criteria.length ? { criteria, passScore: 0.7 } : null };
      if (c) await api.updateCase(c.id, body); else await api.addCase(suiteId, body); onDone();
    } catch (e) { toast({ kind: 'error', title: 'Invalid case', body: (e as Error).message }); }
  };
  return (
    <Card title={c ? 'Edit case' : 'New case'} right={<Btn small onClick={onDone}>✕</Btn>}>
      <div className="stack">
        <div className="row2"><Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Agent"><select value={f.agentId} onChange={(e) => setF({ ...f, agentId: e.target.value })}>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field></div>
        <Field label="Task given to the agent"><textarea rows={3} value={f.prompt} onChange={(e) => setF({ ...f, prompt: e.target.value })} /></Field>
        <small>DETERMINISTIC ASSERTIONS (all must pass)</small>
        {f.assertions.map((a, i) => <div key={i} className="hstack" style={{ flexWrap: 'nowrap' }}><select value={a.type} onChange={(e) => setF({ ...f, assertions: f.assertions.map((x, j) => (j === i ? { ...x, type: e.target.value as Assertion['type'] } : x)) })}>{ASSERTION_TYPES.map((t) => <option key={t}>{t}</option>)}</select><input placeholder="value" value={a.value ?? ''} onChange={(e) => setF({ ...f, assertions: f.assertions.map((x, j) => (j === i ? { ...x, value: e.target.value === '' ? undefined : isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value) } : x)) })} /><Btn small kind="danger" onClick={() => setF({ ...f, assertions: f.assertions.filter((_, j) => j !== i) })}>✕</Btn></div>)}
        <div><Btn small onClick={() => setF({ ...f, assertions: [...f.assertions, { type: 'completed' }] })}>＋ Assertion</Btn></div>
        <Field label="Fixtures (JSON) — search results and pages the agent's tools will see (no real network in evals)"><textarea className="mono" rows={7} value={f.fixtures} onChange={(e) => setF({ ...f, fixtures: e.target.value })} /></Field>
        <Field label="Judge criteria (optional, one per line as “name: description”) — scored by a model you choose when running"><textarea rows={2} value={f.criteria} onChange={(e) => setF({ ...f, criteria: e.target.value })} /></Field>
        <div><Btn kind="primary" onClick={save} disabled={f.name.length < 2 || f.prompt.length < 10}>Save case</Btn></div>
      </div>
    </Card>
  );
}
