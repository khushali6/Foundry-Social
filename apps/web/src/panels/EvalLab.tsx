import { useEffect, useState } from 'react';
import { ASSERTION_TYPES, type Assertion, type EvalCaseDto, type EvalComparisonDto, type EvalRunDto, type EvalSuiteDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Progress, Tag, ago, dur, money, useAsync } from '../ui';

export function EvalLab() {
  const suites = useAsync(() => api.suites(), []); const runs = useAsync(() => api.evalRuns(), []); const [sel, setSel] = useState<string | null>(null); const toast = useStore((s) => s.toast);
  const suite = suites.data?.find((s) => s.id === sel) ?? suites.data?.[0];
  const running = (runs.data ?? []).some((r) => r.status === 'running');
  useEffect(() => { if (!running) return; const t = setInterval(runs.reload, 1500); return () => clearInterval(t); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cmp, setCmp] = useState<EvalComparisonDto | null>(null); const [pick, setPick] = useState<string[]>([]);
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Evaluation Lab</h2><div className="sub">Repeatable benchmarks run through the real agent loop in isolation (fixture-backed network, scratch files, no external effects, your memory untouched). Deterministic assertions decide pass/fail; an optional model judge adds a separate, labelled score. Nothing here is a claimed score — every number comes from an actual run.</div></div>
      <div className="split" style={{ gridTemplateColumns: '280px 1fr' }}>
        <div className="stack" style={{ gap: 8 }}>
          {(suites.data ?? []).map((s) => <div key={s.id} className={`list-item${s.id === suite?.id ? ' sel' : ''}`} onClick={() => setSel(s.id)}><b style={{ fontSize: 13 }}>{s.name}</b><small>{s.cases.length} case(s) · hash {s.hash}</small><small>{s.description}</small></div>)}
          <Btn onClick={async () => { const name = prompt('Suite name'); if (name) { try { const s = await api.createSuite({ name, description: '' }); setSel(s.id); suites.reload(); } catch (e) { toast({ kind: 'error', title: 'Could not create', body: (e as Error).message }); } } }}>＋ New suite</Btn>
        </div>
        {suite ? <SuiteView key={suite.id} suite={suite} reload={suites.reload} onRun={runs.reload} /> : <Card><Empty art="lab" compact>No suites.</Empty></Card>}
      </div>
      <Card title="Runs" right={<span className="hstack"><small>Select two runs of the same suite to compare</small><Btn small disabled={pick.length !== 2} onClick={async () => setCmp(await api.compareRuns(pick[0], pick[1]))}>Compare</Btn></span>}>
        {!runs.data?.length ? <Empty art="lab" compact>No runs yet.</Empty> : <div className="stack" style={{ gap: 8 }}>{runs.data.map((r) => <RunRow key={r.id} r={r} picked={pick.includes(r.id)} onPick={() => setPick((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p.slice(-1), r.id]))} onCancel={async () => { await api.cancelEval(r.id); runs.reload(); }} />)}</div>}
      </Card>
      {cmp && <Comparison c={cmp} onClose={() => setCmp(null)} />}
    </div></div>
  );
}

