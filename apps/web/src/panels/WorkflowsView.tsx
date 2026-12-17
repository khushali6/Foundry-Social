import { useEffect, useMemo, useState } from 'react';
import type { TaskDto, WorkflowDto } from '@foundry/shared';
import { api, type WorkflowDetail } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Modal, Progress, Tag, ago, dur, money, useAsync, ask } from '../ui';
import { Page } from '../intel/common';

export const TASK_COLOR: Record<string, string> = { done: '#0f7a24', running: '#0a1623', failed: '#c23526', waiting_approval: '#a35a00', pending: '#6b7280', queued: '#6b7280', blocked: '#a35a00', cancelled: '#374151' };
const WF_COLOR: Record<string, string> = { completed: '#0f7a24', running: '#0a1623', planning: '#0a1623', paused: '#6b7280', needs_attention: '#a35a00', failed: '#c23526', cancelled: '#6b7280' };
type Sub = 'graph' | 'messages' | 'recovery' | 'deliverables' | 'history';

export function WorkflowsView() {
  const [composing, setComposing] = useState(false); const onNew = () => setComposing(true);
  const workflows = useStore((s) => s.workflows); const sel = useStore((s) => s.selectedWorkflow); const select = useStore((s) => s.selectWorkflow);
  const list = useMemo(() => Object.values(workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [workflows]);
  const current = sel && workflows[sel] ? sel : list[0]?.id ?? null;
  return (
    <Page title="Missions" eyebrow="Older tool, kept for existing missions" sub="Executable task graphs created by Mira. Every node is real work with an owner, a state and a history." right={<Btn kind="primary" onClick={onNew}>New mission</Btn>}>
      {list.length === 0 ? <Card><Empty art="workflow" compact>No workflows yet. Start a mission and Mira will plan it here.</Empty></Card> : (
        <div className="split">
          <div className="stack" style={{ gap: 8 }}>{list.map((w) => (
            <div key={w.id} className={`list-item${w.id === current ? ' sel' : ''}`} onClick={() => select(w.id)}>
              <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><b style={{ fontSize: 13 }}>{w.title}</b><Tag color={WF_COLOR[w.status]}>{w.status.replace('_', ' ')}</Tag></div>
              <Progress value={w.progress} color={WF_COLOR[w.status]} /><small>{w.tasks.length} tasks · {ago(w.createdAt)} · {w.tokensUsed.toLocaleString()} tokens</small>
            </div>))}</div>
          {current && <Detail id={current} summary={workflows[current]} />}
        </div>)}
      {composing && <MissionComposer onClose={() => setComposing(false)} />}
    </Page>
  );
}

function Detail({ id, summary }: { id: string; summary: WorkflowDto }) {
  const [sub, setSub] = useState<Sub>('graph'); const [taskId, setTaskId] = useState<string | null>(null); const toast = useStore((s) => s.toast);
  const sig = summary.status + summary.tasks.map((t) => t.status + t.attempt + t.revisionCount).join(',');
  const { data: d, reload } = useAsync<WorkflowDetail>(() => api.workflow(id), [id, sig]);
  useEffect(() => { setTaskId(null); }, [id]);
  const act = async (a: 'pause' | 'resume' | 'stop') => { try { if (a === 'stop' && !await ask('Stop this workflow?')) return; await api.wfAction(id, a); useStore.getState().refreshWorkflows(); reload(); } catch (e) { toast({ kind: 'error', title: `Could not ${a}`, body: (e as Error).message }); } };
  const live = ['planning', 'running', 'paused', 'needs_attention'].includes(summary.status);
  return (
    <Card>
      <div className="hstack" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 240 }}><h2 style={{ fontSize: 17 }}>{summary.title}</h2><div className="muted" style={{ marginTop: 4, fontSize: 13 }}>{summary.objective}</div>
          <div className="hstack" style={{ marginTop: 8 }}><Tag color={WF_COLOR[summary.status]}>{summary.status.replace('_', ' ')}</Tag><Tag>{summary.tokensUsed.toLocaleString()} tokens</Tag><Tag>{summary.costUsd ? money(summary.costUsd) : 'cost n/a'}</Tag><Tag>run #{summary.runNumber}</Tag>{summary.budgetTokens && <Tag color="#a35a00">budget {summary.budgetTokens.toLocaleString()}</Tag>}</div>
          {summary.error && <div className="banner bad" style={{ marginTop: 8 }}>{summary.error}</div>}</div>
        <div className="hstack">
          {summary.status === 'paused' ? <Btn onClick={() => act('resume')}>▶ Resume</Btn> : <Btn onClick={() => act('pause')} disabled={!live}>❚❚ Pause</Btn>}<Btn kind="danger" onClick={() => act('stop')} disabled={!live}>■ Stop</Btn>
          {!live && <Btn kind="ghost" onClick={async () => { if (await ask('Delete this workflow and its history?')) { await api.deleteWorkflow(id); useStore.getState().selectWorkflow(null); useStore.getState().refreshWorkflows(); } }}>Delete</Btn>}
        </div>
      </div>
      {summary.summary && summary.status === 'completed' && <div className="banner" style={{ marginTop: 10, background: 'rgba(15,122,36,.1)', borderColor: 'rgba(15,122,36,.45)', color: '#0f7a24' }}>✓ {summary.summary}</div>}
      <div className="tabs" style={{ marginTop: 14 }}>{([['graph', 'Graph & tasks'], ['messages', 'Agent messages'], ['recovery', `Recovery${d?.recovery.length ? ` (${d.recovery.length})` : ''}`], ['deliverables', `Deliverables${d?.deliverables.length ? ` (${d.deliverables.length})` : ''}`], ['history', 'Execution history']] as [Sub, string][]).map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>)}</div>
      {sub === 'graph' && <><Graph tasks={summary.tasks} selected={taskId} onSelect={setTaskId} />{taskId && <TaskDetail key={taskId} task={summary.tasks.find((t) => t.id === taskId)!} onChange={reload} />}</>}
      {sub === 'messages' && <WfMessages id={id} sig={sig} />}
      {sub === 'recovery' && (d?.recovery.length ? <table className="t"><thead><tr><th>When</th><th>Agent</th><th>Failure</th><th>Action</th><th>Result</th></tr></thead><tbody>{d.recovery.map((r) => <tr key={r.id}><td>{ago(r.createdAt)}</td><td>{r.agentId ?? '—'}</td><td><Tag color="#c23526">{r.failureKind}</Tag><div className="muted" style={{ fontSize: 12 }}>{r.error.slice(0, 140)}</div></td><td>{r.strategy.replace(/_/g, ' ')}<div className="muted" style={{ fontSize: 12 }}>{r.detail}</div></td><td><Tag color={r.status === 'succeeded' ? '#0f7a24' : r.status === 'failed' ? '#c23526' : r.status === 'escalated' ? '#a35a00' : '#0a1623'}>{r.status}</Tag></td></tr>)}</tbody></table> : <Empty art="workflow" compact>No failures or recovery actions — clean run.</Empty>)}
      {sub === 'deliverables' && <Deliverables items={d?.deliverables ?? []} />}
      {sub === 'history' && (d ? <table className="t"><thead><tr><th>Run</th><th>Started</th><th>Ended</th><th>Status</th><th>Note</th></tr></thead><tbody>{d.executions.map((e) => <tr key={e.id}><td>#{e.runNumber}</td><td>{ago(e.startedAt)}</td><td>{e.endedAt ? ago(e.endedAt) : '—'}</td><td><Tag>{e.status}</Tag></td><td>{e.note}</td></tr>)}</tbody></table> : null)}
    </Card>
  );
}

/** Layered DAG layout: column = longest dependency chain, rows ordered to keep edges short. */
function Graph({ tasks, selected, onSelect }: { tasks: TaskDto[]; selected: string | null; onSelect: (id: string | null) => void }) {
  const agents = useStore((s) => s.agents);
  const layout = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t])); const level = new Map<string, number>();
    const lv = (t: TaskDto): number => { if (level.has(t.id)) return level.get(t.id)!; level.set(t.id, 0); const l = t.dependsOn.length ? Math.max(...t.dependsOn.map((d) => (byId.has(d) ? lv(byId.get(d)!) + 1 : 0))) : 0; level.set(t.id, l); return l; };
    tasks.forEach(lv);
    const cols: TaskDto[][] = []; tasks.forEach((t) => { (cols[level.get(t.id)!] ??= []).push(t); });
    const pos = new Map<string, { x: number; y: number }>(); const W = 214, H = 74, GX = 64, GY = 22;
    const maxRows = Math.max(...cols.map((c) => c.length), 1);
    cols.forEach((col, ci) => { col.sort((a, b) => { const av = a.dependsOn.map((d) => pos.get(d)?.y ?? 0); const bv = b.dependsOn.map((d) => pos.get(d)?.y ?? 0); return (av.length ? av.reduce((x, y) => x + y, 0) / av.length : 0) - (bv.length ? bv.reduce((x, y) => x + y, 0) / bv.length : 0); }); const off = ((maxRows - col.length) * (H + GY)) / 2; col.forEach((t, ri) => pos.set(t.id, { x: 12 + ci * (W + GX), y: 12 + off + ri * (H + GY) })); });
    return { pos, W, H, width: 24 + cols.length * (W + GX) - GX, height: 24 + maxRows * (H + GY) - GY };
  }, [tasks]);
  if (!tasks.length) return <Empty art="workflow" compact>Mira is still planning…</Empty>;
  const { pos, W, H } = layout;
  return (
    <div style={{ overflow: 'auto', border: '1px solid var(--line)', borderRadius: 12, background: 'rgba(26,26,26,.35)' }}>
      <svg className="graph" width={layout.width} height={layout.height} role="img" aria-label="Workflow task graph">
        <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#6b7280" /></marker></defs>
        {tasks.flatMap((t) => t.dependsOn.map((d) => { const a = pos.get(d); const b = pos.get(t.id); if (!a || !b) return null; const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2; const mx = (x1 + x2) / 2; const src = tasks.find((x) => x.id === d); return <path key={`${d}-${t.id}`} d={`M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2 - 2} ${y2}`} fill="none" stroke={src?.status === 'done' ? '#0f7a24' : '#d6deea'} strokeWidth={1.8} markerEnd="url(#arr)" opacity={0.85} />; }))}
        {tasks.map((t) => { const p = pos.get(t.id)!; const c = TASK_COLOR[t.status]; const ag = agents[t.agentId];
          return (
            <g key={t.id} className="node" transform={`translate(${p.x},${p.y})`} onClick={() => onSelect(selected === t.id ? null : t.id)} tabIndex={0} role="button" aria-label={`${t.title}, ${t.status}`} onKeyDown={(e) => e.key === 'Enter' && onSelect(t.id)}>
              <rect className="body" width={W} height={H} rx={12} fill="#f0f4fe" stroke={selected === t.id ? '#020520' : c} strokeWidth={selected === t.id ? 2.5 : 1.6} />
              <rect width={6} height={H} rx={3} fill={c} />
              <text x={18} y={22} fill="#020520" fontSize={13} fontWeight={600}>{t.title.length > 25 ? `${t.title.slice(0, 24)}…` : t.title}</text>
              <text x={18} y={40} fill="#6b7280" fontSize={11.5}>{ag?.name ?? '?'} · {t.kind}{t.revisionCount ? ` · rev ${t.revisionCount}` : ''}{t.attempt > 1 ? ` · try ${t.attempt}` : ''}</text>
              <text x={18} y={61} fill={c} fontSize={11.5} fontWeight={600}>{t.status.replace('_', ' ').toUpperCase()}</text>
              <rect x={W - 70} y={54} width={56} height={6} rx={3} fill="#e2e8f0" /><rect x={W - 70} y={54} width={56 * (t.status === 'done' ? 1 : t.progress)} height={6} rx={3} fill={c} />
            </g>); })}
      </svg>
    </div>
  );
}

