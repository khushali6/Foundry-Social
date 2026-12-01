import { useEffect, useMemo, useState } from 'react';
import type { ModelConfigDto, ProviderDto } from '@foundry/shared';
import { api, type EnvEntry, type EnvOverview } from '../api';
import { useStore } from '../store';
import { Btn, Card, Field, Tag } from '../ui';

const SRC: Record<EnvEntry['source'], { text: string; color: string }> = { ui: { text: 'Saved in Foundry', color: '#34d399' }, env: { text: 'From .env', color: '#60a5fa' }, none: { text: 'Not set', color: '#94a3b8' } };

/**
 * Env settings: every key the runtime can use, in one place. Values are sent once to the local backend, stored AES-256-GCM
 * encrypted and never returned — the UI only ever sees a masked hint and where the value comes from.
 */
export function EnvView() {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [ov, setOv] = useState<EnvOverview | null>(null); const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({}); const [busy, setBusy] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderDto[]>([]); const [models, setModels] = useState<ModelConfigDto[]>([]);
  const [pick, setPick] = useState<{ providerId: string; model: string; list: string[]; err: string | null; note: string | null }>({ providerId: '', model: '', list: [], err: null, note: null });
  const [searchProvider, setSearchProvider] = useState('duckduckgo'); const [searxUrl, setSearxUrl] = useState(''); const [emailFrom, setEmailFrom] = useState('');
  const [paste, setPaste] = useState(''); const [verify, setVerify] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState({ baseUrl: '', name: 'Custom endpoint' });

  const load = async () => {
    try {
      const [o, p, s] = await Promise.all([api.env(), api.providers(), api.settings()]);
      setOv(o); setProviders(p.providers); setModels(p.models); setSearchProvider(s.searchProvider); setSearxUrl(s.searchBaseUrl ?? ''); setEmailFrom(s.emailFrom ?? ''); setErr(null);
      setPick((x) => ({ ...x, providerId: x.providerId || p.providers[0]?.id || '' }));
    } catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { void load(); }, []);
  const entries = useMemo(() => ov?.entries ?? [], [ov]);
  const dirty = Object.entries(draft).filter(([, v]) => v.trim() !== '');
  const refreshApp = async () => { await useStore.getState().refreshSnapshot(); await useStore.getState().refreshAgents(); };

  const save = async (quiet = false): Promise<boolean> => {
    if (!dirty.length) return true;
    setBusy('save');
    try { const r = await api.setEnv(Object.fromEntries(dirty)); setOv(r); setDraft({}); await refreshApp(); const p = await api.providers(); setProviders(p.providers); setModels(p.models); setPick((x) => ({ ...x, providerId: x.providerId || p.providers[0]?.id || '' })); if (!quiet) toast({ kind: 'success', title: `Saved ${r.changed.length} value${r.changed.length === 1 ? '' : 's'}`, body: 'Stored encrypted on this machine. Values are never shown again.' }); return true; }
    catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); return false; } finally { setBusy(null); }
  };
  const remove = async (e: EnvEntry) => {
    if (!confirm(`Remove the saved ${e.label} ${e.secret ? 'key' : 'value'} from Foundry?${e.source === 'env' ? '\n(A value in your .env file is not affected.)' : ''}`)) return;
    try { setOv(await api.deleteEnv(e.name)); await refreshApp(); toast({ kind: 'info', title: `${e.label} removed` }); } catch (er) { toast({ kind: 'error', title: 'Could not remove', body: (er as Error).message }); }
  };
  const saveSettings = async () => {
    try { await api.patchSettings({ searchProvider, searchBaseUrl: searchProvider === 'searxng' ? searxUrl.trim() || null : null, emailFrom: emailFrom.trim() || null }); toast({ kind: 'success', title: 'Search & email settings saved' }); await load(); await refreshApp(); }
    catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); }
  };
  const doImport = async () => {
    try { const r = await api.importEnv(paste); setOv(r); setPaste(''); await refreshApp(); await load(); toast({ kind: 'success', title: `Imported ${r.imported.length} value${r.imported.length === 1 ? '' : 's'}`, body: r.ignored.length ? `Ignored (not a Foundry setting): ${r.ignored.join(', ')}` : undefined }); }
    catch (e) { toast({ kind: 'error', title: 'Import failed', body: (e as Error).message }); }
  };
  const addEndpoint = async (kind: 'ollama' | 'openai_compatible') => {
    try {
      const presets = await api.presets(); const pr = presets.find((p) => p.kind === kind)!;
      const key = kind === 'openai_compatible' ? draft.OPENAI_COMPATIBLE_API_KEY?.trim() : undefined;
      const p = await api.createProvider({ kind, name: kind === 'ollama' ? 'Ollama (local)' : custom.name || 'Custom endpoint', baseUrl: kind === 'ollama' ? pr.baseUrl : custom.baseUrl.trim() || pr.baseUrl, apiKey: key || undefined });
      if (key) setDraft((d) => { const n = { ...d }; delete n.OPENAI_COMPATIBLE_API_KEY; return n; });
      toast({ kind: 'success', title: `${p.name} added` }); await load(); setPick((x) => ({ ...x, providerId: p.id, list: [], model: '' }));
    } catch (e) { toast({ kind: 'error', title: 'Could not add endpoint', body: (e as Error).message }); }
  };
  const fetchModels = async () => {
    if (!pick.providerId) return; setBusy('models'); setPick((x) => ({ ...x, err: null, note: null }));
    try { const t = await api.testProvider(pick.providerId); if (!t.ok) setPick((x) => ({ ...x, err: `${t.error ?? 'Connection failed'}${t.kind ? ` (${t.kind})` : ''}`, list: [] })); else setPick((x) => ({ ...x, list: t.models ?? [], model: x.model || t.models?.[0] || '', note: `Connected in ${t.latencyMs}ms · ${t.models?.length ?? 0} models listed` })); }
    catch (e) { setPick((x) => ({ ...x, err: (e as Error).message })); } finally { setBusy(null); }
  };
  const useModel = async (): Promise<boolean> => {
    if (!pick.providerId || !pick.model.trim()) return false; setBusy('model'); setPick((x) => ({ ...x, err: null }));
    try {
      const t = await api.testProvider(pick.providerId, pick.model.trim());
      if (!t.ok) { setPick((x) => ({ ...x, err: `Model test failed: ${t.error}` })); return false; }
      const existing = models.find((m) => m.providerId === pick.providerId && m.model === pick.model.trim());
      const m = existing ?? await api.createModel({ providerId: pick.providerId, model: pick.model.trim() });
      await api.patchSettings({ defaultModelConfigId: m.id }); await refreshApp(); await load();
      setPick((x) => ({ ...x, note: `${pick.model} replied “${t.sample ?? 'OK'}” in ${t.latencyMs}ms — now the default model for all agents.` })); return true;
    } catch (e) { setPick((x) => ({ ...x, err: (e as Error).message })); return false; } finally { setBusy(null); }
  };
  const runVerify = async (t: 'smtp' | 'search' | 'firecrawl' | 'zernio') => {
    setBusy(`v-${t}`); setVerify((v) => ({ ...v, [t]: 'Checking…' }));
    try { const r = await api.verifyEnv(t); setVerify((v) => ({ ...v, [t]: r.ok ? `✓ OK${r.results !== undefined ? ` · ${r.results} results` : ''}${r.detail ? ` · ${Object.entries(r.detail).map(([k, x]) => `${k}: ${x ?? 'n/a'}`).join(', ')}` : ''}${r.latencyMs ? ` · ${r.latencyMs}ms` : ''}` : `✕ ${r.error}` })); }
    catch (e) { setVerify((v) => ({ ...v, [t]: `✕ ${(e as Error).message}` })); } finally { setBusy(null); }
  };
  const saveAndRun = async () => {
    if (!(await save(true))) return;
    if (pick.model.trim() && pick.providerId && (pick.model.trim() !== ov?.defaultModel?.model || !ov?.defaultModel)) { if (!(await useModel())) return; }
    await saveSettings();
    const o = await api.env(); setOv(o);
    if (!o.ready) { toast({ kind: 'warn', title: 'Not ready yet', body: o.checks.filter((c) => c.required && !c.ok).map((c) => c.label).join(' · ') }); return; }
    toast({ kind: 'success', title: 'Foundry is ready', body: 'Opening the office — give the team their first mission.' });
    setTab('office'); setTimeout(() => useStore.getState().requestCompose(), 150);
  };

  const field = (e: EnvEntry) => (
    <div key={e.name} className="envrow">
      <div className="envhead"><b>{e.label}</b><Tag color={SRC[e.source].color}>{SRC[e.source].text}{e.hint ? ` · ${e.hint}` : ''}{!e.secret && e.value ? ` · ${e.value}` : ''}</Tag></div>
      <div className="envinput">
        <input type={e.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} name={e.name} aria-label={`${e.label} ${e.secret ? 'key' : 'value'}`} placeholder={e.source === 'ui' && e.secret ? 'Saved — type to replace' : e.placeholder ?? (e.secret ? 'Paste key…' : '')} value={draft[e.name] ?? ''} onChange={(ev) => setDraft((d) => ({ ...d, [e.name]: ev.target.value }))} />
        {e.source === 'ui' && <Btn small kind="ghost" onClick={() => remove(e)} title="Delete the saved value">Remove</Btn>}
      </div>
      <small className="muted">{e.help}</small>
    </div>
  );
  const group = (id: string) => entries.filter((e) => e.group === id).map(field);

  if (!ov) return <div className="view"><div className="view-inner">{err ? <div className="banner bad">{err}</div> : <div className="muted">Loading…</div>}</div></div>;
  return (
    <div className="view"><div className="view-inner">
      <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div><h2>Env settings</h2><div className="sub">Put every key here and run. Values go to the local backend once, are stored AES-256-GCM encrypted, and are never sent back to the browser. A value saved here overrides your <code>.env</code> file.</div></div>
        <div className="hstack"><Btn onClick={() => save()} disabled={!dirty.length || busy === 'save'}>{busy === 'save' ? 'Saving…' : `Save${dirty.length ? ` (${dirty.length})` : ''}`}</Btn><Btn kind="primary" onClick={saveAndRun} disabled={!!busy} title="Save everything, verify the model, then open the office">▶ Save &amp; run</Btn></div>
      </div>
      {ov.mode === 'test' && <div className="banner warn">Test mode: a scripted mock model is active; real keys are not used.</div>}

      <Card title="Readiness" right={<Tag color={ov.ready ? '#34d399' : '#fbbf24'}>{ov.ready ? 'Ready to run' : 'Not ready'}</Tag>}>
        <ul className="checks">{ov.checks.map((c) => <li key={c.id} className={c.ok ? 'ok' : c.required ? 'bad' : 'opt'}><span aria-hidden>{c.ok ? '✓' : c.required ? '✕' : '○'}</span><span><b>{c.label}</b>{!c.ok && <small className="muted"> — {c.hint}</small>}{c.required ? '' : <small className="muted"> (optional)</small>}</span></li>)}</ul>
        {ov.defaultModel && <div className="muted" style={{ marginTop: 6 }}>Default model: <b>{ov.defaultModel.model}</b>{ov.defaultModel.provider ? ` via ${ov.defaultModel.provider}` : ''}</div>}
      </Card>

      <Card title="AI providers (bring your own key)">
        <div className="envgrid">{group('ai')}</div>
        <div className="hstack" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <Btn small onClick={() => addEndpoint('ollama')} title="Runs models locally, no key needed">+ Ollama (local)</Btn>
          <input style={{ flex: '1 1 260px' }} placeholder="Custom endpoint base URL, e.g. http://127.0.0.1:1234/v1" value={custom.baseUrl} onChange={(e) => setCustom((c) => ({ ...c, baseUrl: e.target.value }))} aria-label="Custom endpoint base URL" />
          <Btn small onClick={() => addEndpoint('openai_compatible')} disabled={!custom.baseUrl.trim()}>+ Add custom endpoint</Btn>
        </div>
        <div className="envmodel">
          <h4>Default model</h4>
          <div className="row2">
            <Field label="Provider"><select value={pick.providerId} onChange={(e) => setPick({ providerId: e.target.value, model: '', list: [], err: null, note: null })}>{providers.length === 0 && <option value="">Save a key first</option>}{providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.hasCredential ? '' : ' (no key)'}</option>)}</select></Field>
            <Field label="Model">{pick.list.length ? <select value={pick.model} onChange={(e) => setPick((x) => ({ ...x, model: e.target.value }))}>{pick.list.map((m) => <option key={m}>{m}</option>)}</select> : <input value={pick.model} onChange={(e) => setPick((x) => ({ ...x, model: e.target.value }))} placeholder="model id — or press Fetch models" />}</Field>
          </div>
          {pick.err && <div className="banner bad">{pick.err}</div>}{pick.note && <div className="banner" style={{ background: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.5)', color: '#a7f3d0' }}>✓ {pick.note}</div>}
          <div className="hstack"><Btn small onClick={fetchModels} disabled={!pick.providerId || busy === 'models'}>{busy === 'models' ? 'Connecting…' : 'Fetch models'}</Btn><Btn small kind="primary" onClick={useModel} disabled={!pick.providerId || !pick.model.trim() || busy === 'model'}>{busy === 'model' ? 'Verifying…' : 'Verify & use this model'}</Btn></div>
          <small className="muted">Unsaved keys above are saved first when you press Save (or Save &amp; run). Per-agent models are set in Settings → Agents.</small>
        </div>
      </Card>

      <Card title="Web search" right={<small className="muted">optional · keyless DuckDuckGo is the default</small>}>
        <div className="row2">
          <Field label="Search backend"><select value={searchProvider} onChange={(e) => setSearchProvider(e.target.value)}><option value="duckduckgo">DuckDuckGo (no key, may rate-limit)</option><option value="brave">Brave Search</option><option value="tavily">Tavily</option><option value="searxng">SearXNG (self-hosted)</option></select></Field>
          {searchProvider === 'searxng' && <Field label="SearXNG base URL"><input value={searxUrl} onChange={(e) => setSearxUrl(e.target.value)} placeholder="http://127.0.0.1:8080" /></Field>}
        </div>
        <div className="envgrid">{group('search')}</div>
        <div className="hstack" style={{ marginTop: 8 }}><Btn small onClick={async () => { await saveSettings(); await save(true); await runVerify('search'); }} disabled={busy === 'v-search'}>Save &amp; test search</Btn><small className="muted">{verify.search}</small></div>
      </Card>

      <Card title="Email (SMTP)" right={<small className="muted">optional · sending always needs your approval</small>}>
        <div className="envgrid">{group('email')}</div>
        <div className="row2" style={{ marginTop: 8 }}><Field label="From address" hint="Defaults to the SMTP user."><input value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} placeholder="you@example.com" /></Field></div>
        <div className="hstack"><Btn small onClick={async () => { await saveSettings(); await save(true); await runVerify('smtp'); }} disabled={busy === 'v-smtp'}>Save &amp; verify SMTP</Btn><small className="muted">{verify.smtp}</small></div>
      </Card>

      <Card title="Research & social integrations" right={<small className="muted">optional · free tiers first, never auto-billed</small>}>
        <div className="envgrid">{group('integrations')}</div>
        <div className="hstack" style={{ marginTop: 8 }}>
          <Btn small onClick={async () => { await save(true); await runVerify('firecrawl'); }} disabled={busy === 'v-firecrawl'}>Save &amp; test Firecrawl</Btn><small className="muted">{verify.firecrawl}</small>
          <Btn small onClick={async () => { await save(true); await runVerify('zernio'); }} disabled={busy === 'v-zernio'}>Save &amp; test Zernio</Btn><small className="muted">{verify.zernio}</small>
        </div>
        <small className="muted">Tests are read-only (Firecrawl credit balance, Zernio connected-account list) and use no credits. Foundry never connects social accounts or publishes without your approval.</small>
      </Card>

      <Card title="Import a .env file">
        <Field label="Paste .env contents" hint="Only Foundry's own settings are imported (API keys, SMTP). Everything else is ignored. The pasted text is not stored."><textarea rows={5} spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'OPENAI_API_KEY=…\nBRAVE_API_KEY=…'} /></Field>
        <div className="hstack"><Btn small onClick={doImport} disabled={!paste.trim()}>Import</Btn></div>
      </Card>
      <small className="muted">Runtime variables like <code>FOUNDRY_HOST</code>, <code>FOUNDRY_PORT</code> and <code>FOUNDRY_MASTER_KEY</code> are read at startup from <code>.env</code> only — they cannot be changed from the browser.</small>
    </div></div>
  );
}