const RUN_C: Record<string, string> = { completed: '#34d399', running: '#60a5fa', failed: '#f87171', cancelled: '#94a3b8' };
function RunRow({ r, picked, onPick, onCancel }: { r: EvalRunDto; picked: boolean; onPick: () => void; onCancel: () => void }) {
  const [open, setOpen] = useState(false); const t = r.totals; const { data } = useAsync(async () => (open ? api.evalRun(r.id) : r), [open, r.id, r.status]); const run = data ?? r;
  return (
    <div className="list-item" style={{ cursor: 'default' }}>
      <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={picked} onChange={onPick} /><b style={{ fontSize: 13 }}>{r.label}</b></label>
        <span className="hstack"><Tag color={RUN_C[r.status]}>{r.status}</Tag>{t && <Tag color={t.passRate === 1 ? '#34d399' : t.passRate === 0 ? '#f87171' : '#fbbf24'}>{Math.round(t.passRate * 100)}% pass ({t.passed}/{t.cases})</Tag>}{t && <Tag>{t.tokens.toLocaleString()} tok</Tag>}{t && t.costUsd > 0 && <Tag>{money(t.costUsd)}</Tag>}<small>{r.evaluatorVersion} · {ago(r.startedAt)}</small>{r.status === 'running' && <Btn small onClick={onCancel}>Cancel</Btn>}<Btn small onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Results'}</Btn></span>
      </div>
      {r.status === 'running' && <Progress value={0.5} />}{r.error && <small style={{ color: 'var(--warn)' }}>{r.error}</small>}
      {open && <table className="t"><thead><tr><th>Case</th><th>Result</th><th>Assertions</th><th>Steps</th><th>Tokens</th><th>Time</th><th /></tr></thead><tbody>{run.results.map((x) => <tr key={x.id}><td>{x.caseName}</td><td><Tag color={x.passed ? '#34d399' : '#f87171'}>{x.passed ? 'pass' : 'fail'}</Tag> <small>{x.score.toFixed(2)}</small>{x.judged && <div><Tag color="#22d3ee">judge {x.judged.model}: {x.judged.score.toFixed(2)}</Tag></div>}{x.error && <div style={{ color: 'var(--warn)', fontSize: 11.5 }}>{x.error}</div>}</td>
        <td>{x.deterministic.map((d, i) => <div key={i} style={{ fontSize: 12, color: d.passed ? 'var(--good)' : 'var(--bad)' }}>{d.passed ? '✓' : '✕'} {d.label} <span className="muted">— {d.detail}</span></div>)}</td><td>{x.steps}</td><td>{x.tokens.toLocaleString()}</td><td>{dur(x.latencyMs)}</td><td>{x.traceId && <Btn small onClick={() => useStore.getState().openTrace(x.traceId!)}>Trace →</Btn>}</td></tr>)}</tbody></table>}
    </div>
  );
}
function Comparison({ c, onClose }: { c: EvalComparisonDto; onClose: () => void }) {
  const col = c.verdict === 'regression' ? '#f87171' : c.verdict === 'improvement' ? '#34d399' : '#94a3b8';
  return (
    <Card title="Comparison" right={<Btn small onClick={onClose}>✕</Btn>}>
      <div className="grid3">
        <div className="stat"><span>A · {c.a.label}</span><b>{Math.round((c.a.totals?.passRate ?? 0) * 100)}%</b><small>{(c.a.totals?.tokens ?? 0).toLocaleString()} tokens · avg {(c.a.totals?.avgSteps ?? 0).toFixed(1)} steps</small></div>
        <div className="stat" style={{ borderColor: col }}><span>Verdict (B vs A)</span><b style={{ color: col }}>{c.verdict.replace('_', ' ')}</b><small>pass rate {c.passRateDelta >= 0 ? '+' : ''}{Math.round(c.passRateDelta * 100)} pts · tokens {c.tokenDelta >= 0 ? '+' : ''}{c.tokenDelta.toLocaleString()}</small></div>
        <div className="stat"><span>B · {c.b.label}</span><b>{Math.round((c.b.totals?.passRate ?? 0) * 100)}%</b><small>{(c.b.totals?.tokens ?? 0).toLocaleString()} tokens · avg {(c.b.totals?.avgSteps ?? 0).toFixed(1)} steps</small></div>
      </div>
      {c.a.suiteId !== c.b.suiteId && <div className="banner bad" style={{ marginTop: 8 }}>These runs are from different suites — the comparison is not meaningful.</div>}
      <div className="grid2" style={{ marginTop: 10 }}><div><small>REGRESSIONS (passed in A, fail in B)</small>{c.regressions.length ? c.regressions.map((r) => <div key={r}><Tag color="#f87171">{r}</Tag></div>) : <div className="muted">none</div>}</div><div><small>IMPROVEMENTS</small>{c.improvements.length ? c.improvements.map((r) => <div key={r}><Tag color="#34d399">{r}</Tag></div>) : <div className="muted">none</div>}</div></div>
    </Card>
  );
}

