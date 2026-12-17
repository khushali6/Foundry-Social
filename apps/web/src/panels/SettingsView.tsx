import { useEffect, useState } from 'react';
import { DESK_SLOTS, PERMISSION_CATEGORIES, PERMISSION_LABELS, DEFAULT_PERMISSIONS, type ModelConfigDto, type PermissionLevel, type ProviderDto, type SettingsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, Field, Loading, Tag, ago, fmtDate, money, useAsync, ask } from '../ui';
import { Page, useBrand } from '../intel/common';
import { intel } from '../intel/api';
import { JobsPanel, LimitsPanel, UsagePanel } from '../intel/OpsView';
import { KillSwitchCard } from './HarnessLab';
import { Help, YourData, useMultiUser } from './YourData';

type Sub = 'workspace' | 'brand' | 'models' | 'claude' | 'ollama' | 'firecrawl' | 'zernio' | 'agents' | 'budgets' | 'storage' | 'backup' | 'appearance' | 'data' | 'help';
const GROUPS: { label: string; items: [Sub, string][] }[] = [
  { label: 'General', items: [['workspace', 'Workspace'], ['brand', 'Brand'], ['appearance', 'Appearance']] },
  { label: 'Models and connections', items: [['models', 'AI models'], ['claude', 'Claude API'], ['ollama', 'Ollama'], ['firecrawl', 'Firecrawl'], ['zernio', 'Zernio']] },
  { label: 'AI team', items: [['agents', 'Models per teammate']] },
  { label: 'Limits and data', items: [['budgets', 'Budgets'], ['storage', 'Storage'], ['backup', 'Backup'], ['data', 'Your data']] },
  { label: 'Support', items: [['help', 'Help and diagnostics']] },
];

export function SettingsView({ onSetup }: { onSetup?: () => void }) {
  const [sub, setSub] = useState<Sub>(() => { try { return (localStorage.getItem('foundry.settings') as Sub) || 'workspace'; } catch { return 'workspace'; } });
  const pick = (k: Sub) => { setSub(k); try { localStorage.setItem('foundry.settings', k); } catch { /* ignore */ } };
  const title = GROUPS.flatMap((g) => g.items).find(([k]) => k === sub)?.[1] ?? 'Settings';
  return (
    <Page title="Advanced configuration" sub="Every setting in one place. API keys stay on the server: they are never sent back to this page and cannot be read again after saving.">
      <div className="setlayout">
        <nav className="setnav" aria-label="Settings categories">{GROUPS.map((g) => <div key={g.label}><h5>{g.label}</h5>{g.items.map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} aria-current={sub === k ? 'page' : undefined} onClick={() => pick(k)}>{l}</button>)}</div>)}</nav>
        <section className="setbody" aria-label={title}>
          {sub === 'workspace' && <Workspace />}{sub === 'brand' && <BrandSettings />}{sub === 'models' && <Models onSetup={onSetup} />}
          {sub === 'claude' && <Connector kind="anthropic" />}{sub === 'ollama' && <Connector kind="ollama" />}{sub === 'firecrawl' && <Connector kind="firecrawl" />}{sub === 'zernio' && <Connector kind="zernio" />}
          {sub === 'agents' && <Agents />}
          {sub === 'budgets' && <Budgets />}{sub === 'storage' && <Storage />}{sub === 'backup' && <Backup />}{sub === 'appearance' && <Appearance />}
          {sub === 'data' && <YourData />}{sub === 'help' && <Help />}
        </section>
      </div>
    </Page>
  );
}

