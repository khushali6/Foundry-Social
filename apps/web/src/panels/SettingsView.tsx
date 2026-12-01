import { useEffect, useState } from 'react';
import { DESK_SLOTS, PERMISSION_CATEGORIES, PERMISSION_LABELS, DEFAULT_PERMISSIONS, type ModelConfigDto, type PermissionLevel, type ProviderDto, type SettingsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Tag, ago, money, useAsync } from '../ui';

type Sub = 'models' | 'agents' | 'permissions' | 'execution' | 'tools' | 'appearance' | 'data';
const SUBS: [Sub, string][] = [['models', 'AI models'], ['agents', 'Agents'], ['permissions', 'Permissions'], ['execution', 'Execution & budgets'], ['tools', 'Tools'], ['appearance', 'Notifications & appearance'], ['data', 'Data']];
const LEVELS: PermissionLevel[] = ['autonomous', 'notify', 'approval', 'restricted'];

export function SettingsView({ onSetup }: { onSetup?: () => void }) {
  const [sub, setSub] = useState<Sub>('models');
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Settings</h2><div className="sub">Everything is stored locally. API keys never leave the backend.</div></div>
      <div className="tabs">{SUBS.map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>)}</div>
      {sub === 'models' && <Models onSetup={onSetup} />}{sub === 'agents' && <Agents />}{sub === 'permissions' && <Permissions />}{sub === 'execution' && <Execution />}{sub === 'tools' && <Tools />}{sub === 'appearance' && <Appearance />}{sub === 'data' && <Data />}
    </div></div>
  );
}

function useSettings() {
  const { data, reload } = useAsync(() => api.settings(), []); const toast = useStore((s) => s.toast);
  const save = async (p: Partial<SettingsDto>, ok = 'Settings saved') => { try { await api.patchSettings(p); toast({ kind: 'success', title: ok }); reload(); useStore.getState().refreshSnapshot(); } catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); } };
  return { s: data, save, reload };
}

