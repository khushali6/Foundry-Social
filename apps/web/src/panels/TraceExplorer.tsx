import { useEffect, useMemo, useState } from 'react';
import type { ContextSource, SessionDto, SpanKind, TraceSpanDto } from '@foundry/shared';
import { api, type ReplayResult } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, Drawer, Empty, Loading, Modal, Tag, ago, dur, fmtDate, useAsync, ask } from '../ui';
import { Page } from '../intel/common';

const KIND: Record<SpanKind, { color: string; label: string }> = {
  workflow: { color: '#0a1623', label: 'workflow' }, task: { color: '#0a1623', label: 'task' }, session: { color: '#0a1623', label: 'session' }, context: { color: '#0a1623', label: 'context' }, model_call: { color: '#1d6f91', label: 'model' },
  decision: { color: '#a35a00', label: 'decision' }, tool_call: { color: '#0f7a24', label: 'tool' }, approval: { color: '#a35a00', label: 'approval' }, message: { color: '#0a1623', label: 'message' }, recovery: { color: '#c23526', label: 'recovery' }, security: { color: '#c23526', label: 'security' }, output: { color: '#0f7a24', label: 'output' },
};
const KIND_WORD: Record<string, string> = { live: 'Live', eval: 'Evaluation', replay: 'Replay' };
const ST: Record<string, string> = { ok: '#0f7a24', error: '#c23526', denied: '#a35a00', running: '#0a1623', interrupted: '#a35a00', cancelled: '#5f6873' };

