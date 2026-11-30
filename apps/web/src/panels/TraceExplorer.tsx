import { useEffect, useMemo, useState } from 'react';
import type { ContextSource, SessionDto, SpanKind, TraceSpanDto } from '@foundry/shared';
import { api, type ReplayResult } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Tag, ago, dur, useAsync } from '../ui';

const KIND: Record<SpanKind, { color: string; label: string }> = {
  workflow: { color: '#a78bfa', label: 'workflow' }, task: { color: '#8b5cf6', label: 'task' }, session: { color: '#6366f1', label: 'session' }, context: { color: '#22d3ee', label: 'context' }, model_call: { color: '#f472b6', label: 'model' },
  decision: { color: '#fbbf24', label: 'decision' }, tool_call: { color: '#34d399', label: 'tool' }, approval: { color: '#fb923c', label: 'approval' }, message: { color: '#60a5fa', label: 'message' }, recovery: { color: '#f87171', label: 'recovery' }, security: { color: '#ef4444', label: 'security' }, output: { color: '#84cc16', label: 'output' },
};
const ST: Record<string, string> = { ok: '#34d399', error: '#f87171', denied: '#fb923c', running: '#60a5fa', interrupted: '#fbbf24', cancelled: '#94a3b8' };

export function TraceExplorer() {
  const traces = useAsync(() => api.traces(), []); const focus = useStore((s) => s.focusTrace); const [sel, setSel] = useState<string | null>(null); const [kind, setKind] = useState('');
  useEffect(() => { const t = setInterval(traces.reload, 5000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  const list = (traces.data ?? []).filter((t) => !kind || t.kind === kind); const current = sel ?? list[0]?.traceId ?? null;
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Trace Explorer</h2><div className="sub">Every model call, context assembly, decision, tool call, message, approval, retry and output — with timing, tokens and the exact prompt. Replays use recorded tool results and can never repeat an external side effect.</div></div>
      <div className="split" style={{ gridTemplateColumns: '310px 1fr' }}>
        <div className="stack" style={{ gap: 8 }}>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter traces"><option value="">Live + evals + replays</option><option value="live">Live workflows</option><option value="eval">Evaluation runs</option><option value="replay">Replays</option></select>
          {list.length === 0 ? <Empty art="trace" compact>No traces yet. Run a mission.</Empty> : list.map((t) => <div key={t.traceId} className={`list-item${t.traceId === current ? ' sel' : ''}`} onClick={() => setSel(t.traceId)}>
            <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><b style={{ fontSize: 12.5 }}>{t.title}</b><Tag color={t.kind === 'live' ? '#a78bfa' : t.kind === 'eval' ? '#22d3ee' : '#fbbf24'}>{t.kind}</Tag></div>
            <small>{t.spans} spans · {t.modelCalls} model · {t.toolCalls} tools · {t.tokens.toLocaleString()} tok{t.errors ? ` · ${t.errors} issue(s)` : ''} · {ago(t.startedAt)}</small></div>)}
        </div>
        {current ? <TraceView key={current} id={current} /> : <Card><Empty art="trace" compact>Select a trace.</Empty></Card>}
      </div>
    </div></div>
  );
}

function TraceView({ id }: { id: string }) {
  const { data, reload } = useAsync(() => api.trace(id), [id]); const [open, setOpen] = useState<string | null>(null); const [hide, setHide] = useState<Set<SpanKind>>(new Set()); const [step, setStep] = useState<number | null>(null);
  useEffect(() => { const t = setInterval(reload, 4000); return () => clearInterval(t); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const spans = data?.spans ?? [];
  const rows = useMemo(() => {
    const byParent = new Map<string | null, TraceSpanDto[]>(); for (const s of spans) { const k = s.parentId && spans.some((x) => x.id === s.parentId) ? s.parentId : null; byParent.set(k, [...(byParent.get(k) ?? []), s]); }
    const out: { s: TraceSpanDto; depth: number }[] = []; const walk = (pid: string | null, d: number) => { for (const s of byParent.get(pid) ?? []) { out.push({ s, depth: d }); walk(s.id, d + 1); } }; walk(null, 0); return out;
  }, [spans]);
  if (!data) return <Card><Empty art="trace" compact>Loading trace…</Empty></Card>;
  const t0 = Math.min(...spans.map((s) => Date.parse(s.startedAt))); const t1 = Math.max(...spans.map((s) => Date.parse(s.endedAt ?? s.startedAt)), t0 + 1); const span = t1 - t0;
  const visible = rows.filter((r) => !hide.has(r.s.kind)); const chrono = [...spans].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)); const stepSpan = step !== null ? chrono[Math.min(step, chrono.length - 1)] : null;
  const kinds = [...new Set(spans.map((s) => s.kind))];
  return (
    <div className="stack">
      <Card title="Sessions in this trace">
        {data.sessions.length === 0 ? <Empty art="trace" compact>No harness sessions.</Empty> : <div className="stack" style={{ gap: 8 }}>{data.sessions.map((s) => <SessionCard key={s.id} s={s} onOpenTrace={(tid) => useStore.getState().openTrace(tid)} />)}</div>}
      </Card>
      <Card title={`Timeline — ${spans.length} spans · ${dur(span)}`} right={<span className="hstack"><Btn small onClick={() => setStep(step === null ? 0 : null)}>{step === null ? '⏵ Step through' : 'Exit step mode'}</Btn></span>}>
        <div className="hstack" style={{ marginBottom: 8 }}>{kinds.map((k) => <label key={k} className="hstack" style={{ fontSize: 12 }}><input type="checkbox" style={{ width: 'auto' }} checked={!hide.has(k)} onChange={() => setHide((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n; })} /><i style={{ width: 9, height: 9, borderRadius: 2, background: KIND[k].color, display: 'inline-block' }} />{KIND[k].label}</label>)}</div>
        {stepSpan && <div className="banner" style={{ marginBottom: 8 }}><Btn small onClick={() => setStep(Math.max(0, step! - 1))}>◀</Btn><span style={{ flex: 1 }}>Step {step! + 1} / {chrono.length}: <b>{KIND[stepSpan.kind].label}</b> — {stepSpan.name} <Tag color={ST[stepSpan.status]}>{stepSpan.status}</Tag></span><Btn small onClick={() => { setOpen(stepSpan.id); }}>Inspect</Btn><Btn small onClick={() => setStep(Math.min(chrono.length - 1, step! + 1))}>▶</Btn></div>}
        <div style={{ maxHeight: 520, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
          {visible.map(({ s, depth }) => { const left = ((Date.parse(s.startedAt) - t0) / span) * 100; const width = Math.max(0.6, (((s.endedAt ? Date.parse(s.endedAt) : t1) - Date.parse(s.startedAt)) / span) * 100); const dim = stepSpan && chrono.indexOf(s) > step!;
            return <div key={s.id} onClick={() => setOpen(s.id)} style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: 8, padding: '3px 8px', cursor: 'pointer', borderBottom: '1px solid rgba(167,139,250,.08)', opacity: dim ? 0.25 : 1, background: open === s.id || stepSpan?.id === s.id ? 'rgba(139,92,246,.18)' : undefined }}>
              <div style={{ paddingLeft: depth * 12, fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}><i style={{ width: 9, height: 9, borderRadius: 2, background: KIND[s.kind].color, flex: 'none' }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</span>{s.status !== 'ok' && <Tag color={ST[s.status]}>{s.status}</Tag>}</div>
              <div style={{ position: 'relative', height: 16 }}><div style={{ position: 'absolute', left: `${left}%`, width: `${width}%`, top: 3, height: 10, borderRadius: 3, background: KIND[s.kind].color, opacity: s.status === 'error' ? 1 : 0.75, outline: s.status === 'error' ? '1px solid #f87171' : undefined }} title={`${s.durationMs ?? '…'} ms`} /></div></div>; })}
        </div>
      </Card>
      {open && <SpanDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function SessionCard({ s, onOpenTrace }: { s: SessionDto; onOpenTrace: (id: string) => void }) {
  const agents = useStore((st) => st.agents); const { data } = useAsync(() => api.session(s.id), [s.id]); const [res, setRes] = useState<ReplayResult | null>(null); const [busy, setBusy] = useState(false); const toast = useStore((st) => st.toast);
  const replay = async (mode: 'recorded' | 'live_model') => { if (mode === 'live_model' && !confirm('Re-asks a real model against the recorded observations and spends your API credits. Tools are NOT re-run. Continue?')) return; setBusy(true); try { setRes(await api.replay(s.id, mode)); } catch (e) { toast({ kind: 'error', title: 'Replay failed', body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <div className="msg">
      <div className="who"><b>{agents[s.agentId]?.name ?? s.agentId}</b><Tag color={s.mode === 'live' ? '#a78bfa' : '#fbbf24'}>{s.mode}</Tag><Tag color={s.status === 'completed' ? '#34d399' : s.status === 'running' ? '#60a5fa' : '#f87171'}>{s.status}</Tag>{s.resumedCount > 0 && <Tag color="#fbbf24">resumed {s.resumedCount}× after restart</Tag>}<span style={{ marginLeft: 'auto' }}>{ago(s.startedAt)}</span></div>
      <div className="hstack" style={{ fontSize: 12 }}>
        <Tag>harness v{data?.profileVersion?.version ?? '?'} ({data?.profileVersion?.refId})</Tag><Tag>instructions v{data?.agentVersion?.version ?? '?'}</Tag>{s.skillVersionIds.length > 0 && <Tag>{s.skillVersionIds.length} skill(s)</Tag>}
        {data?.grant && <Tag color={data.grant.revoked ? '#94a3b8' : '#34d399'}>grant: {data.grant.tools.length} tools{data.grant.revoked ? ' · revoked' : ''}</Tag>}<Tag>{data?.contexts.length ?? 0} context assemblies</Tag>
        {s.mode === 'live' && <span className="hstack" style={{ marginLeft: 'auto' }}><Btn small disabled={busy} onClick={() => replay('recorded')} title="Replays the recorded model responses and tool results through the harness — no model calls, no side effects">↺ Replay (recorded)</Btn><Btn small disabled={busy} onClick={() => replay('live_model')} title="Re-ask a live model with recorded tool results">↺ Replay with live model</Btn></span>}
      </div>
      {res && <div className="banner" style={{ marginTop: 8, flexDirection: 'column', alignItems: 'flex-start', background: res.status === 'completed' ? 'rgba(52,211,153,.1)' : undefined, borderColor: res.status === 'completed' ? 'rgba(52,211,153,.45)' : undefined, color: 'var(--text)' }}>
        <div><b>{res.mode === 'recorded' ? 'Recorded replay' : 'Live-model replay'}:</b> {res.status}{res.error ? ` — ${res.error}` : ''}</div>
        <div className="hstack" style={{ fontSize: 12 }}><Tag color={res.sameResult ? '#34d399' : '#fbbf24'}>same result: {String(res.sameResult)}</Tag><Tag color={res.sameToolSequence ? '#34d399' : '#fbbf24'}>same tool sequence: {String(res.sameToolSequence)}</Tag><Tag>{res.toolHits} recorded tool result(s) served</Tag>{res.toolMisses.length > 0 && <Tag color="#fbbf24">{res.toolMisses.length} call(s) not in recording (refused)</Tag>}<Tag color="#34d399">external side effects: {res.externalSideEffects}</Tag><Tag color="#34d399">live tool executions: {res.liveToolExecutions}</Tag></div>
        <Btn small onClick={() => onOpenTrace(res.newTraceId)}>Open replay trace →</Btn></div>}
    </div>
  );
}

function SpanDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: s } = useAsync(() => api.span(id), [id]);
  if (!s) return <Card><Empty art="trace" compact>Loading span…</Empty></Card>;
  const meta = s.meta as Record<string, any>; const input = s.input as any; const output = s.output as any;
  return (
    <Card title={<span><Tag color={KIND[s.kind].color}>{KIND[s.kind].label}</Tag> {s.name}</span>} right={<span className="hstack"><Tag color={ST[s.status]}>{s.status}</Tag><small>{s.durationMs != null ? dur(s.durationMs) : 'running'} · {s.agentId ?? 'system'}</small><Btn small onClick={onClose}>✕</Btn></span>}>
      <div className="stack">
        {Object.keys(meta).length > 0 && <div className="hstack">{Object.entries(meta).filter(([k, v]) => v !== null && v !== undefined && typeof v !== 'object' && !(s.kind === 'context' && (k === 'tokens' || k === 'budget'))).map(([k, v]) => <Tag key={k}>{k}: {String(v)}</Tag>)}</div>}
        {s.kind === 'model_call' && input?.messages && <><small>PROMPT SENT TO THE MODEL ({input.messages.length} messages · temperature {String(input.temperature)})</small>{input.messages.map((m: { role: string; content: string }, i: number) => <details key={i} open={i === input.messages.length - 1}><summary className="muted" style={{ cursor: 'pointer' }}><Tag>{m.role}</Tag> {m.content.length.toLocaleString()} chars — {m.content.slice(0, 90).replace(/\n/g, ' ')}…</summary><pre className="block">{m.content}</pre></details>)}<small>RESPONSE</small><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}
        {s.kind === 'context' && Array.isArray(input?.sources) && <ContextTable sources={input.sources} meta={meta} />}
        {s.kind === 'tool_call' && <><small>ARGUMENTS</small><pre className="block">{JSON.stringify(input, null, 2)}</pre><small>RESULT (raw tool output, before untrusted-content wrapping)</small><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}
        {!['model_call', 'context', 'tool_call'].includes(s.kind) && <>{input != null && <><small>INPUT</small><pre className="block">{typeof input === 'string' ? input : JSON.stringify(input, null, 2)}</pre></>}{output != null && <><small>OUTPUT</small><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}</>}
      </div>
    </Card>
  );
}
function ContextTable({ sources, meta }: { sources: ContextSource[]; meta: Record<string, any> }) {
  const total = sources.filter((s) => s.included).reduce((a, s) => a + s.tokens, 0);
  return <><div className="hstack"><Tag color="#22d3ee">{Number(meta.tokens).toLocaleString()} tokens assembled</Tag><Tag>budget {Number(meta.budget).toLocaleString()}</Tag>{meta.compaction && <Tag color="#fbbf24">compacted {meta.compaction.compactedSteps.length} message(s), saved ~{meta.compaction.savedTokens} tokens</Tag>}</div>
    <table className="t"><thead><tr><th>Source</th><th>What</th><th>Tokens</th><th>Share</th><th>Included</th></tr></thead><tbody>{sources.map((s, i) => <tr key={i} style={{ opacity: s.included ? 1 : 0.55 }}><td><Tag>{s.kind}</Tag></td><td>{s.label}{s.reason && <div className="muted" style={{ fontSize: 11.5 }}>{s.reason}</div>}</td><td>{s.tokens.toLocaleString()}</td><td style={{ width: 120 }}><div className="bar"><i style={{ width: `${s.included && total ? (s.tokens / total) * 100 : 0}%`, background: '#22d3ee' }} /></div></td><td>{s.included ? '✓' : <span style={{ color: 'var(--warn)' }}>dropped</span>}</td></tr>)}</tbody></table></>;
}