function Models({ onSetup }: { onSetup?: () => void }) {
  const { data, reload } = useAsync(() => api.providers(), []); const usage = useAsync(() => api.analytics(), []); const toast = useStore((s) => s.toast); const { save } = useSettings();
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast({ kind: 'success', title: ok }); reload(); useStore.getState().refreshSnapshot(); } catch (e) { toast({ kind: 'error', title: 'Failed', body: (e as Error).message }); } };
  const [test, setTest] = useState<Record<string, string>>({});
  const doTest = async (id: string, model?: string) => { setTest((t) => ({ ...t, [id + (model ?? '')]: 'testing…' })); const r = await api.testProvider(id, model); setTest((t) => ({ ...t, [id + (model ?? '')]: r.ok ? `✓ ${r.latencyMs}ms${r.sample ? ` · “${r.sample}”` : ''}${r.models ? ` · ${r.models.length} models` : ''}` : `✕ ${r.error}` })); };
  if (!data) return <Empty art="search" compact>Loading…</Empty>;
  const { providers, models, settings } = data;
  return (
    <div className="stack">
      <div className="hstack" style={{ justifyContent: 'space-between' }}><div className="muted">Add providers with your own keys, choose models, then set a default and fallbacks. Assign models per agent from each agent’s Config tab.</div><Btn kind="primary" onClick={onSetup}>＋ Add provider</Btn></div>
      {providers.length === 0 && <Card><Empty art="search" compact>No providers yet. Use “Add provider” to connect OpenAI, Gemini, Groq, OpenRouter, Anthropic, a local Ollama, or any OpenAI-compatible endpoint.</Empty></Card>}
      {providers.map((p) => <ProviderCard key={p.id} p={p} models={models.filter((m) => m.providerId === p.id)} defaultId={settings.defaultModelConfigId} fallbacks={settings.fallbackModelConfigIds} testMsg={test} onTest={doTest} run={run} setDefaults={(d, f) => save({ defaultModelConfigId: d, fallbackModelConfigIds: f }, 'Model defaults saved').then(reload)} />)}
      <Card title="Usage & errors by model">{(usage.data?.usage.byModel.length ?? 0) === 0 ? <Empty art="search" compact>No model calls yet.</Empty> : <table className="t"><thead><tr><th>Model</th><th>Calls</th><th>Failed</th><th>Tokens</th><th>Est. cost</th></tr></thead><tbody>{usage.data!.usage.byModel.map((m) => <tr key={m.model}><td className="mono">{m.model}</td><td>{m.calls}</td><td style={{ color: m.failed ? 'var(--bad)' : undefined }}>{m.failed}</td><td>{m.tokens.toLocaleString()}</td><td>{m.costUsd ? money(m.costUsd) : 'n/a'}</td></tr>)}</tbody></table>}
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Costs are estimates computed only from the per-million-token prices you enter for each model. Rate limit hits: {usage.data?.usage.totals.rateLimited ?? 0}.</div></Card>
    </div>
  );
}
function ProviderCard({ p, models, defaultId, fallbacks, testMsg, onTest, run, setDefaults }: { p: ProviderDto; models: ModelConfigDto[]; defaultId: string | null; fallbacks: string[]; testMsg: Record<string, string>; onTest: (id: string, model?: string) => void; run: (fn: () => Promise<unknown>, ok?: string) => void; setDefaults: (d: string | null, f: string[]) => void }) {
  const [edit, setEdit] = useState(false); const [key, setKey] = useState(''); const [url, setUrl] = useState(p.baseUrl); const [name, setName] = useState(p.name);
  const [avail, setAvail] = useState<string[]>([]); const [newModel, setNewModel] = useState('');
  useEffect(() => { if (p.hasCredential || p.kind === 'ollama' || p.kind === 'openai_compatible') api.providerModels(p.id).then((r) => setAvail(r.models), () => setAvail([])); }, [p.id, p.hasCredential, p.baseUrl]);
  return (
    <Card title={<span>{p.name} <Tag>{p.kind}</Tag></span>} right={<span className="hstack"><Btn small onClick={() => onTest(p.id)}>Test connection</Btn><Btn small onClick={() => setEdit(!edit)}>Edit</Btn><Btn small kind="danger" onClick={() => confirm(`Remove ${p.name} and its models and key?`) && run(() => api.deleteProvider(p.id), 'Provider removed')}>Remove</Btn></span>}>
      <div className="hstack"><small className="mono">{p.baseUrl}</small>{p.hasCredential ? <Tag color="#34d399">key {p.keyHint} ({p.keySource})</Tag> : <Tag color="#fbbf24">no key</Tag>}{testMsg[p.id] && <span style={{ fontSize: 12.5, color: testMsg[p.id].startsWith('✓') ? 'var(--good)' : 'var(--muted)' }}>{testMsg[p.id]}</span>}</div>
      {edit && <div className="stack" style={{ marginTop: 10 }}><div className="row2"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Endpoint"><input value={url} onChange={(e) => setUrl(e.target.value)} /></Field></div><Field label="Replace API key" hint="Write-only. The current key is never shown."><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="paste a new key" /></Field>
        <div className="hstack"><Btn kind="primary" onClick={() => { run(() => api.updateProvider(p.id, { name, baseUrl: url, apiKey: key || undefined }), 'Provider updated'); setKey(''); setEdit(false); }}>Save</Btn>{p.keySource === 'stored' && <Btn kind="danger" onClick={() => confirm('Delete the stored API key?') && run(() => api.removeCredential(p.id), 'Key deleted')}>Delete stored key</Btn>}</div></div>}
      <table className="t" style={{ marginTop: 10 }}><thead><tr><th>Model</th><th>Role</th><th>$/M in</th><th>$/M out</th><th>Temp</th><th>Max tok</th><th /></tr></thead><tbody>
        {models.map((m) => <ModelRow key={m.id} m={m} isDefault={defaultId === m.id} isFallback={fallbacks.includes(m.id)} msg={testMsg[p.id + m.model]} onTest={() => onTest(p.id, m.model)} onDefault={() => setDefaults(m.id, fallbacks.filter((x) => x !== m.id))} onFallback={() => setDefaults(defaultId, fallbacks.includes(m.id) ? fallbacks.filter((x) => x !== m.id) : [...fallbacks, m.id])} onSave={(b) => run(() => api.updateModel(m.id, b), 'Model updated')} onDelete={() => run(() => api.deleteModel(m.id), 'Model removed')} />)}
        {models.length === 0 && <tr><td colSpan={7} className="muted">No models added yet.</td></tr>}</tbody></table>
      <div className="hstack" style={{ marginTop: 10, flexWrap: 'nowrap' }}><input list={`avail-${p.id}`} value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="Add a model (pick or type an id)" /><datalist id={`avail-${p.id}`}>{avail.map((m) => <option key={m} value={m} />)}</datalist><Btn kind="primary" disabled={!newModel.trim()} onClick={() => { run(() => api.createModel({ providerId: p.id, model: newModel.trim() }), 'Model added'); setNewModel(''); }}>Add model</Btn></div>
    </Card>
  );
}
function ModelRow({ m, isDefault, isFallback, msg, onTest, onDefault, onFallback, onSave, onDelete }: { m: ModelConfigDto; isDefault: boolean; isFallback: boolean; msg?: string; onTest: () => void; onDefault: () => void; onFallback: () => void; onSave: (b: unknown) => void; onDelete: () => void }) {
  const [v, setV] = useState({ i: m.inputPricePerM ?? '', o: m.outputPricePerM ?? '', t: m.temperature ?? '', k: m.maxTokens ?? '' }); const n = (x: string | number) => (x === '' ? null : Number(x));
  const dirty = n(v.i) !== m.inputPricePerM || n(v.o) !== m.outputPricePerM || n(v.t) !== m.temperature || n(v.k) !== m.maxTokens;
  return (
    <tr><td><div className="mono">{m.model}</div>{msg && <small>{msg}</small>}</td><td>{isDefault ? <Tag color="#a78bfa">default</Tag> : isFallback ? <Tag color="#22d3ee">fallback</Tag> : <span className="muted">—</span>}</td>
      <td><input style={{ width: 70 }} type="number" step="0.01" value={v.i} onChange={(e) => setV({ ...v, i: e.target.value })} placeholder="—" /></td><td><input style={{ width: 70 }} type="number" step="0.01" value={v.o} onChange={(e) => setV({ ...v, o: e.target.value })} placeholder="—" /></td>
      <td><input style={{ width: 58 }} type="number" step="0.1" value={v.t} onChange={(e) => setV({ ...v, t: e.target.value })} placeholder="auto" /></td><td><input style={{ width: 76 }} type="number" value={v.k} onChange={(e) => setV({ ...v, k: e.target.value })} placeholder="auto" /></td>
      <td><div className="hstack" style={{ flexWrap: 'nowrap' }}>{dirty && <Btn small kind="primary" onClick={() => onSave({ inputPricePerM: n(v.i), outputPricePerM: n(v.o), temperature: n(v.t), maxTokens: n(v.k) })}>Save</Btn>}<Btn small onClick={onTest}>Test</Btn><Btn small disabled={isDefault} onClick={onDefault}>Default</Btn><Btn small disabled={isDefault} onClick={onFallback}>{isFallback ? 'Unfallback' : 'Fallback'}</Btn><Btn small kind="danger" onClick={onDelete}>✕</Btn></div></td></tr>
  );
}