export function TraceExplorer() {
  const traces = useAsync(() => api.traces(), []); const focus = useStore((s) => s.focusTrace); const [sel, setSel] = useState<string | null>(null); const [kind, setKind] = useState('');
  useEffect(() => { const t = setInterval(traces.reload, 5000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  const list = (traces.data ?? []).filter((t) => !kind || t.kind === kind); const current = sel ?? list[0]?.traceId ?? null;
  return (
    <Page title="Traces" sub="Each run step by step, with timing, tokens and the exact prompt. Replays reuse recorded results and repeat no external action.">
      <div className="tr-split">
        <aside className="tr-rail">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter traces"><option value="">Live, evals and replays</option><option value="live">Live workflows</option><option value="eval">Evaluation runs</option><option value="replay">Replays</option></select>
          <div className="tr-list" role={traces.data && list.length ? 'list' : undefined} aria-label={traces.data && list.length ? 'Traces' : undefined}>{/* a list role only when it holds items: the loading and empty states are status messages */}
            {!traces.data ? <Loading /> : list.length === 0 ? <Empty compact title="No traces yet">Run a project and its trace appears here.</Empty> : list.map((t) => <button key={t.traceId} role="listitem" className={t.traceId === current ? 'on' : ''} aria-current={t.traceId === current ? 'true' : undefined} onClick={() => setSel(t.traceId)}>
              <b>{t.title}</b>
              <small>{KIND_WORD[t.kind] ?? t.kind} · {ago(t.startedAt)}</small>
              <small className="tr-nums">{t.spans} steps · {t.modelCalls} model · {t.toolCalls} tools · {t.tokens.toLocaleString()} tokens{t.errors ? <em> · {t.errors} {t.errors === 1 ? 'issue' : 'issues'}</em> : null}</small></button>)}
          </div>
        </aside>
        {current ? <TraceView key={current} id={current} /> : <Card><Empty title="Select a trace" compact>Pick one from the list to see its execution tree and timeline.</Empty></Card>}
      </div>
    </Page>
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
  if (!data) return <Loading label="Loading trace…" />;
  const t0 = Math.min(...spans.map((s) => Date.parse(s.startedAt))); const t1 = Math.max(...spans.map((s) => Date.parse(s.endedAt ?? s.startedAt)), t0 + 1); const span = t1 - t0;
  const visible = rows.filter((r) => !hide.has(r.s.kind)); const chrono = [...spans].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)); const stepSpan = step !== null ? chrono[Math.min(step, chrono.length - 1)] : null;
  const kinds = [...new Set(spans.map((s) => s.kind))];
  return (
    <div className="stack tr-main">
      <section className="tr-panel" aria-label="Timeline">
        <header className="tr-ph"><div><h3>Timeline</h3><p>{spans.length} {spans.length === 1 ? 'step' : 'steps'} over {dur(span)}. Select a row to see exactly what was sent and returned.</p></div>
          <Btn small icon={step === null ? 'play' : 'x'} onClick={() => setStep(step === null ? 0 : null)}>{step === null ? 'Step through' : 'Exit step mode'}</Btn></header>
        <div className="tr-legend" role="group" aria-label="Show step kinds">{kinds.map((k) => <button key={k} type="button" aria-pressed={!hide.has(k)} className={hide.has(k) ? 'off' : ''} onClick={() => setHide((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n; })}><i style={{ background: KIND[k].color }} />{KIND[k].label}</button>)}</div>
        {stepSpan && <div className="tr-step"><Btn small icon="chevl" onClick={() => setStep(Math.max(0, step! - 1))} disabled={step === 0}>Previous</Btn><span className="grow">Step {step! + 1} of {chrono.length}: <b>{KIND[stepSpan.kind].label}</b>, {stepSpan.name}{stepSpan.status !== 'ok' && <> <Tag color={ST[stepSpan.status]}>{stepSpan.status}</Tag></>}</span><Btn small onClick={() => { setOpen(stepSpan.id); }}>Inspect</Btn><Btn small onClick={() => setStep(Math.min(chrono.length - 1, step! + 1))} disabled={step === chrono.length - 1}>Next</Btn></div>}
        <div className="wf tr-wf">
          {visible.map(({ s, depth }) => { const left = ((Date.parse(s.startedAt) - t0) / span) * 100; const width = Math.max(0.6, (((s.endedAt ? Date.parse(s.endedAt) : t1) - Date.parse(s.startedAt)) / span) * 100); const dim = stepSpan && chrono.indexOf(s) > step!;
            return <div key={s.id} onClick={() => setOpen(s.id)} className={`tr-row${open === s.id || stepSpan?.id === s.id ? ' on' : ''}${dim ? ' dim' : ''}`} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(s.id)}>
              <div className="tr-name" style={{ paddingLeft: depth * 14 }}><i style={{ background: KIND[s.kind].color }} /><span>{s.name}</span>{s.status !== 'ok' && <Tag color={ST[s.status]}>{s.status}</Tag>}</div>
              <div className="tr-track"><div style={{ left: `${left}%`, width: `${width}%`, background: KIND[s.kind].color, opacity: s.status === 'error' ? 1 : 0.75, outline: s.status === 'error' ? '1px solid #c23526' : undefined }} title={`${s.durationMs ?? '…'} ms`} /></div>
              <span className="tr-ms">{s.durationMs != null ? dur(s.durationMs) : '…'}</span></div>; })}
        </div>
      </section>
      <section className="tr-panel" aria-label="Agent sessions">
        <header className="tr-ph"><div><h3>Agent sessions</h3><p>{data.sessions.length ? 'Each session can be replayed from its recording. A recorded replay makes no model calls and repeats no external action.' : 'No agent session was recorded for this trace, so there is nothing to replay.'}</p></div></header>
        {data.sessions.length > 0 && <div className="stack" style={{ gap: 8 }}>{data.sessions.map((s) => <SessionCard key={s.id} s={s} onOpenTrace={(tid) => useStore.getState().openTrace(tid)} />)}</div>}
      </section>
      {open && <SpanDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function SessionCard({ s, onOpenTrace }: { s: SessionDto; onOpenTrace: (id: string) => void }) {
  const agents = useStore((st) => st.agents); const { data } = useAsync(() => api.session(s.id), [s.id]); const [res, setRes] = useState<ReplayResult | null>(null); const [busy, setBusy] = useState(false); const toast = useStore((st) => st.toast);
  const replay = async (mode: 'recorded' | 'live_model') => { if (mode === 'live_model' && !await ask('Re-asks a real model against the recorded observations and spends your API credits. Tools are NOT re-run. Continue?')) return; setBusy(true); try { setRes(await api.replay(s.id, mode)); } catch (e) { toast({ kind: 'error', title: 'Replay failed', body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <div className="evid">
      <div className="hstack" style={{ marginBottom: 8 }}><b>{agents[s.agentId]?.name ?? s.agentId}</b><Tag color={s.mode === 'live' ? '#0a1623' : '#a35a00'}>{s.mode}</Tag><Tag color={s.status === 'completed' ? '#0f7a24' : s.status === 'running' ? '#0a1623' : '#c23526'}>{s.status}</Tag>{s.resumedCount > 0 && <Tag color="#a35a00">resumed {s.resumedCount}× after restart</Tag>}<span className="dim" style={{ marginLeft: 'auto', fontSize: 12.5 }}>{ago(s.startedAt)}</span></div>
      <div className="hstack" style={{ fontSize: 12 }}>
        <Tag>harness v{data?.profileVersion?.version ?? '?'} ({data?.profileVersion?.refId})</Tag><Tag>instructions v{data?.agentVersion?.version ?? '?'}</Tag>{s.skillVersionIds.length > 0 && <Tag>{s.skillVersionIds.length} skill(s)</Tag>}
        {data?.grant && <Tag color={data.grant.revoked ? '#5f6873' : '#0f7a24'}>grant: {data.grant.tools.length} tools{data.grant.revoked ? ' · revoked' : ''}</Tag>}<Tag>{data?.contexts.length ?? 0} context assemblies</Tag>
        {s.mode === 'live' && <span className="hstack" style={{ marginLeft: 'auto' }}><Btn small icon="reset" disabled={busy} onClick={() => replay('recorded')} title="Replays the recorded model responses and tool results through the harness — no model calls, no side effects">Replay recording</Btn><Btn small disabled={busy} onClick={() => replay('live_model')} title="Re-ask a live model with recorded tool results">Replay with a live model</Btn></span>}
      </div>
      {res && <div className={`banner ${res.status === 'completed' ? 'ok' : 'warn'}`} style={{ marginTop: 10, flexDirection: 'column', alignItems: 'flex-start' }}>
        <div><b>{res.mode === 'recorded' ? 'Recorded replay' : 'Live-model replay'}:</b> {res.status}{res.error ? ` — ${res.error}` : ''}</div>
        <div className="hstack" style={{ fontSize: 12 }}><Tag color={res.sameResult ? '#0f7a24' : '#a35a00'}>same result: {String(res.sameResult)}</Tag><Tag color={res.sameToolSequence ? '#0f7a24' : '#a35a00'}>same tool sequence: {String(res.sameToolSequence)}</Tag><Tag>{res.toolHits} recorded tool result(s) served</Tag>{res.toolMisses.length > 0 && <Tag color="#a35a00">{res.toolMisses.length} call(s) not in recording (refused)</Tag>}<Tag color="#0f7a24">external side effects: {res.externalSideEffects}</Tag><Tag color="#0f7a24">live tool executions: {res.liveToolExecutions}</Tag></div>
        <Btn small onClick={() => onOpenTrace(res.newTraceId)}>Open the replay trace</Btn></div>}
    </div>
  );
}

function SpanDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: s } = useAsync(() => api.span(id), [id]);
  if (!s) return <Drawer wide title="Span" onClose={onClose}><Loading /></Drawer>;
  const meta = s.meta as Record<string, any>; const input = s.input as any; const output = s.output as any;
  return (
    <Drawer wide title={<span className="hstack" style={{ flexWrap: 'nowrap' }}><Tag color={KIND[s.kind].color}>{KIND[s.kind].label}</Tag><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</span></span>} sub={<span><Tag color={ST[s.status]}>{s.status}</Tag> {s.durationMs != null ? dur(s.durationMs) : 'running'} · {s.agentId ?? 'system'}</span>} onClose={onClose}>
      <div className="stack">
        {Object.keys(meta).length > 0 && <div className="hstack">{Object.entries(meta).filter(([k, v]) => v !== null && v !== undefined && typeof v !== 'object' && !(s.kind === 'context' && (k === 'tokens' || k === 'budget'))).map(([k, v]) => <Tag key={k}>{k}: {String(v)}</Tag>)}</div>}
        {s.kind === 'model_call' && input?.messages && <><h4 className="sh">Prompt sent to the model ({input.messages.length} messages · temperature {String(input.temperature)})</h4>{input.messages.map((m: { role: string; content: string }, i: number) => <details key={i} open={i === input.messages.length - 1}><summary className="muted" style={{ cursor: 'pointer' }}><Tag>{m.role}</Tag> {m.content.length.toLocaleString()} chars — {m.content.slice(0, 90).replace(/\n/g, ' ')}…</summary><pre className="block">{m.content}</pre></details>)}<h4 className="sh">Response</h4><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}
        {s.kind === 'context' && Array.isArray(input?.sources) && <ContextTable sources={input.sources} meta={meta} />}
        {s.kind === 'tool_call' && <><h4 className="sh">Arguments</h4><pre className="block">{JSON.stringify(input, null, 2)}</pre><h4 className="sh">Result (raw tool output, before untrusted-content wrapping)</h4><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}
        {!['model_call', 'context', 'tool_call'].includes(s.kind) && <>{input != null && <><h4 className="sh">Input</h4><pre className="block">{typeof input === 'string' ? input : JSON.stringify(input, null, 2)}</pre></>}{output != null && <><h4 className="sh">Output</h4><pre className="block">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</pre></>}</>}
      </div>
    </Drawer>
  );
}
function ContextTable({ sources, meta }: { sources: ContextSource[]; meta: Record<string, any> }) {
  const total = sources.filter((s) => s.included).reduce((a, s) => a + s.tokens, 0);
  return <><div className="hstack"><Tag color="#0a1623">{Number(meta.tokens).toLocaleString()} tokens assembled</Tag><Tag>budget {Number(meta.budget).toLocaleString()}</Tag>{meta.compaction && <Tag color="#a35a00">compacted {meta.compaction.compactedSteps.length} message(s), saved ~{meta.compaction.savedTokens} tokens</Tag>}</div>
    <table className="t"><thead><tr><th>Source</th><th>What</th><th>Tokens</th><th>Share</th><th>Included</th></tr></thead><tbody>{sources.map((s, i) => <tr key={i} style={{ opacity: s.included ? 1 : 0.55 }}><td><Tag>{s.kind}</Tag></td><td>{s.label}{s.reason && <div className="muted" style={{ fontSize: 11.5 }}>{s.reason}</div>}</td><td>{s.tokens.toLocaleString()}</td><td style={{ width: 120 }}><div className="bar"><i style={{ width: `${s.included && total ? (s.tokens / total) * 100 : 0}%`, background: '#0a1623' }} /></div></td><td>{s.included ? 'yes' : <span style={{ color: 'var(--warn)' }}>dropped</span>}</td></tr>)}</tbody></table></>;
}