function Workspace() {
  const brands = useStore((s) => s.brands); const order = useStore((s) => s.order); const setTab = useStore((s) => s.setTab); const { s } = useSettings(); const env = useAsync(() => api.env(), []); const multi = useMultiUser();
  return (
    <div className="stack lg">
      <KillSwitchCard />
      <Card title="Workspace">
        <dl className="kv"><dt>Mode</dt><dd>{multi ? 'Shared server. Your data is kept in a space only your account can open; services you connect receive what they need for each job.' : 'On this computer. Data lives in the local SQLite database and data folder; services you connect receive what they need for each job.'}</dd><dt>Brands</dt><dd>{brands.length}</dd><dt>Agents</dt><dd>{order.length}</dd><dt>Default model</dt><dd>{env.data?.defaultModel ? `${env.data.defaultModel.model}${env.data.defaultModel.provider ? ` via ${env.data.defaultModel.provider}` : ''}` : 'None set'}</dd>
          <dt>Web search</dt><dd>{s?.searchProvider ?? '…'}</dd><dt>Email sending</dt><dd>{s ? (s.smtpConfigured ? 'SMTP configured, each send needs your approval' : 'Not configured, drafts only') : '…'}</dd></dl>
      </Card>
      <Card title="Readiness">{!env.data ? <Loading /> : <ul className="checks">{env.data.checks.map((c) => <li key={c.id} className={c.ok ? 'ok' : c.required ? 'bad' : 'opt'}><span aria-hidden>{c.ok ? '✓' : c.required ? '✕' : '○'}</span><span><b>{c.label}</b>{!c.ok && <small className="muted"> — {c.hint}</small>}</span></li>)}</ul>}
        <div style={{ marginTop: 16 }}><Btn onClick={() => setTab('env')}>Open Integrations</Btn></div></Card>
    </div>
  );
}

function BrandSettings() {
  const b = useBrand(); const brands = useStore((s) => s.brands); const setTab = useStore((s) => s.setTab); const cur = brands.find((x) => x.id === b); const st = useAsync(() => (b ? intel.status(b) : Promise.resolve(null)), [b]);
  if (!cur) return <Card><Empty compact title="No brand selected" action={<Btn kind="primary" onClick={() => setTab('brands')}>Open Brands</Btn>}>Choose or create a brand to manage its settings.</Empty></Card>;
  return (
    <div className="stack lg">
      <Card title={cur.name} right={<Btn small onClick={() => setTab('brands')}>All brands</Btn>}>
        <dl className="kv"><dt>Website</dt><dd>{(cur as { website?: string | null }).website ?? '—'}</dd>{st.data && <><dt>Research</dt><dd>{st.data.latestRun ? `${st.data.latestRun.status}${st.data.latestRun.endedAt ? `, ${fmtDate(st.data.latestRun.endedAt)}` : ''}` : 'No run yet'}</dd></>}</dl>
        <div className="hstack" style={{ marginTop: 16 }}><Btn onClick={() => setTab('intel')}>Brand profile</Btn><Btn onClick={() => setTab('research')}>Research Center</Btn><Btn onClick={() => setTab('social')}>Social accounts</Btn></div>
      </Card>
      <LimitsPanel />
    </div>
  );
}