function Agents() {
  const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const { data } = useAsync(() => api.providers(), []); const toast = useStore((s) => s.toast);
  const [f, setF] = useState({ name: '', role: '', personality: '', instructions: '' }); const used = order.length;
  const create = async () => { try { await api.createAgent({ ...f }); setF({ name: '', role: '', personality: '', instructions: '' }); await useStore.getState().refreshAgents(); toast({ kind: 'success', title: 'Agent added to the office' }); } catch (e) { toast({ kind: 'error', title: 'Could not create agent', body: (e as Error).message }); } };
  const assign = async (id: string, modelConfigId: string) => { await api.updateAgent(id, { config: { modelConfigId: modelConfigId || null } }); await useStore.getState().refreshAgents(); toast({ kind: 'success', title: 'Model assigned' }); };
  return (
    <div className="stack">
      <Card title="Team">
        <table className="t"><thead><tr><th>Agent</th><th>Role</th><th>Model</th><th>Enabled</th><th /></tr></thead><tbody>{order.map((id) => { const a = agents[id]; if (!a) return null; return (
          <tr key={id}><td><b style={{ color: a.appearance.accent }}>{a.name}</b> {a.builtin && <Tag>built-in</Tag>} {a.canPlan && <Tag color="#fbbf24">coordinator</Tag>}</td><td>{a.role}</td>
            <td><select style={{ width: 230 }} value={a.config.modelConfigId ?? ''} onChange={(e) => assign(a.id, e.target.value)}><option value="">Workspace default</option>{data?.models.map((m) => <option key={m.id} value={m.id}>{m.label} · {data.providers.find((p) => p.id === m.providerId)?.name}</option>)}</select></td>
            <td><input type="checkbox" style={{ width: 'auto' }} checked={a.enabled} onChange={async (e) => { await api.updateAgent(a.id, { enabled: e.target.checked }); useStore.getState().refreshAgents(); }} aria-label={`Enable ${a.name}`} /></td><td><Btn small onClick={() => { useStore.getState().setTab('office'); useStore.getState().selectAgent(a.id, true); }}>Open</Btn></td></tr>); })}</tbody></table>
      </Card>
      <Card title={`Add an agent (${used}/${DESK_SLOTS.length} workstations used)`}>
        <div className="stack"><div className="row2"><Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Role"><input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="e.g. Data Analyst" /></Field></div>
          <Field label="Personality"><input value={f.personality} onChange={(e) => setF({ ...f, personality: e.target.value })} /></Field><Field label="Instructions"><textarea value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} rows={3} /></Field>
          <div><Btn kind="primary" disabled={!f.name.trim() || f.role.trim().length < 2 || used >= DESK_SLOTS.length} onClick={create}>Create agent</Btn> <small>They get a desk, a character and default permissions; tune model, tools and permissions in their profile.</small></div></div>
      </Card>
    </div>
  );
}