function SuiteView({ suite, reload, onRun }: { suite: EvalSuiteDto; reload: () => void; onRun: () => void }) {
  const toast = useStore((s) => s.toast); const agents = useStore((s) => s.agents); const models = useAsync(() => api.providers(), []); const profiles = useAsync(async () => { const ps = await api.profiles(); return (await Promise.all(ps.map(async (p) => (await api.versions('profile', p.id)).map((v) => ({ v, p }))))).flat(); }, []);
  const [cfg, setCfg] = useState({ modelConfigId: '', profileVersionId: '', judgeModelConfigId: '', maxTokens: '', repeat: 1 }); const [edit, setEdit] = useState<EvalCaseDto | 'new' | null>(null);
  const run = async () => { if (!confirm(`Run "${suite.name}" (${suite.cases.length} case(s) × ${cfg.repeat})?\n\nThis makes REAL model calls with your API key and spends credits. Tools run against fixtures only.`)) return; try { await api.startEval({ suiteId: suite.id, modelConfigId: cfg.modelConfigId || null, profileVersionId: cfg.profileVersionId || null, judgeModelConfigId: cfg.judgeModelConfigId || null, maxTokens: cfg.maxTokens ? Number(cfg.maxTokens) : null, repeat: cfg.repeat }); toast({ kind: 'info', title: 'Run started' }); onRun(); } catch (e) { toast({ kind: 'error', title: 'Could not start', body: (e as Error).message }); } };
  const mo = models.data?.models ?? [];
  return (
    <div className="stack">
      <Card title={suite.name} right={<span className="hstack"><Tag>hash {suite.hash}</Tag><Btn small kind="danger" onClick={async () => { if (confirm('Delete suite, its cases and runs?')) { await api.deleteSuite(suite.id); reload(); } }}>Delete</Btn></span>}>
        <div className="muted" style={{ marginBottom: 10 }}>{suite.description}</div>
        {suite.cases.length === 0 ? <Empty art="lab" compact>No cases yet.</Empty> : <table className="t"><thead><tr><th>Case</th><th>Agent</th><th>Assertions</th><th /></tr></thead><tbody>{suite.cases.map((c) => <tr key={c.id}><td><b>{c.name}</b> {c.generated && <Tag color="#fbbf24">generated — review</Tag>}{c.judge && <Tag color="#22d3ee">judged</Tag>}<div className="muted" style={{ fontSize: 12 }}>{c.prompt.slice(0, 140)}{c.prompt.length > 140 ? '…' : ''}</div></td><td>{agents[c.agentId]?.name}</td><td>{c.assertions.map((a, i) => <Tag key={i}>{a.type}{a.value !== undefined ? `: ${String(a.value)}` : ''}</Tag>)}</td><td><span className="hstack"><Btn small onClick={() => setEdit(c)}>Edit</Btn><Btn small kind="danger" onClick={async () => { await api.deleteCase(c.id); reload(); }}>✕</Btn></span></td></tr>)}</tbody></table>}
        <div style={{ marginTop: 8 }}><Btn small onClick={() => setEdit('new')}>＋ Add case</Btn></div>
      </Card>
      {edit && <CaseEditor suiteId={suite.id} c={edit === 'new' ? null : edit} onDone={() => { setEdit(null); reload(); }} />}
      <Card title="Run this suite">
        <div className="banner" style={{ marginBottom: 10 }}>⚠ Runs call your configured model and spend credits. Tools are fixture-backed; emails and other external effects are blocked in evaluation mode.</div>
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
