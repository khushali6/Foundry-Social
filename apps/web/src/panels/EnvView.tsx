import { useEffect, useMemo, useState } from 'react';
import type { ModelConfigDto, ProviderDto } from '@ovelle/shared';
import type { HiggsfieldStatusDto } from '@ovelle/shared';
import { api, type EnvEntry, type EnvOverview } from '../api';
import { studio } from '../studio/api';
import { useStore } from '../store';
import { ask, Banner, Btn, Card, Field, Loading, Modal, Tabs, Tag } from '../ui';
import { Page } from '../intel/common';

const SRC: Record<EnvEntry['source'], { text: string; color: string }> = { ui: { text: 'Saved in Ovelle', color: '#0f7a24' }, env: { text: 'From .env', color: '#0a1623' }, none: { text: 'Not set', color: '#6b7280' } };

/**
 * Env settings: every key the runtime can use, in one place. Values are sent once to the local backend, stored AES-256-GCM
 * encrypted and never returned — the UI only ever sees a masked hint and where the value comes from.
 */
/** Documented key formats, used only to recognise a freshly copied key. Providers without a known format are not auto-detected. */
const KEY_FORMAT: Record<string, RegExp> = {
  OPENAI_API_KEY: /^sk-(?!ant-|or-)[A-Za-z0-9_-]{20,}$/, ANTHROPIC_API_KEY: /^sk-ant-[A-Za-z0-9_-]{20,}$/, OPENROUTER_API_KEY: /^sk-or-[A-Za-z0-9_-]{20,}$/,
  GROQ_API_KEY: /^gsk_[A-Za-z0-9]{20,}$/, ZERNIO_API_KEY: /^sk_[0-9a-f]{64}$/, FIRECRAWL_API_KEY: /^fc-[A-Za-z0-9]{16,}$/, TAVILY_API_KEY: /^tvly-[A-Za-z0-9_-]{16,}$/, GEMINI_API_KEY: /^AIza[A-Za-z0-9_-]{30,}$/,
};
export function EnvView() {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [ov, setOv] = useState<EnvOverview | null>(null); const [err, setErr] = useState<string | null>(null);
  const [hf, setHf] = useState<HiggsfieldStatusDto | null>(null);
  useEffect(() => { studio.higgsfield().then(setHf).catch(() => setHf(null)); }, []);
  const [draft, setDraft] = useState<Record<string, string>>({}); const [busy, setBusy] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderDto[]>([]); const [models, setModels] = useState<ModelConfigDto[]>([]);
  const [pick, setPick] = useState<{ providerId: string; model: string; list: string[]; err: string | null; note: string | null }>({ providerId: '', model: '', list: [], err: null, note: null });
  const [searchProvider, setSearchProvider] = useState('duckduckgo'); const [searxUrl, setSearxUrl] = useState(''); const [emailFrom, setEmailFrom] = useState('');
  const [paste, setPaste] = useState(''); const [verify, setVerify] = useState<Record<string, string>>({}); const [zacc, setZacc] = useState<NonNullable<Awaited<ReturnType<typeof api.verifyEnv>>['accounts']> | null>(null);
  const [custom, setCustom] = useState({ baseUrl: '', name: 'Custom endpoint' }); const [tab, setTab2] = useState<'overview' | 'ai' | 'search' | 'email' | 'social' | 'media' | 'import'>('overview'); const [rm, setRm] = useState<EnvEntry | null>(null);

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
    try { setOv(await api.deleteEnv(e.name)); await refreshApp(); toast({ kind: 'info', title: `${e.label} removed` }); } catch (er) { toast({ kind: 'error', title: 'Could not remove', body: (er as Error).message }); } finally { setRm(null); }
  };
  const saveSettings = async () => {
    try { await api.patchSettings({ searchProvider, searchBaseUrl: searchProvider === 'searxng' ? searxUrl.trim() || null : null, emailFrom: emailFrom.trim() || null }); toast({ kind: 'success', title: 'Search & email settings saved' }); await load(); await refreshApp(); }
    catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); }
  };
  const doImport = async () => {
    try { const r = await api.importEnv(paste); setOv(r); setPaste(''); await refreshApp(); await load(); toast({ kind: 'success', title: `Imported ${r.imported.length} value${r.imported.length === 1 ? '' : 's'}`, body: r.ignored.length ? `Ignored (not a Ovelle setting): ${r.ignored.join(', ')}` : undefined }); }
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
    try { const r = await api.verifyEnv(t); if (t === 'zernio') setZacc(r.ok ? r.accounts ?? [] : null); setVerify((v) => ({ ...v, [t]: r.ok ? `✓ OK${r.results !== undefined ? ` · ${r.results} results` : ''}${r.detail ? ` · ${Object.entries(r.detail).map(([k, x]) => `${k}: ${x ?? 'n/a'}`).join(', ')}` : ''}${r.latencyMs ? ` · ${r.latencyMs}ms` : ''}` : `✕ ${r.error}` })); }
    catch (e) { setVerify((v) => ({ ...v, [t]: `✕ ${(e as Error).message}` })); } finally { setBusy(null); }
  };
  const saveAndRun = async () => {
    if (!(await save(true))) return;
    if (pick.model.trim() && pick.providerId && (pick.model.trim() !== ov?.defaultModel?.model || !ov?.defaultModel)) { if (!(await useModel())) return; }
    await saveSettings();
    const o = await api.env(); setOv(o);
    if (!o.ready) { toast({ kind: 'warn', title: 'Not ready yet', body: o.checks.filter((c) => c.required && !c.ok).map((c) => c.label).join(' · ') }); return; }
    toast({ kind: 'success', title: 'Ovelle is ready', body: 'Opening the office — give the team their first mission.' });
    setTab('office'); setTimeout(() => useStore.getState().requestCompose(), 150);
  };

  useEffect(() => { if (tab === 'social' && zacc === null && ov?.entries.some((x) => x.name === 'ZERNIO_API_KEY' && x.source !== 'none')) void runVerify('zernio'); }, [tab, ov]); // eslint-disable-line react-hooks/exhaustive-deps
  // After "Get key ↗", watch for the user returning to this tab and offer to save a copied key that matches the provider's known format.
  const [watching, setWatching] = useState<string | null>(null);
  useEffect(() => {
    if (!watching) return;
    const stop = setTimeout(() => setWatching(null), 10 * 60_000);
    const onFocus = async () => {
      const spec = ov?.entries.find((x) => x.name === watching); const re = KEY_FORMAT[watching];
      try { const v = (await navigator.clipboard.readText()).trim(); if (!spec || !re || !re.test(v)) return;
        setWatching(null);
        if (await ask(`Save the ${spec.label} key you just copied?`)) { const r = await api.setEnv({ [watching]: v }); setOv(r); await refreshApp(); await load(); toast({ kind: 'success', title: `${spec.label} key saved` }); } }
      catch { /* clipboard blocked: the Paste from clipboard button still works */ }
    };
    window.addEventListener('focus', onFocus); return () => { window.removeEventListener('focus', onFocus); clearTimeout(stop); };
  }, [watching, ov]); // eslint-disable-line react-hooks/exhaustive-deps
  const connectSignIn = async (e: EnvEntry) => {
    try { const r = await api.connectStart(e.name); window.open(r.url, '_blank', 'noopener'); toast({ kind: 'info', title: `Sign in to ${r.provider}`, body: 'Approve access in the new tab. Ovelle receives the key itself — this page updates when you return.' });
      const t = setInterval(() => void load(), 3000); setTimeout(() => clearInterval(t), 120_000); } catch (er) { toast({ kind: 'error', title: 'Could not start sign-in', body: (er as Error).message }); }
  };
  const pasteClip = async (e: EnvEntry) => {
    try { const v = (await navigator.clipboard.readText()).trim(); if (!v || /\s/.test(v)) { toast({ kind: 'warn', title: 'Clipboard has no key', body: 'Copy the key from the provider page first.' }); return; }
      const r = await api.setEnv({ [e.name]: v }); setOv(r); await refreshApp(); await load(); toast({ kind: 'success', title: `${e.label} key saved` }); }
    catch { toast({ kind: 'warn', title: 'Clipboard not available', body: 'Paste the key into the field instead.' }); }
  };
  const field = (e: EnvEntry) => (
    <div key={e.name} className="envrow">
      <div className="envhead"><b>{e.label}</b><Tag color={SRC[e.source].color}>{SRC[e.source].text}{e.hint ? ` · ${e.hint}` : ''}{!e.secret && e.value ? ` · ${e.value}` : ''}</Tag></div>
      <div className="envinput">
        <input type={e.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} name={e.name} aria-label={`${e.label} ${e.secret ? 'key' : 'value'}`} placeholder={e.source === 'ui' && e.secret ? 'Saved — type to replace' : e.placeholder ?? (e.secret ? 'Paste key…' : '')} value={draft[e.name] ?? ''} onChange={(ev) => setDraft((d) => ({ ...d, [e.name]: ev.target.value }))} />
        {e.source === 'ui' && <Btn small kind="ghost" onClick={() => setRm(e)} title="Delete the saved value">Remove</Btn>}
      </div>
      {e.secret && e.keyUrl && <div className="hstack" style={{ marginTop: 6 }}>
        {e.connect && <Btn small kind="primary" onClick={() => void connectSignIn(e)}>Connect with {e.label}</Btn>}
        <a className="btn small" href={e.keyUrl} target="_blank" rel="noopener noreferrer" onClick={() => { if (KEY_FORMAT[e.name]) setWatching(e.name); }}>Get key ↗</a>
        <Btn small kind="ghost" title="Copy the name to give the key, so you can recognise it later" onClick={() => { void navigator.clipboard?.writeText(ov?.keyName ?? 'Ovelle').then(() => toast({ kind: 'info', title: 'Key name copied', body: `Name the new key “${ov?.keyName ?? 'Ovelle'}”.` })).catch(() => undefined); }}>Copy key name</Btn>
        <Btn small onClick={() => void pasteClip(e)}>Paste from clipboard</Btn>
      </div>}
      <small className="muted">{e.help}</small>
    </div>
  );
  const group = (id: string) => entries.filter((e) => e.group === id).map(field);

  if (!ov) return <Page title="Providers" sub="Connect the services Ovelle uses."><>{err ? <Banner kind="bad">{err}</Banner> : <Loading />}</></Page>;
  const status = (ids: string[]) => { const es = entries.filter((e) => ids.includes(e.group)); const set = es.filter((e) => e.source !== 'none').length; return { set, total: es.length }; };
  const rows: { id: typeof tab; name: string; what: string; ok: boolean; note: string }[] = [
    { id: 'ai', name: 'AI models', what: 'Claude, OpenAI, Gemini, Groq, Ollama or any compatible endpoint', ok: !!ov.defaultModel, note: ov.defaultModel ? `${ov.defaultModel.model}${ov.defaultModel.provider ? ` via ${ov.defaultModel.provider}` : ''}` : 'No default model' },
    { id: 'search', name: 'Web search', what: 'Used by research when it looks beyond your own website', ok: true, note: `${searchProvider}${status(['search']).set ? ' · key saved' : ''}` },
    { id: 'email', name: 'Email (SMTP)', what: 'Sending always needs your approval', ok: status(['email']).set > 0, note: status(['email']).set ? 'Configured' : 'Not configured' },
    { id: 'social', name: 'Research & social', what: 'Firecrawl for web extraction, Zernio for your authorised social accounts', ok: status(['integrations']).set > 0, note: status(['integrations']).set ? `${status(['integrations']).set} of ${status(['integrations']).total} set` : 'Not configured' },
    { id: 'media', name: 'Media generation', what: 'Video uses your Higgsfield subscription (through its CLI on this computer) or Gemini Veo; images use OpenAI or Gemini; voice-over uses ElevenLabs or OpenAI. Only runs after you approve a project.', ok: entries.some((e) => ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ELEVENLABS_API_KEY'].includes(e.name) && e.source !== 'none') || hf?.state === 'ready', note: [...(hf?.state === 'ready' ? ['Higgsfield (subscription)'] : []), ...entries.filter((e) => ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ELEVENLABS_API_KEY'].includes(e.name) && e.source !== 'none').map((e) => e.label)].join(', ') || 'No media key' }];
  return (
    <Page title="Providers" sub="API keys and service settings. Keys are encrypted on the server and never shown again; a value here overrides the .env file."
      right={<><Btn onClick={() => save()} disabled={!dirty.length || busy === 'save'}>{busy === 'save' ? 'Saving…' : `Save${dirty.length ? ` (${dirty.length})` : ''}`}</Btn><Btn kind="primary" onClick={saveAndRun} disabled={!!busy} title="Save everything, verify the model, then open the office">Save and run</Btn></>}>
      {ov.mode === 'test' && <Banner kind="warn">Test mode: a scripted mock model is active, so real keys are not used.</Banner>}
      <div style={{ height: 'var(--s4)' }} />
      <Tabs label="Integration sections" value={tab} onChange={setTab2} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'ai', label: 'AI models' }, { id: 'search', label: 'Web search' }, { id: 'email', label: 'Email' }, { id: 'social', label: 'Research and social' }, { id: 'media', label: 'Media' }, { id: 'import', label: 'Import .env' }]} />
      {tab === 'overview' && <div className="stack lg">
        <Card title="Readiness" right={<Tag color={ov.ready ? '#0f7a24' : '#a35a00'}>{ov.ready ? 'Ready to run' : 'Not ready'}</Tag>}>
          <ul className="checks">{ov.checks.map((c) => <li key={c.id} className={c.ok ? 'ok' : c.required ? 'bad' : 'opt'}><span aria-hidden>{c.ok ? '✓' : c.required ? '✕' : '○'}</span><span><b>{c.label}</b>{!c.ok && <small className="muted"> — {c.hint}</small>}{c.required ? '' : <small className="muted"> (optional)</small>}</span></li>)}</ul></Card>
        <div className="intgrid">{rows.map((r) => <button key={r.id} className="intcard" onClick={() => setTab2(r.id)}><div className="hstack" style={{ justifyContent: 'space-between' }}><b>{r.name}</b><Tag color={r.ok ? '#0f7a24' : '#6b7280'}>{r.ok ? 'connected' : 'not connected'}</Tag></div><p>{r.what}</p><small>{r.note}</small></button>)}</div>
        <small className="muted">Runtime variables like <code>OVELLE_HOST</code>, <code>OVELLE_PORT</code> and <code>OVELLE_MASTER_KEY</code> are read at startup from <code>.env</code> only; they cannot be changed from the browser.</small></div>}
      {tab === 'ai' && <div className="stack lg">
        <Card title="Provider keys" right={<span className="dim" style={{ fontSize: 13 }}>Bring your own key</span>}><div className="envgrid">{group('ai')}</div>
          <div className="hstack" style={{ marginTop: 16, flexWrap: 'wrap' }}>
            <Btn small onClick={() => addEndpoint('ollama')} title="Runs models locally, no key needed">Add Ollama (local)</Btn>
            <input style={{ flex: '1 1 260px' }} placeholder="Custom endpoint base URL, e.g. http://127.0.0.1:1234/v1" value={custom.baseUrl} onChange={(e) => setCustom((c) => ({ ...c, baseUrl: e.target.value }))} aria-label="Custom endpoint base URL" />
            <Btn small onClick={() => addEndpoint('openai_compatible')} disabled={!custom.baseUrl.trim()}>Add custom endpoint</Btn></div></Card>
        <Card title="Default model">
          <div className="row2">
            <Field label="Provider"><select value={pick.providerId} onChange={(e) => setPick({ providerId: e.target.value, model: '', list: [], err: null, note: null })}>{providers.length === 0 && <option value="">Save a key first</option>}{providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.hasCredential ? '' : ' (no key)'}</option>)}</select></Field>
            <Field label="Model">{pick.list.length ? <select value={pick.model} onChange={(e) => setPick((x) => ({ ...x, model: e.target.value }))}>{pick.list.map((m) => <option key={m}>{m}</option>)}</select> : <input value={pick.model} onChange={(e) => setPick((x) => ({ ...x, model: e.target.value }))} placeholder="Model id, or press Fetch models" />}</Field></div>
          {pick.err && <div style={{ marginTop: 12 }}><Banner kind="bad">{pick.err}</Banner></div>}{pick.note && <div style={{ marginTop: 12 }}><Banner kind="ok">{pick.note}</Banner></div>}
          <div className="hstack" style={{ marginTop: 16 }}><Btn small onClick={fetchModels} disabled={!pick.providerId || busy === 'models'}>{busy === 'models' ? 'Connecting…' : 'Fetch models'}</Btn><Btn small kind="primary" onClick={useModel} disabled={!pick.providerId || !pick.model.trim() || busy === 'model'}>{busy === 'model' ? 'Verifying…' : 'Verify and use this model'}</Btn></div>
          <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Unsaved keys are saved first. Per-agent models are set from each agent's Config tab, and prices and budgets under Settings.</p></Card></div>}
      {tab === 'search' && <Card title="Web search" right={<span className="dim" style={{ fontSize: 13 }}>Optional. Keyless DuckDuckGo is the default.</span>}>
        <div className="row2"><Field label="Search backend"><select value={searchProvider} onChange={(e) => setSearchProvider(e.target.value)}><option value="duckduckgo">DuckDuckGo (no key, may rate-limit)</option><option value="brave">Brave Search</option><option value="tavily">Tavily</option><option value="searxng">SearXNG (self-hosted)</option></select></Field>
          {searchProvider === 'searxng' && <Field label="SearXNG base URL"><input value={searxUrl} onChange={(e) => setSearxUrl(e.target.value)} placeholder="http://127.0.0.1:8080" /></Field>}</div>
        <div className="envgrid" style={{ marginTop: 16 }}>{group('search')}</div>
        <div className="hstack" style={{ marginTop: 16 }}><Btn small onClick={async () => { await saveSettings(); await save(true); await runVerify('search'); }} disabled={busy === 'v-search'}>Save and test search</Btn><span className="dim" style={{ fontSize: 13 }}>{verify.search}</span></div></Card>}
      {tab === 'email' && <Card title="Email (SMTP)" right={<span className="dim" style={{ fontSize: 13 }}>Optional. Sending always needs your approval.</span>}>
        <div className="envgrid">{group('email')}</div>
        <div className="row2" style={{ marginTop: 16 }}><Field label="From address" hint="Defaults to the SMTP user."><input value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} placeholder="you@example.com" /></Field></div>
        <div className="hstack" style={{ marginTop: 16 }}><Btn small onClick={async () => { await saveSettings(); await save(true); await runVerify('smtp'); }} disabled={busy === 'v-smtp'}>Save and verify SMTP</Btn><span className="dim" style={{ fontSize: 13 }}>{verify.smtp}</span></div></Card>}
      {tab === 'media' && <Card title="Media generation" right={<span className="dim" style={{ fontSize: 13 }}>Paid per asset · only after your approval</span>}>
        <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>Video uses your Higgsfield subscription (below) when it is signed in, otherwise Google Veo. Images (OpenAI gpt-image-1, Google Imagen), Veo and voice-over (OpenAI TTS) reuse the keys on the AI models tab. ElevenLabs is an optional voice provider. Choose which provider each job prefers on <a href="#" onClick={(e) => { e.preventDefault(); useStore.getState().setTab('providers'); }}>Providers</a>.</p>
        <div className="envgrid">{group('media')}</div></Card>}
      {tab === 'media' && <div style={{ marginTop: 'var(--s4)' }}><HiggsfieldCard st={hf} onChange={setHf} /></div>}
      {tab === 'social' && <Card title="Research and social" right={<span className="dim" style={{ fontSize: 13 }}>Optional. Free tiers first, never auto-billed.</span>}>
        <div className="envgrid">{group('integrations')}</div>
        <div className="hstack" style={{ marginTop: 16, flexWrap: 'wrap' }}>
          <Btn small onClick={async () => { await save(true); await runVerify('firecrawl'); }} disabled={busy === 'v-firecrawl'}>Save and test Firecrawl</Btn><span className="dim" style={{ fontSize: 13 }}>{verify.firecrawl}</span>
          <Btn small onClick={async () => { await save(true); await runVerify('zernio'); }} disabled={busy === 'v-zernio'}>Save, test and list accounts</Btn><span className="dim" style={{ fontSize: 13 }}>{verify.zernio}</span></div>
        {zacc && <div style={{ marginTop: 16 }}><b>Social accounts connected to Zernio</b>
          {zacc.length === 0 ? <p className="muted" style={{ margin: '6px 0 0' }}>The key works, but no social accounts are connected yet. Connect them in your Zernio dashboard (Connections), then test again.</p>
            : <table className="t" style={{ marginTop: 8 }}><thead><tr><th>Platform</th><th>Account</th><th>Profile</th><th>Status</th></tr></thead><tbody>{zacc.map((a) => <tr key={a.id}><td style={{ textTransform: 'capitalize' }}>{a.platform}</td><td>{a.username ?? a.displayName ?? a.id}{a.username && a.displayName ? <small className="muted"> · {a.displayName}</small> : null}</td><td className="muted">{a.profile ?? '—'}</td><td><Tag color={a.connected ? '#0f7a24' : '#a35a00'}>{a.connected ? 'Connected' : 'Needs reconnect'}</Tag></td></tr>)}</tbody></table>}</div>}
        <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Tests are read-only (Firecrawl credit balance, Zernio connected-account list) and use no credits. Ovelle never connects social accounts or publishes without your approval.</p></Card>}
      {tab === 'import' && <Card title="Import a .env file">
        <Field label="Paste .env contents" hint="Only Ovelle's own settings are imported (API keys, SMTP). Everything else is ignored. The pasted text is not stored."><textarea rows={6} spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'OPENAI_API_KEY=…\nBRAVE_API_KEY=…'} /></Field>
        <div style={{ marginTop: 16 }}><Btn small onClick={doImport} disabled={!paste.trim()}>Import</Btn></div></Card>}
      {rm && <Modal label="Remove saved value" onClose={() => setRm(null)}><h3>Remove the saved {rm.label} {rm.secret ? 'key' : 'value'}?</h3><p className="muted">It is deleted from Ovelle's encrypted store.{rm.source === 'env' ? ' A value in your .env file is not affected.' : ''}</p><div className="modal-f"><Btn onClick={() => setRm(null)}>Cancel</Btn><Btn kind="danger" onClick={() => void remove(rm)}>Remove</Btn></div></Modal>}
    </Page>
  );
}

