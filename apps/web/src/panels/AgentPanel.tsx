import { PERSONAS } from '@foundry/shared';
import { Avatar, TEAM_COLOR, hasFace } from '../xray/brand';
import { useEffect, useRef, useState } from 'react';
import { PERMISSION_CATEGORIES, PERMISSION_LABELS, DEFAULT_PERMISSIONS, type PermissionCategory, type PermissionLevel } from '@foundry/shared';
import { api, type AgentProfile } from '../api';
import { useStore } from '../store';
import { STATUS_META } from '../office/status';
import { Portrait } from '../art';
import { Btn, Empty, Field, Progress, Tag, ago, dur, money, useAsync, ask } from '../ui';

type Sub = 'overview' | 'tasks' | 'messages' | 'memory' | 'tools' | 'config';
const SUBS: [Sub, string][] = [['overview', 'Overview'], ['tasks', 'Tasks'], ['messages', 'Messages'], ['memory', 'Memory'], ['tools', 'Tools'], ['config', 'Config']];
const LEVELS: PermissionLevel[] = ['autonomous', 'notify', 'approval', 'restricted'];
const LEVEL_COLOR: Record<string, string> = { autonomous: '#5fc9b8', notify: '#6fb0e8', approval: '#e3b45f', restricted: '#e57f78' };
const TASK_COLOR: Record<string, string> = { done: '#5fc9b8', running: '#8d9fd6', failed: '#e57f78', waiting_approval: '#e3b45f', pending: '#8a99ab', queued: '#8a99ab', blocked: '#e08e5c', cancelled: '#64748b' };

export function AgentPanel({ id, inline = false }: { id: string; inline?: boolean }) {
  const agent = useStore((s) => s.agents[id]); const presence = useStore((s) => s.presence[id]); const [sub, setSub] = useState<Sub>('overview');
  const { data: p, error, reload } = useAsync<AgentProfile>(() => api.profile(id), [id]);
  useEffect(() => { const t = setInterval(reload, 3000); return () => clearInterval(t); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const toast = useStore((s) => s.toast);
  if (!agent) return null;
  const meta = STATUS_META[presence?.status ?? 'idle'];
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast({ kind: 'success', title: ok }); reload(); } catch (e) { toast({ kind: 'error', title: 'Action failed', body: (e as Error).message }); } };
  return (
    <aside className={`apanel${inline ? ' inline' : ''}`} style={{ ['--accent' as string]: agent.appearance.accent }} aria-label={`${agent.name} profile`}>
      <div className="drawer-h">
        {hasFace(agent.id) ? <Avatar id={agent.id} name={agent.name} size={inline ? 64 : 52} ring={TEAM_COLOR[agent.id]} /> : <Portrait look={agent.appearance} size={inline ? 64 : 52} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="hstack" style={{ justifyContent: 'space-between' }}><h2 style={{ fontSize: 19 }}>{agent.name}</h2>{!inline && <button className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => useStore.getState().selectAgent(null)} aria-label="Close profile">✕</button>}</div>
          <div className="muted" style={{ fontSize: 12.5 }}>{agent.role}</div>
          <div style={{ marginTop: 7 }}><Tag color={meta.color}>{meta.label}</Tag> <span className="muted" style={{ fontSize: 12 }}>{presence?.caption}</span></div>
          <div className="hstack" style={{ marginTop: 10 }}>
            <Btn small onClick={() => useStore.getState().focus(id)}>◎ Focus</Btn>
            <Btn small onClick={() => run(() => (presence?.paused ? api.resumeAgent(id) : api.pauseAgent(id)))}>{presence?.paused ? '▶ Resume' : '❚❚ Pause'}</Btn>
            <Btn small disabled={!p?.stats.failed} onClick={() => run(() => api.retryAgent(id), 'Retrying failed task')}>↻ Retry failed</Btn>
          </div>
        </div>
      </div>
      <div className="tabs" style={{ padding: '0 10px', margin: 0 }}>{SUBS.map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>)}</div>
      <div className="drawer-b">
        {error && !p && <div className="banner bad">{error}</div>}
        {p && sub === 'overview' && <Overview p={p} />}
        {p && sub === 'tasks' && <Tasks p={p} onRetry={(tid) => run(() => api.retryTask(tid), 'Task re-queued')} />}
        {p && sub === 'messages' && <Messages p={p} />}
        {p && sub === 'memory' && <MemoryTab p={p} />}
        {p && sub === 'tools' && <ToolsTab p={p} onSave={(overrides) => run(() => api.updateAgent(id, { config: { permissionOverrides: overrides } }), 'Permissions updated')} />}
        {p && sub === 'config' && <Config p={p} onSave={(b) => run(() => api.updateAgent(id, b), 'Saved')} onDelete={() => run(async () => { await api.deleteAgent(id); useStore.getState().selectAgent(null); useStore.getState().refreshAgents(); }, 'Agent deleted')} />}
      </div>
      {(sub === 'overview' || sub === 'messages') && <ChatBox agentId={id} name={agent.name} onSent={reload} />}
    </aside>
  );
}