type CKind = 'anthropic' | 'ollama' | 'firecrawl' | 'zernio';
const CONN: Record<CKind, { name: string; blurb: string; caps: string[]; env?: string[] }> = {
  anthropic: { name: 'Claude API', blurb: 'Anthropic models for planning, writing and reasoning. Billed by Anthropic to your own key; Foundry never activates paid services on its own.', caps: ['Agent reasoning and drafting', 'Brand research synthesis', 'Optional model judge for evaluations'], env: ['ANTHROPIC_API_KEY'] },
  ollama: { name: 'Ollama', blurb: 'Run models locally. No key and no data leaves your machine, so it is the right choice for private content.', caps: ['Local models', 'No per-token cost', 'Keeps private content on this machine'] },
  firecrawl: { name: 'Firecrawl', blurb: 'Reads JavaScript-rendered websites into clean text so research has real sources. Metered monthly against a hard limit.', caps: ['Scrape rendered pages', 'Map site structure', 'Credit balance check'], env: ['FIRECRAWL_API_KEY'] },
  zernio: { name: 'Zernio', blurb: 'Reads your authorised social accounts and publishes approved posts. Foundry never publishes without your approval and never scrapes behind a login.', caps: ['Connected account list', 'Collect your own posts and comments', 'Publish approved posts'], env: ['ZERNIO_API_KEY'] },
};
function Connector({ kind }: { kind: CKind }) {
  const c = CONN[kind]; const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const env = useAsync(() => api.env(), []); const prov = useAsync(() => api.providers(), []); const usage = useAsync(() => intel.usage(), []); const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const provider = (prov.data?.providers ?? []).find((p) => p.kind === kind); const entries = (env.data?.entries ?? []).filter((e) => c.env?.includes(e.name));
  const saved = kind === 'ollama' ? !!provider : entries.some((e) => e.source !== 'none') || (kind === 'anthropic' && !!provider?.hasCredential);
  const use = (kind === 'firecrawl' ? usage.data?.find((u) => u.resource === 'firecrawl_credits') : kind === 'zernio' ? usage.data?.find((u) => u.resource === 'zernio_requests') : null) ?? null;
  const test = async () => {
    setBusy(true); setRes(null);
    try {
      if (kind === 'firecrawl' || kind === 'zernio') { const r = await api.verifyEnv(kind); setRes({ ok: r.ok, text: r.ok ? `Connected${r.latencyMs ? ` in ${r.latencyMs}ms` : ''}${r.detail ? `. ${Object.entries(r.detail).map(([k, x]) => `${k}: ${x ?? 'n/a'}`).join(', ')}` : ''}` : r.error ?? 'Failed' }); }
      else if (provider) { const r = await api.testProvider(provider.id); setRes({ ok: r.ok, text: r.ok ? `Connected in ${r.latencyMs}ms${r.models ? `, ${r.models.length} models available` : ''}` : r.error ?? 'Failed' }); }
      else setRes({ ok: false, text: 'Not set up yet.' });
    } catch (e) { setRes({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const remove = async () => { const e = entries.find((x) => x.source === 'ui'); if (!e) return; try { await api.deleteEnv(e.name); await env.reload(); toast({ kind: 'info', title: `${c.name} key removed` }); } catch (er) { toast({ kind: 'error', title: 'Could not remove', body: (er as Error).message }); } };
  return (
    <div className="stack lg">
      <Card title={c.name} right={<Tag color={saved ? '#0f7a24' : '#6b7280'}>{saved ? 'configured' : 'not configured'}</Tag>}>
        <p style={{ marginTop: 0, color: 'var(--text-2)', lineHeight: 1.6 }}>{c.blurb}</p>
        <dl className="kv">
          <dt>Credential</dt><dd>{kind === 'ollama' ? 'None needed' : entries.map((e) => <div key={e.name}>{e.source === 'ui' ? `Saved encrypted${e.hint ? ` (${e.hint})` : ''}` : e.source === 'env' ? 'Read from .env' : 'Not set'}</div>)}</dd>
          {provider && <><dt>Endpoint</dt><dd className="mono">{provider.baseUrl ?? 'default'}</dd></>}
          {(prov.data?.models ?? []).filter((m) => m.providerId === provider?.id).length > 0 && <><dt>Models</dt><dd>{(prov.data?.models ?? []).filter((m) => m.providerId === provider?.id).map((m) => m.model).join(', ')}</dd></>}
          {use && <><dt>Usage</dt><dd>{use.used.toLocaleString()}{use.limit !== null ? ` of ${use.limit.toLocaleString()}` : ''} this month</dd></>}
          <dt>Capabilities</dt><dd><ul className="plain" style={{ margin: 0 }}>{c.caps.map((x) => <li key={x}>{x}</li>)}</ul></dd></dl>
        {res && <div style={{ marginTop: 16 }}><Banner kind={res.ok ? 'ok' : 'bad'}>{res.text}</Banner></div>}
        <div className="hstack" style={{ marginTop: 16 }}><Btn onClick={() => void test()} disabled={busy || !saved}>{busy ? 'Testing…' : 'Test connection'}</Btn><Btn kind="primary" onClick={() => setTab('env')}>{saved ? 'Manage in Integrations' : 'Set up in Integrations'}</Btn>{entries.some((e) => e.source === 'ui') && <Btn kind="danger" onClick={() => void remove()}>Remove key</Btn>}</div>
      </Card>
    </div>
  );
}

function Budgets() { return <div className="stack lg"><UsagePanel /><Execution /></div>; }

const LEVELS: PermissionLevel[] = ['autonomous', 'notify', 'approval', 'restricted'];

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
  if (!data) return <Loading />;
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
    <Card title={<span>{p.name} <Tag>{p.kind}</Tag></span>} right={<span className="hstack"><Btn small onClick={() => onTest(p.id)}>Test connection</Btn><Btn small onClick={() => setEdit(!edit)}>Edit</Btn><Btn small kind="danger" onClick={async () => await ask(`Remove ${p.name} and its models and key?`) && run(() => api.deleteProvider(p.id), 'Provider removed')}>Remove</Btn></span>}>
      <div className="hstack"><small className="mono">{p.baseUrl}</small>{p.hasCredential ? <Tag color="#0f7a24">key {p.keyHint} ({p.keySource})</Tag> : <Tag color="#a35a00">no key</Tag>}{testMsg[p.id] && <span style={{ fontSize: 12.5, color: testMsg[p.id].startsWith('✓') ? 'var(--good)' : 'var(--muted)' }}>{testMsg[p.id]}</span>}</div>
      {edit && <div className="stack" style={{ marginTop: 10 }}><div className="row2"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Endpoint"><input value={url} onChange={(e) => setUrl(e.target.value)} /></Field></div><Field label="Replace API key" hint="Write-only. The current key is never shown."><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="paste a new key" /></Field>
        <div className="hstack"><Btn kind="primary" onClick={() => { run(() => api.updateProvider(p.id, { name, baseUrl: url, apiKey: key || undefined }), 'Provider updated'); setKey(''); setEdit(false); }}>Save</Btn>{p.keySource === 'stored' && <Btn kind="danger" onClick={async () => await ask('Delete the stored API key?') && run(() => api.removeCredential(p.id), 'Key deleted')}>Delete stored key</Btn>}</div></div>}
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
    <tr><td><div className="mono">{m.model}</div>{msg && <small>{msg}</small>}</td><td>{isDefault ? <Tag color="#0a1623">default</Tag> : isFallback ? <Tag color="#0a1623">fallback</Tag> : <span className="muted">—</span>}</td>
      <td><input style={{ width: 70 }} type="number" step="0.01" value={v.i} onChange={(e) => setV({ ...v, i: e.target.value })} placeholder="—" /></td><td><input style={{ width: 70 }} type="number" step="0.01" value={v.o} onChange={(e) => setV({ ...v, o: e.target.value })} placeholder="—" /></td>
      <td><input style={{ width: 58 }} type="number" step="0.1" value={v.t} onChange={(e) => setV({ ...v, t: e.target.value })} placeholder="auto" /></td><td><input style={{ width: 76 }} type="number" value={v.k} onChange={(e) => setV({ ...v, k: e.target.value })} placeholder="auto" /></td>
      <td><div className="hstack" style={{ flexWrap: 'nowrap' }}>{dirty && <Btn small kind="primary" onClick={() => onSave({ inputPricePerM: n(v.i), outputPricePerM: n(v.o), temperature: n(v.t), maxTokens: n(v.k) })}>Save</Btn>}<Btn small onClick={onTest}>Test</Btn><Btn small disabled={isDefault} onClick={onDefault}>Default</Btn><Btn small disabled={isDefault} onClick={onFallback}>{isFallback ? 'Unfallback' : 'Fallback'}</Btn><Btn small kind="danger" onClick={onDelete}>✕</Btn></div></td></tr>
  );
}

function Agents() {
  const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const { data } = useAsync(() => api.providers(), []); const toast = useStore((s) => s.toast);
  const assign = async (id: string, modelConfigId: string) => { try { await api.updateAgent(id, { config: { modelConfigId: modelConfigId || null } }); await useStore.getState().refreshAgents(); toast({ kind: 'success', title: 'Model saved' }); } catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); } };
  return (
    <Card title="Models per teammate">
      <div className="muted" style={{ marginBottom: 10, fontSize: 12.5 }}>Pick the AI model each teammate uses. Their roles, instructions and permissions are set by Foundry so the team keeps working the way it should.</div>
      <table className="t"><thead><tr><th>Teammate</th><th>Role</th><th>Model</th></tr></thead><tbody>{order.map((id) => { const a = agents[id]; if (!a) return null; return (
        <tr key={id}><td><b>{a.name}</b></td><td>{a.role}</td>
          <td><select style={{ width: 230, maxWidth: '100%' }} value={a.config.modelConfigId ?? ''} onChange={(e) => assign(a.id, e.target.value)}><option value="">Workspace default</option>{data?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></td></tr>); })}</tbody></table>
    </Card>
  );
}

function Execution() {
  const { s, save } = useSettings(); const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => { if (s) setF({ workflowBudgetTokens: s.workflowBudgetTokens == null ? '' : String(s.workflowBudgetTokens), taskBudgetTokens: s.taskBudgetTokens == null ? '' : String(s.taskBudgetTokens) }); }, [s]);
  if (!s) return <Loading />;
  const n = (k: string) => (f[k] === '' || f[k] == null ? null : Number(f[k]));
  return (
    <Card title="Spend limits" right={<Btn kind="primary" small onClick={() => save({ workflowBudgetTokens: n('workflowBudgetTokens'), taskBudgetTokens: n('taskBudgetTokens') } as never)}>Save</Btn>}>
      <div className="grid3"><Field label="Token budget per project" hint="Empty = unlimited"><input type="number" value={f.workflowBudgetTokens ?? ''} onChange={(e) => setF({ ...f, workflowBudgetTokens: e.target.value })} /></Field>
        <Field label="Token budget per task" hint="Empty = unlimited"><input type="number" value={f.taskBudgetTokens ?? ''} onChange={(e) => setF({ ...f, taskBudgetTokens: e.target.value })} /></Field></div>
    </Card>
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

function Storage() {
  const toast = useStore((s) => s.toast); const [days, setDays] = useState('30');
  return (
    <div className="stack lg">
      <Card title="Housekeeping"><div className="hstack" style={{ alignItems: 'flex-end' }}><Field label="Delete event log entries older than (days)"><input style={{ width: 140 }} type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field><Btn onClick={async () => { const r = await api.pruneEvents(Number(days)); toast({ kind: 'info', title: `Removed ${r.removed} old events` }); }}>Prune</Btn></div></Card>
      <JobsPanel />
      <Card title="Credits: 3D assets">
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
          <li>Characters and animations: Microsoft Rocketbox Avatar Library, © 2020 Microsoft, MIT License.</li>
          <li>“Glam Velvet Sofa” and “Diffuse Transmission Plant”, Khronos glTF Sample Assets, CC BY 4.0.</li>
          <li>“Sheen Chair”, Khronos glTF Sample Assets, CC0. City buildings: Kenney City Kit, CC0.</li>
          <li>Full list with file hashes: <code>apps/web/public/assets/LICENSES.md</code>.</li>
        </ul>
      </Card>
    </div>
  );
}

function Backup() {
  const { data, reload } = useAsync(() => api.backups(), []); const toast = useStore((s) => s.toast); const [days, setDays] = useState('30');
  return (
    <div className="stack">
      <Card title="Backups" right={<Btn kind="primary" small onClick={async () => { const r = await api.backup(); toast({ kind: 'success', title: 'Backup created', body: r.file }); reload(); }}>Back up now</Btn>}>
        {!data?.length ? <Empty art="search" compact>No backups yet.</Empty> : <table className="t"><tbody>{data.map((b) => <tr key={b.name}><td className="mono">{b.name}</td><td>{(b.bytes / 1024).toFixed(0)} KB</td></tr>)}</tbody></table>}
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Backups are consistent SQLite snapshots in <span className="mono">data/backups/</span>. Restore with <span className="mono">npm run restore -- &lt;file&gt;</span> while Foundry is stopped (see README). API keys are encrypted with <span className="mono">data/master.key</span> — back that up too.</div>
      </Card>
    </div>
  );
}
export { ago };