/**
 * Higgsfield through its official CLI, signed in with your own Higgsfield account: videos use your subscription credits, not
 * API billing. There is no key here; Ovelle runs the CLI on this computer and never reads its sign-in token.
 */
function HiggsfieldCard({ st, onChange }: { st: HiggsfieldStatusDto | null; onChange: (s: HiggsfieldStatusDto) => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const check = async () => { setBusy(true); setErr(null); try { onChange(await studio.checkHiggsfield()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const tag = !st ? ['Checking…', '#6b7280'] : st.state === 'ready' ? ['Signed in', '#0f7a24'] : st.state === 'hosted' ? ['Local app only', '#6b7280'] : st.state === 'not_installed' ? ['Not installed', '#a35a00'] : ['Not signed in', '#a35a00'];
  return (
    <Card title="Higgsfield video (your subscription)" right={<Tag color={tag[1]}>{tag[0]}</Tag>}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>Seedance 2.0 videos paid from your Higgsfield subscription credits, through Higgsfield's own command-line tool on this computer. There is no API key to paste: you sign in once in a terminal, and Ovelle never sees that sign-in. Each video shows its credit estimate and your balance before you approve it.</p>
      {st && <p style={{ fontSize: 14, margin: '0 0 10px' }}>{st.detail}</p>}
      {st && st.state !== 'ready' && st.state !== 'hosted' && <ol className="cli-steps">
        <li>Install the Higgsfield CLI: <code>{st.install}</code></li>
        <li>Sign in with your Higgsfield account: <code>{st.login}</code></li>
        <li>If it asks for a workspace: <code>higgsfield workspace list</code>, then <code>higgsfield workspace set &lt;id&gt;</code></li>
        <li>Press Check again.</li></ol>}
      {err && <Banner kind="bad">{err}</Banner>}
      {st?.state !== 'hosted' && <Btn small onClick={() => void check()} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</Btn>}
    </Card>
  );
}