function Permissions() {
  const { s, save } = useSettings(); const [p, setP] = useState<Record<string, PermissionLevel>>({}); useEffect(() => { if (s) setP(s.permissions as Record<string, PermissionLevel>); }, [s]);
  if (!s) return <Empty art="search" compact>Loading…</Empty>;
  return (
    <Card title="Workspace permission defaults" right={<Btn kind="primary" small onClick={() => save({ permissions: p })}>Save</Btn>}>
      <div className="muted" style={{ marginBottom: 10, fontSize: 12.5 }}><b>Autonomous</b>: runs without asking · <b>Notify</b>: runs and tells you · <b>Approval</b>: waits for your decision · <b>Restricted</b>: blocked. Individual agents can override these in their profile.</div>
      <table className="t"><thead><tr><th>Capability</th><th>Default</th><th>Level</th></tr></thead><tbody>{PERMISSION_CATEGORIES.map((c) => <tr key={c}><td>{PERMISSION_LABELS[c]}</td><td><small>{DEFAULT_PERMISSIONS[c]}</small></td><td><select style={{ width: 170 }} value={p[c] ?? ''} onChange={(e) => { const n = { ...p }; if (e.target.value) n[c] = e.target.value as PermissionLevel; else delete n[c]; setP(n); }}><option value="">Default ({DEFAULT_PERMISSIONS[c]})</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></td></tr>)}</tbody></table>
    </Card>
  );
}