function Overview({ p }: { p: AgentProfile }) {
  const u = p.usage.totals; const t = p.currentTask;
  return (
    <div className="stack">
      <div><small>CURRENT OBJECTIVE</small><div style={{ marginTop: 3 }}>{p.currentObjective ?? <span className="muted">None — idle</span>}</div></div>
      <div><small>CURRENT TASK</small>{t ? <div style={{ marginTop: 3 }}><b>{t.title}</b> <Tag color={TASK_COLOR[t.status]}>{t.status.replace('_', ' ')}</Tag><Progress value={t.progress} />{t.attempt > 1 && <small>attempt {t.attempt}</small>}</div> : <div className="muted" style={{ marginTop: 3 }}>No task right now</div>}</div>
      <dl className="kv">
        <dt>Personality</dt><dd>{p.agent.personality || '—'}</dd>{PERSONAS[p.agent.id] && <><dt>In the office</dt><dd>{PERSONAS[p.agent.id].vibe}<div className="hstack" style={{ flexWrap: 'wrap', gap: 4, marginTop: 6 }}>{PERSONAS[p.agent.id].traits.map((t) => <Tag key={t}>{t}</Tag>)}</div><small className="muted">Hangs out {PERSONAS[p.agent.id].hangout === 'shelves' ? 'by the bookshelves' : PERSONAS[p.agent.id].hangout === 'beanbag' ? 'on the bean bags' : 'on the sofa'}{PERSONAS[p.agent.id].game ? ` · plays ${PERSONAS[p.agent.id].game === 'pingpong' ? 'ping pong' : 'foosball'}` : ''}</small></dd></>}<dt>Model</dt><dd>{p.model ? `${p.model.model} · ${p.model.providerName}` : <span className="muted">none configured</span>}</dd>
        <dt>Tasks</dt><dd>{p.stats.done} done · {p.stats.running} running · {p.stats.failed} failed</dd><dt>Model calls</dt><dd>{u.calls} ({u.failedCalls} failed, {u.rateLimited} rate-limited)</dd>
        <dt>Tokens</dt><dd>{(u.inputTokens + u.outputTokens).toLocaleString()} <small>({u.inputTokens.toLocaleString()} in / {u.outputTokens.toLocaleString()} out)</small></dd><dt>Est. cost</dt><dd>{u.costUsd ? money(u.costUsd) : <span className="muted">n/a (set model prices in Settings)</span>}</dd>
        <dt>Memory</dt><dd>{p.memory.total} items</dd>
      </dl>
      <div><small>ERRORS & RECOVERY</small>
        {p.errors.failedTasks.length + p.errors.recovery.length === 0 ? <div className="muted" style={{ marginTop: 3 }}>No errors recorded</div> : <div className="stack" style={{ marginTop: 6, gap: 6 }}>
          {p.errors.failedTasks.map((f) => <div key={f.id} className="msg" style={{ borderColor: 'rgba(248,113,113,.5)' }}><div className="who">FAILED · {f.title}</div>{f.error}</div>)}
          {p.errors.recovery.slice(0, 6).map((r) => <div key={r.id} className="msg"><div className="who"><Tag color={r.status === 'succeeded' ? '#5fc9b8' : r.status === 'failed' ? '#e57f78' : r.status === 'escalated' ? '#e3b45f' : '#6fb0e8'}>{r.status}</Tag> {r.strategy.replace(/_/g, ' ')} · {r.failureKind} · {ago(r.createdAt)}</div>{r.detail ?? r.error}</div>)}
        </div>}
      </div>
    </div>
  );
}
function Tasks({ p, onRetry }: { p: AgentProfile; onRetry: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!p.tasks.length) return <Empty art="activity" compact>No tasks yet.</Empty>;
  return <div className="stack" style={{ gap: 8 }}>{p.tasks.map((t) => (
    <div key={t.id} className="list-item" onClick={() => setOpen(open === t.id ? null : t.id)}>
      <div className="hstack" style={{ justifyContent: 'space-between' }}><b>{t.title}</b><Tag color={TASK_COLOR[t.status]}>{t.status.replace('_', ' ')}</Tag></div>
      <small>{t.key} · {t.kind} · {ago(t.createdAt)}{t.attempt > 1 ? ` · ${t.attempt} attempts` : ''}{t.revisionCount ? ` · ${t.revisionCount} revision(s)` : ''}{t.startedAt && t.endedAt ? ` · ${dur(Date.parse(t.endedAt) - Date.parse(t.startedAt))}` : ''} · {t.tokensUsed.toLocaleString()} tok</small>
      {t.error && <div style={{ color: 'var(--bad)', fontSize: 12.5 }}>{t.error}</div>}
      {open === t.id && <>{t.summary && <div className="muted">{t.summary}</div>}{t.result && <pre className="block">{t.result}</pre>}{t.status === 'failed' && <div><Btn small kind="primary" onClick={() => onRetry(t.id)}>↻ Retry this task</Btn></div>}</>}
    </div>))}</div>;
}
function Messages({ p }: { p: AgentProfile }) {
  const agents = useStore((s) => s.agents); const nm = (id: string) => (id === 'user' ? 'Owner' : id === 'system' ? 'System' : agents[id]?.name ?? id);
  const end = useRef<HTMLDivElement>(null); useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [p.messages.length]);
  if (!p.messages.length) return <Empty art="activity" compact>No messages yet. Say something below.</Empty>;
  return <div className="stack" style={{ gap: 8 }}>{p.messages.map((m) => <div key={m.id} className={`msg${m.from === 'user' ? ' me' : ''}`}><div className="who">{nm(m.from)} → {nm(m.to)} <Tag>{m.type.replace(/_/g, ' ')}</Tag> <span style={{ marginLeft: 'auto' }}>{ago(m.createdAt)}</span></div>{m.content}</div>)}<div ref={end} /></div>;
}
function MemoryTab({ p }: { p: AgentProfile }) {
  return <div className="stack"><div className="hstack">{Object.entries(p.memory.byKind).map(([k, n]) => <Tag key={k}>{k.replace('_', ' ')} · {n}</Tag>)}{!p.memory.total && <span className="muted">No memories yet — they form as {p.agent.name} completes tasks.</span>}</div>
    {p.memory.latest.map((m) => <div key={m.id} className="msg"><div className="who"><Tag>{m.kind}</Tag> {m.source ?? 'unknown source'} · {ago(m.updatedAt)}</div>{m.content}</div>)}
    <Btn small onClick={() => useStore.getState().setTab('memory')}>Open memory manager →</Btn></div>;
}
function ToolsTab({ p, onSave }: { p: AgentProfile; onSave: (o: Partial<Record<PermissionCategory, PermissionLevel>>) => void }) {
  const [o, setO] = useState(p.agent.config.permissionOverrides); const ws = useAsync(() => api.settings(), []);
  const eff = (c: PermissionCategory) => o[c] ?? ws.data?.permissions[c] ?? DEFAULT_PERMISSIONS[c];
  return (
    <div className="stack">
      <div className="muted" style={{ fontSize: 12.5 }}>Permission levels are enforced by the backend on every tool call. “Approval” pauses the agent until you decide; “Restricted” blocks the action and hides the tool.</div>
      <table className="t"><thead><tr><th>Capability</th><th>Level for {p.agent.name}</th></tr></thead><tbody>{PERMISSION_CATEGORIES.map((c) => (
        <tr key={c}><td>{PERMISSION_LABELS[c]}</td><td><select value={o[c] ?? ''} onChange={(e) => { const n = { ...o }; if (e.target.value) n[c] = e.target.value as PermissionLevel; else delete n[c]; setO(n); }} style={{ borderColor: LEVEL_COLOR[eff(c)] }}><option value="">Inherit ({ws.data?.permissions[c] ?? DEFAULT_PERMISSIONS[c]})</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></td></tr>))}</tbody></table>
      <div><Btn kind="primary" small onClick={() => onSave(o)}>Save permissions</Btn></div>
      <small>TOOLS CURRENTLY AVAILABLE</small>
      <div className="hstack">{p.tools.map((t) => <Tag key={t.name} color={LEVEL_COLOR[t.level]}>{t.name} · {t.level}</Tag>)}</div>
      <small>RECENT TOOL CALLS</small>
      {p.toolExecutions.length === 0 ? <div className="muted">None yet</div> : p.toolExecutions.slice(0, 10).map((t) => <div key={t.id} className="msg"><div className="who"><Tag color={t.status === 'ok' ? '#5fc9b8' : t.status === 'error' || t.status === 'denied' ? '#e57f78' : '#e3b45f'}>{t.status}</Tag> {t.tool} · {t.level} · {ago(t.startedAt)}</div><span className="mono">{JSON.stringify(t.args).slice(0, 160)}</span>{t.error && <div style={{ color: 'var(--bad)' }}>{t.error}</div>}</div>)}
    </div>
  );
}
function Config({ p, onSave, onDelete }: { p: AgentProfile; onSave: (b: unknown) => void; onDelete: () => void }) {
  const a = p.agent; const models = useAsync(() => api.providers(), []); const profs = useAsync(() => api.profiles(), []);
  const [f, setF] = useState({ role: a.role, title: a.title, personality: a.personality, instructions: a.instructions, enabled: a.enabled, modelConfigId: a.config.modelConfigId ?? '', fallback: a.config.fallbackModelConfigIds[0] ?? '', temperature: a.config.temperature ?? '', maxTokens: a.config.maxTokens ?? '', budgetTokens: a.config.budgetTokens ?? '', budgetCostUsd: a.config.budgetCostUsd ?? '', maxRetries: a.config.maxRetries, stepLimit: a.config.stepLimit, profileId: a.config.profileId ?? 'default' });
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const num = (v: string | number) => (v === '' ? null : Number(v));
  const opts = models.data?.models ?? [];
  const label = (id: string) => { const m = opts.find((x) => x.id === id); const pr = models.data?.providers.find((x) => x.id === m?.providerId); return m ? `${m.label} · ${pr?.name ?? ''}` : id; };
  return (
    <div className="stack">
      <div className="row2"><Field label="Role"><input value={f.role} onChange={(e) => set('role', e.target.value)} /></Field><Field label="Title"><input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field></div>
      <Field label="Personality"><textarea rows={2} value={f.personality} onChange={(e) => set('personality', e.target.value)} /></Field>
      <Field label="Standing instructions"><textarea rows={4} value={f.instructions} onChange={(e) => set('instructions', e.target.value)} /></Field>
      <Field label="Harness profile (context, verification, tool policy)"><select value={f.profileId} onChange={(e) => set('profileId', e.target.value)}>{(profs.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} (v{x.activeVersion.version})</option>)}</select></Field>
      <div className="row2">
        <Field label="Model (blank = workspace default)"><select value={f.modelConfigId} onChange={(e) => set('modelConfigId', e.target.value)}><option value="">Workspace default</option>{opts.map((m) => <option key={m.id} value={m.id}>{label(m.id)}</option>)}</select></Field>
        <Field label="Fallback model"><select value={f.fallback} onChange={(e) => set('fallback', e.target.value)}><option value="">None</option>{opts.map((m) => <option key={m.id} value={m.id}>{label(m.id)}</option>)}</select></Field>
      </div>
      <div className="row3"><Field label="Temperature"><input type="number" step="0.1" min={0} max={2} value={f.temperature} onChange={(e) => set('temperature', e.target.value)} placeholder="model default" /></Field><Field label="Max output tokens"><input type="number" value={f.maxTokens} onChange={(e) => set('maxTokens', e.target.value)} placeholder="default" /></Field><Field label="Max retries"><input type="number" min={0} max={8} value={f.maxRetries} onChange={(e) => set('maxRetries', Number(e.target.value))} /></Field></div>
      <div className="row3"><Field label="Token budget / workflow"><input type="number" value={f.budgetTokens} onChange={(e) => set('budgetTokens', e.target.value)} placeholder="none" /></Field><Field label="Cost budget / workflow ($)"><input type="number" step="0.01" value={f.budgetCostUsd} onChange={(e) => set('budgetCostUsd', e.target.value)} placeholder="none" /></Field><Field label="Max steps / task"><input type="number" min={1} max={40} value={f.stepLimit} onChange={(e) => set('stepLimit', Number(e.target.value))} /></Field></div>
      <label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Enabled (appears in the office and can receive work)</label>
      <div className="hstack"><Btn kind="primary" onClick={() => onSave({ role: f.role, title: f.title, personality: f.personality, instructions: f.instructions, enabled: f.enabled, config: { modelConfigId: f.modelConfigId || null, fallbackModelConfigIds: f.fallback ? [f.fallback] : [], temperature: num(f.temperature), maxTokens: num(f.maxTokens), budgetTokens: num(f.budgetTokens), budgetCostUsd: num(f.budgetCostUsd), maxRetries: f.maxRetries, stepLimit: f.stepLimit, profileId: f.profileId === 'default' ? null : f.profileId } })}>Save changes</Btn>
        {!a.builtin && <Btn kind="danger" onClick={async () => await ask(`Delete ${a.name}?`) && onDelete()}>Delete agent</Btn>}</div>
    </div>
  );
}
function ChatBox({ agentId, name, onSent }: { agentId: string; name: string; onSent: () => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [reply, setReply] = useState<{ reply: string; actions: { type: string; ok: boolean; detail: string }[] } | null>(null); const toast = useStore((s) => s.toast);
  const send = async () => { if (!text.trim()) return; setBusy(true); try { const r = await api.chat(agentId, text.trim()); setReply(r); setText(''); onSent(); } catch (e) { toast({ kind: 'error', title: `${name} could not respond`, body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {reply && <div className="msg"><div className="who">{name} replied</div>{reply.reply}{reply.actions.length > 0 && <div style={{ marginTop: 4 }}>{reply.actions.map((a, i) => <Tag key={i} color={a.ok ? '#5fc9b8' : '#e57f78'}>{a.type}: {a.detail}</Tag>)}</div>}</div>}
      <div className="hstack" style={{ flexWrap: 'nowrap' }}><input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && send()} placeholder={`Tell ${name} something… (e.g. “help Noah with the research”)`} disabled={busy} /><Btn kind="primary" onClick={send} disabled={busy || !text.trim()}>{busy ? '…' : 'Send'}</Btn></div>
    </div>
  );
}
