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
const SUBS: [Sub, string][] = [['overview', 'Overview'], ['tasks', 'Tasks'], ['messages', 'Messages'], ['memory', 'Memory'], ['tools', 'Tools'], ['config', 'Model']];
const LEVELS: PermissionLevel[] = ['autonomous', 'notify', 'approval', 'restricted'];
const LEVEL_COLOR: Record<string, string> = { autonomous: '#0f7a24', notify: '#0a1623', approval: '#a35a00', restricted: '#c23526' };
const TASK_COLOR: Record<string, string> = { done: '#0f7a24', running: '#0a1623', failed: '#c23526', waiting_approval: '#a35a00', pending: '#6b7280', queued: '#6b7280', blocked: '#a35a00', cancelled: '#6b7280' };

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
        {p && sub === 'tools' && <ToolsTab p={p} />}
        {p && sub === 'config' && <Config p={p} onSave={(b) => run(() => api.updateAgent(id, b), 'Model saved')} />}
      </div>
      {(sub === 'overview' || sub === 'messages') && <ChatBox agentId={id} name={agent.name} onSent={reload} />}
    </aside>
  );
}

function Overview({ p }: { p: AgentProfile }) {
  const u = p.usage.totals; const t = p.currentTask;
  return (
    <div className="stack">
      <div><small className="lbl">Current objective</small><div style={{ marginTop: 3 }}>{p.currentObjective ?? <span className="muted">None — idle</span>}</div></div>
      <div><small className="lbl">Current task</small>{t ? <div style={{ marginTop: 3 }}><b>{t.title}</b> <Tag color={TASK_COLOR[t.status]}>{t.status.replace('_', ' ')}</Tag><Progress value={t.progress} />{t.attempt > 1 && <small>attempt {t.attempt}</small>}</div> : <div className="muted" style={{ marginTop: 3 }}>No task right now</div>}</div>
      <dl className="kv">
        <dt>Personality</dt><dd>{p.agent.personality || '—'}</dd>{PERSONAS[p.agent.id] && <><dt>In the office</dt><dd>{PERSONAS[p.agent.id].vibe}<div className="hstack" style={{ flexWrap: 'wrap', gap: 4, marginTop: 6 }}>{PERSONAS[p.agent.id].traits.map((t) => <Tag key={t}>{t}</Tag>)}</div><small className="muted">Hangs out {PERSONAS[p.agent.id].hangout === 'shelves' ? 'by the bookshelves' : PERSONAS[p.agent.id].hangout === 'beanbag' ? 'on the bean bags' : 'on the sofa'}{PERSONAS[p.agent.id].game ? ` · plays ${PERSONAS[p.agent.id].game === 'pingpong' ? 'ping pong' : 'foosball'}` : ''}</small></dd></>}<dt>Model</dt><dd>{p.model ? `${p.model.model} · ${p.model.providerName}` : <span className="muted">none configured</span>}</dd>
        <dt>Tasks</dt><dd>{p.stats.done} done · {p.stats.running} running · {p.stats.failed} failed</dd><dt>Model calls</dt><dd>{u.calls} ({u.failedCalls} failed, {u.rateLimited} rate-limited)</dd>
        <dt>Tokens</dt><dd>{(u.inputTokens + u.outputTokens).toLocaleString()} <small>({u.inputTokens.toLocaleString()} in / {u.outputTokens.toLocaleString()} out)</small></dd><dt>Est. cost</dt><dd>{u.costUsd ? money(u.costUsd) : <span className="muted">n/a (set model prices in Settings)</span>}</dd>
        <dt>Memory</dt><dd>{p.memory.total} items</dd>
      </dl>
      <div><small>ERRORS & RECOVERY</small>
        {p.errors.failedTasks.length + p.errors.recovery.length === 0 ? <div className="muted" style={{ marginTop: 3 }}>No errors recorded</div> : <div className="stack" style={{ marginTop: 6, gap: 6 }}>
          {p.errors.failedTasks.map((f) => <div key={f.id} className="msg" style={{ borderColor: 'rgba(196,50,10,.5)' }}><div className="who">FAILED · {f.title}</div>{f.error}</div>)}
          {p.errors.recovery.slice(0, 6).map((r) => <div key={r.id} className="msg"><div className="who"><Tag color={r.status === 'succeeded' ? '#0f7a24' : r.status === 'failed' ? '#c23526' : r.status === 'escalated' ? '#a35a00' : '#0a1623'}>{r.status}</Tag> {r.strategy.replace(/_/g, ' ')} · {r.failureKind} · {ago(r.createdAt)}</div>{r.detail ?? r.error}</div>)}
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
function ToolsTab({ p }: { p: AgentProfile }) {
  return (
    <div className="stack">
      <div className="muted" style={{ fontSize: 12.5 }}>What {p.agent.name} can do is set by Foundry and enforced on every tool call. Anything paid or public waits for your approval.</div>
      <small className="lbl">Tools available now</small>
      <div className="hstack">{p.tools.map((t) => <Tag key={t.name} color={LEVEL_COLOR[t.level]}>{t.name} · {t.level}</Tag>)}</div>
      <small className="lbl">Recent tool calls</small>
      {p.toolExecutions.length === 0 ? <div className="muted">None yet</div> : p.toolExecutions.slice(0, 10).map((t) => <div key={t.id} className="msg"><div className="who"><Tag color={t.status === 'ok' ? '#0f7a24' : t.status === 'error' || t.status === 'denied' ? '#c23526' : '#a35a00'}>{t.status}</Tag> {t.tool} · {t.level} · {ago(t.startedAt)}</div><span className="mono">{JSON.stringify(t.args).slice(0, 160)}</span></div>)}
    </div>
  );
}
/** The only thing an owner changes on a teammate: which AI model it uses. Roles, instructions and permissions are fixed. */
function Config({ p, onSave }: { p: AgentProfile; onSave: (b: unknown) => void }) {
  const a = p.agent; const models = useAsync(() => api.providers(), []);
  const [model, setModel] = useState(a.config.modelConfigId ?? ''); const [fallback, setFallback] = useState(a.config.fallbackModelConfigIds[0] ?? '');
  const opts = models.data?.models ?? [];
  const label = (id: string) => { const m = opts.find((x) => x.id === id); const pr = models.data?.providers.find((x) => x.id === m?.providerId); return m ? `${m.label} · ${pr?.name ?? ''}` : id; };
  return (
    <div className="stack">
      <div className="muted" style={{ fontSize: 12.5 }}>Choose which AI model {a.name} uses. Add keys for new providers in Providers. {a.name}'s role and instructions are set by Foundry.</div>
      <Field label="Model"><select value={model} onChange={(e) => setModel(e.target.value)}><option value="">Workspace default</option>{opts.map((m) => <option key={m.id} value={m.id}>{label(m.id)}</option>)}</select></Field>
      <Field label="Backup model (used if the first one fails)"><select value={fallback} onChange={(e) => setFallback(e.target.value)}><option value="">None</option>{opts.map((m) => <option key={m.id} value={m.id}>{label(m.id)}</option>)}</select></Field>
      <div><Btn kind="primary" onClick={() => onSave({ config: { modelConfigId: model || null, fallbackModelConfigIds: fallback ? [fallback] : [] } })}>Save model</Btn></div>
    </div>
  );
}
function ChatBox({ agentId, name, onSent }: { agentId: string; name: string; onSent: () => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [reply, setReply] = useState<{ reply: string; actions: { type: string; ok: boolean; detail: string }[] } | null>(null); const toast = useStore((s) => s.toast);
  const send = async () => { if (!text.trim()) return; setBusy(true); try { const r = await api.chat(agentId, text.trim()); setReply(r); setText(''); onSent(); } catch (e) { toast({ kind: 'error', title: `${name} could not respond`, body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {reply && <div className="msg"><div className="who">{name} replied</div>{reply.reply}{reply.actions.length > 0 && <div style={{ marginTop: 4 }}>{reply.actions.map((a, i) => <Tag key={i} color={a.ok ? '#0f7a24' : '#c23526'}>{a.type}: {a.detail}</Tag>)}</div>}</div>}
      <div className="hstack" style={{ flexWrap: 'nowrap' }}><input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && send()} placeholder={`Tell ${name} something… (e.g. “help Noah with the research”)`} disabled={busy} /><Btn kind="primary" onClick={send} disabled={busy || !text.trim()}>{busy ? '…' : 'Send'}</Btn></div>
    </div>
  );
}