function TaskDetail({ task, onChange }: { task: TaskDto; onChange: () => void }) {
  const { data } = useAsync(() => api.task(task.id), [task.id, task.status, task.attempt]); const agents = useStore((s) => s.agents); const toast = useStore((s) => s.toast); const [guidance, setGuidance] = useState('');
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <div className="hstack" style={{ justifyContent: 'space-between' }}><h3 style={{ fontSize: 15, textTransform: 'none', letterSpacing: 0, color: 'var(--text)' }}>{task.key} · {task.title}</h3><Tag color={TASK_COLOR[task.status]}>{task.status.replace('_', ' ')}</Tag></div>
      <div className="muted">{task.description}</div>
      <div className="hstack"><Tag>Owner: {agents[task.agentId]?.name}</Tag>{task.originalAgentId !== task.agentId && <Tag color="#a35a00">reassigned from {agents[task.originalAgentId]?.name}</Tag>}<Tag>{task.tokensUsed.toLocaleString()} tokens</Tag>{task.startedAt && task.endedAt && <Tag>{dur(Date.parse(task.endedAt) - Date.parse(task.startedAt))}</Tag>}</div>
      {task.error && <div className="banner bad">{task.error}</div>}
      {['failed', 'blocked', 'cancelled'].includes(task.status) && <div className="hstack" style={{ flexWrap: 'nowrap' }}><input placeholder="Optional guidance for the retry…" value={guidance} onChange={(e) => setGuidance(e.target.value)} /><Btn kind="primary" onClick={async () => { try { await api.retryTask(task.id, guidance || undefined); toast({ kind: 'success', title: 'Task re-queued' }); onChange(); } catch (e) { toast({ kind: 'error', title: 'Retry failed', body: (e as Error).message }); } }}>↻ Retry</Btn></div>}
      {task.result && <><small className="lbl">Result</small><pre className="block">{task.result}</pre></>}
      {data && data.tools.length > 0 && <><small className="lbl">Tool calls</small>{data.tools.map((t) => <div key={t.id} className="msg"><div className="who"><Tag color={t.status === 'ok' ? '#0f7a24' : t.status === 'awaiting_approval' ? '#a35a00' : '#c23526'}>{t.status}</Tag> {t.tool} · {t.level}</div><span className="mono">{JSON.stringify(t.args).slice(0, 220)}</span>{t.error && <div style={{ color: 'var(--bad)' }}>{t.error}</div>}</div>)}</>}
      {data && data.recovery.length > 0 && <><small className="lbl">Recovery</small>{data.recovery.map((r) => <div key={r.id} className="msg"><div className="who"><Tag color={r.status === 'succeeded' ? '#0f7a24' : '#c23526'}>{r.status}</Tag> {r.strategy.replace(/_/g, ' ')} · {r.failureKind}</div>{r.detail}</div>)}</>}
      {data && data.checkpoints.length > 0 && <details><summary className="muted" style={{ cursor: 'pointer' }}>Checkpoints ({data.checkpoints.length}) — the persisted transcript used to resume after a restart</summary><div className="stack" style={{ gap: 6, marginTop: 8 }}>{data.checkpoints.map((c) => <div key={c.seq} className="msg"><div className="who">#{c.seq} · {c.kind}</div><span className="mono" style={{ whiteSpace: 'pre-wrap' }}>{c.text.slice(0, 900)}</span></div>)}</div></details>}
    </div>
  );
}

function WfMessages({ id, sig }: { id: string; sig: string }) {
  const agents = useStore((s) => s.agents); const nm = (x: string) => (x === 'user' ? 'Owner' : x === 'system' ? 'System' : agents[x]?.name ?? x);
  const { data } = useAsync(() => api.wfMessages(id), [id, sig, useStore((s) => s.messages.length)]);
  if (!data?.length) return <Empty art="workflow" compact>No messages yet.</Empty>;
  return <div className="stack" style={{ gap: 8 }}>{data.map((m) => <div key={m.id} className={`msg${m.from === 'user' ? ' me' : ''}`}><div className="who"><b>{nm(m.from)}</b> → {nm(m.to)} <Tag>{m.type.replace(/_/g, ' ')}</Tag>{m.contextRefs.map((r) => <Tag key={r.id} color="#0a1623">↳ {r.label}</Tag>)}<span style={{ marginLeft: 'auto' }}>{ago(m.createdAt)}</span></div>{m.content}</div>)}</div>;
}
function Deliverables({ items }: { items: WorkflowDetail['deliverables'] }) {
  const [open, setOpen] = useState<string | null>(null); const { data } = useAsync(async () => (open ? api.deliverable(open) : null), [open]);
  if (!items.length) return <Empty art="workflow" compact>Nothing delivered yet.</Empty>;
  return <div className="stack">{items.map((d) => <div key={d.id} className="list-item" onClick={() => setOpen(open === d.id ? null : d.id)}><div className="hstack" style={{ justifyContent: 'space-between' }}><b>{d.title}</b><span className="hstack"><Tag>{d.kind.replace('_', ' ')}</Tag><a href={`/api/deliverables/${d.id}/download`} onClick={(e) => e.stopPropagation()}>Download</a></span></div><small>{d.path ? `workspace/${d.path} · ` : ''}{d.size.toLocaleString()} chars · {ago(d.createdAt)}</small>{open === d.id && data && <pre className="block">{data.content}</pre>}</div>)}</div>;
}

/* Legacy free-form missions (Mira plans a task graph). Creative work now starts from Studio → Projects. */
const MISSION_EXAMPLES = [
  'Research 50 AI startups, identify their founders, analyse their products, prepare personalized outreach emails, and organize the results into a report. Ask me before sending any email.',
  'Plan and draft a launch campaign for our new product, including three creative concepts and social posts.',
];
function MissionComposer({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(useStore.getState().composeDraft ?? ''); const [budget, setBudget] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const setupRequired = useStore((s) => s.setupRequired); const activeBrand = useStore((s) => s.brands.find((b) => b.id === s.activeBrandId)); const setTab = useStore((s) => s.setTab);
  const go = async () => {
    setBusy(true); setErr(null);
    try { const w = await api.createWorkflow(text.trim(), budget ? Number(budget) : null); useStore.setState((s) => ({ workflows: { ...s.workflows, [w.id]: w } })); setTab('office'); onClose(); }
    catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="New mission">
      <div><h2>New mission</h2><p className="muted" style={{ marginTop: 4 }}>{activeBrand ? <>For <b style={{ color: 'var(--hi)' }}>{activeBrand.name}</b>. Research and memories stay inside this brand.</> : <>Workspace-wide: no brand selected.</>} Mira plans it and the team executes; anything external waits for your approval.</p></div>
      <Field label="Objective"><textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="Describe the outcome you want, and any constraints." /></Field>
      <div className="hstack">{MISSION_EXAMPLES.map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setText(x)}>Example {i + 1}</Btn>)}</div>
      <Field label="Token budget (optional)" hint="The mission stops and asks you when the limit is reached."><input type="number" min={1000} step={1000} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No limit" /></Field>
      {setupRequired && <div className="banner warn"><span className="grow">No AI model is configured — agents cannot think without one.</span><Btn small kind="primary" onClick={() => { onClose(); setTab('env'); }}>Add a model</Btn></div>}
      {err && <div className="banner bad"><span className="grow">{err.msg}</span>{err.kind === 'no_model' && <Btn small onClick={() => { onClose(); setTab('env'); }}>Set up models</Btn>}</div>}
      <div className="modal-f"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={go} disabled={busy || text.trim().length < 8}>{busy ? 'Starting…' : 'Start mission'}</Btn></div>
    </Modal>
  );
}