function Execution() {
  const { s, save } = useSettings(); const [f, setF] = useState<Record<string, string>>({}); useEffect(() => { if (s) setF({ maxParallelTasks: String(s.maxParallelTasks), maxRetries: String(s.maxRetries), maxHelpRequestsPerTask: String(s.maxHelpRequestsPerTask), maxMessagesPerWorkflow: String(s.maxMessagesPerWorkflow), maxTasksPerPlan: String(s.maxTasksPerPlan), maxRevisions: String(s.maxRevisions), taskTimeoutMs: String(s.taskTimeoutMs / 1000), workflowBudgetTokens: s.workflowBudgetTokens?.toString() ?? '', taskBudgetTokens: s.taskBudgetTokens?.toString() ?? '', idleToLoungeSec: String(s.idleToLoungeSec), memoryRetentionDays: s.memoryRetentionDays?.toString() ?? '' }); }, [s]);
  if (!s) return <Empty art="search" compact>Loading…</Empty>;
  const F = ({ k, label, hint }: { k: string; label: string; hint?: string }) => <Field label={label} hint={hint}><input type="number" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const n = (k: string) => (f[k] === '' ? null : Number(f[k]));
  return (
    <Card title="Execution limits & budgets" right={<Btn kind="primary" small onClick={() => save({ maxParallelTasks: n('maxParallelTasks')!, maxRetries: n('maxRetries')!, maxHelpRequestsPerTask: n('maxHelpRequestsPerTask')!, maxMessagesPerWorkflow: n('maxMessagesPerWorkflow')!, maxTasksPerPlan: n('maxTasksPerPlan')!, maxRevisions: n('maxRevisions')!, taskTimeoutMs: n('taskTimeoutMs')! * 1000, workflowBudgetTokens: n('workflowBudgetTokens'), taskBudgetTokens: n('taskBudgetTokens'), idleToLoungeSec: n('idleToLoungeSec')!, memoryRetentionDays: n('memoryRetentionDays') } as never)}>Save</Btn>}>
      <div className="grid3"><F k="maxParallelTasks" label="Max parallel tasks" hint="Across all agents" /><F k="maxRetries" label="Default max retries" hint="Model call & task retries" /><F k="maxRevisions" label="Max review revisions" hint="Then asks you" />
        <F k="maxHelpRequestsPerTask" label="Help requests / task" hint="Agent-to-agent questions" /><F k="maxMessagesPerWorkflow" label="Agent chatter cap / workflow" hint="Loop protection" /><F k="maxTasksPerPlan" label="Max tasks per plan" />
        <F k="taskTimeoutMs" label="Task timeout (seconds)" /><F k="workflowBudgetTokens" label="Token budget per workflow" hint="Empty = unlimited" /><F k="taskBudgetTokens" label="Token budget per task" hint="Empty = unlimited" />
        <F k="idleToLoungeSec" label="Idle → lounge after (s)" /><F k="memoryRetentionDays" label="Memory retention (days)" hint="Low-importance items older than this are pruned" /></div>
    </Card>
  );
}

function Tools() {
  const tools = useAsync(() => api.tools(), []); const { s, save } = useSettings(); const [prov, setProv] = useState<SettingsDto['searchProvider']>('duckduckgo'); const [base, setBase] = useState(''); const [from, setFrom] = useState('');
  useEffect(() => { if (s) { setProv(s.searchProvider); setBase(s.searchBaseUrl ?? ''); setFrom(s.emailFrom ?? ''); } }, [s]);
  return (
    <div className="stack">
      <Card title="Web search" right={<Btn kind="primary" small onClick={() => save({ searchProvider: prov, searchBaseUrl: base || null, emailFrom: from || null })}>Save</Btn>}>
        <div className="row2"><Field label="Search provider" hint="DuckDuckGo needs no key but may rate-limit. Brave/Tavily keys go in the runtime .env (BRAVE_API_KEY / TAVILY_API_KEY)."><select value={prov} onChange={(e) => setProv(e.target.value as never)}><option value="duckduckgo">DuckDuckGo (no key)</option><option value="brave">Brave Search API</option><option value="tavily">Tavily</option><option value="searxng">SearXNG (self-hosted)</option></select></Field>{prov === 'searxng' && <Field label="SearXNG base URL"><input value={base} onChange={(e) => setBase(e.target.value)} placeholder="http://127.0.0.1:8080" /></Field>}</div>
        <div style={{ marginTop: 10 }}><Field label="Email sender address" hint={s?.smtpConfigured ? 'SMTP is configured — approved emails will really be sent.' : 'SMTP is not configured (set SMTP_* in .env). Approved emails will fail with a clear message; drafts still work.'}><input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="you@example.com" /></Field></div>
      </Card>
      <Card title="Registered tools">{!tools.data ? <Empty art="search" compact>Loading…</Empty> : <table className="t"><thead><tr><th>Tool</th><th>Category</th><th>Default level</th><th>Description</th></tr></thead><tbody>{tools.data.map((t) => <tr key={t.name}><td className="mono">{t.name}</td><td>{PERMISSION_LABELS[t.category]}</td><td><Tag color={{ autonomous: '#34d399', notify: '#60a5fa', approval: '#fbbf24', restricted: '#f87171' }[t.defaultLevel]}>{t.defaultLevel}</Tag></td><td className="muted">{t.description}</td></tr>)}</tbody></table>}</Card>
    </div>
  );
}

function Appearance() {
  const quality = useStore((s) => s.quality); const muted = useStore((s) => s.muted); const labels = useStore((s) => s.showLabels); const { s, save } = useSettings();
  const [desk, setDesk] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  return (
    <div className="stack">
      <Card title="Appearance">
        <div className="stack"><Field label="Graphics quality" hint="Low-performance mode disables shadows and bloom, lowers resolution; rendering also pauses while the tab is hidden."><select value={quality} onChange={(e) => useStore.getState().setQuality(e.target.value as never)}><option value="high">High — shadows, bloom</option><option value="low">Low-performance</option></select></Field>
          <label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={labels} onChange={(e) => useStore.setState({ showLabels: e.target.checked })} /> Show name & status labels above characters</label>
          <label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={!muted} onChange={(e) => useStore.getState().setMuted(!e.target.checked)} /> Sound effects (synthesized, off by default)</label></div>
      </Card>
      <Card title="Notifications">
        <label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={s?.notifications.desktop ?? false} onChange={async (e) => { if (e.target.checked && typeof Notification !== 'undefined') setDesk(await Notification.requestPermission()); await save({ notifications: { sound: s?.notifications.sound ?? false, desktop: e.target.checked } }); }} /> Desktop notifications for approvals (permission: {desk})</label>
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>In-app toasts always appear for approvals, failures, blocked actions and completed workflows.</div>
      </Card>
    </div>
  );
}

function Data() {
  const { data, reload } = useAsync(() => api.backups(), []); const toast = useStore((s) => s.toast); const [days, setDays] = useState('30');
  return (
    <div className="stack">
      <Card title="Credits — 3D assets">
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
          <li>Characters and animations: Microsoft Rocketbox Avatar Library, © 2020 Microsoft, MIT License.</li>
          <li>“Glam Velvet Sofa” — Khronos glTF Sample Assets, licensed CC BY 4.0.</li>
          <li>“Diffuse Transmission Plant” by Eric Chadwick — Khronos glTF Sample Assets, licensed CC BY 4.0.</li>
          <li>“Sheen Chair” — Khronos glTF Sample Assets, CC0. City buildings — Kenney City Kit, CC0.</li>
          <li>Full list with file hashes: <code>apps/web/public/assets/LICENSES.md</code>.</li>
        </ul>
      </Card>
      <Card title="Backups" right={<Btn kind="primary" small onClick={async () => { const r = await api.backup(); toast({ kind: 'success', title: 'Backup created', body: r.file }); reload(); }}>Back up now</Btn>}>
        {!data?.length ? <Empty art="search" compact>No backups yet.</Empty> : <table className="t"><tbody>{data.map((b) => <tr key={b.name}><td className="mono">{b.name}</td><td>{(b.bytes / 1024).toFixed(0)} KB</td></tr>)}</tbody></table>}
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Backups are consistent SQLite snapshots in <span className="mono">data/backups/</span>. Restore with <span className="mono">npm run restore -- &lt;file&gt;</span> while Foundry is stopped (see README). API keys are encrypted with <span className="mono">data/master.key</span> — back that up too.</div>
      </Card>
      <Card title="Housekeeping"><div className="hstack"><Field label="Delete event log entries older than (days)"><input style={{ width: 120 }} type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field><Btn onClick={async () => { const r = await api.pruneEvents(Number(days)); toast({ kind: 'info', title: `Removed ${r.removed} old events` }); }}>Prune events</Btn><Btn onClick={async () => { const r = await api.pruneMemory(); toast({ kind: 'info', title: `Removed ${r.removed} memories` }); }}>Apply memory retention</Btn></div></Card>
    </div>
  );
}
export { ago };
