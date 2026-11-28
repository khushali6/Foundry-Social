import { useEffect, useState } from 'react';
import type { ProviderPreset } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Field, Tag } from '../ui';

/** Guided BYOK setup: pick a provider, paste your own key (stored encrypted on the local backend), test it, choose a model. */
export function SetupWizard({ onClose }: { onClose: () => void }) {
  const [presets, setPresets] = useState<ProviderPreset[]>([]); const [preset, setPreset] = useState<ProviderPreset | null>(null);
  const [name, setName] = useState(''); const [baseUrl, setBaseUrl] = useState(''); const [key, setKey] = useState('');
  const [providerId, setProviderId] = useState<string | null>(null); const [models, setModels] = useState<string[]>([]); const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [step, setStep] = useState<1 | 2 | 3>(1); const [result, setResult] = useState<string | null>(null);
  useEffect(() => { void api.presets().then(setPresets); }, []);
  const pick = (p: ProviderPreset) => { setPreset(p); setName(p.label); setBaseUrl(p.baseUrl); setStep(2); setErr(null); };
  const connect = async () => {
    if (!preset) return; setBusy(true); setErr(null);
    try {
      let id = providerId;
      if (!id) { const p = await api.createProvider({ kind: preset.kind, name, baseUrl, apiKey: key || undefined }); id = p.id; setProviderId(id); setKey(''); }
      else if (key) { await api.updateProvider(id, { apiKey: key, baseUrl, name }); setKey(''); }
      const t = await api.testProvider(id);
      if (!t.ok) { setErr(`${t.error ?? 'Connection failed'}${t.kind ? ` (${t.kind})` : ''}`); return; }
      setModels(t.models ?? []); setModel(t.models?.[0] ?? ''); setStep(3);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const finish = async () => {
    if (!providerId || !model.trim()) return; setBusy(true); setErr(null);
    try {
      const t = await api.testProvider(providerId, model.trim());
      if (!t.ok) { setErr(`Model test failed: ${t.error}`); return; }
      const m = await api.createModel({ providerId, model: model.trim() });
      await api.patchSettings({ defaultModelConfigId: m.id });
      await useStore.getState().refreshSnapshot(); await useStore.getState().refreshAgents();
      setResult(`${model} replied “${t.sample ?? 'OK'}” in ${t.latencyMs}ms. It is now the default model for all agents.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal stack" role="dialog" aria-label="Model setup">
        <div><h2>Connect an AI model</h2><div className="sub muted">Foundry is bring-your-own-key: your key stays on this machine (encrypted at rest), is never sent to the browser, and no paid Foundry account exists. Provider pricing and free tiers change — check your provider.</div></div>
        {result ? (<><div className="banner" style={{ background: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.5)', color: '#a7f3d0' }}>✓ {result}</div><div className="muted">You can assign different models to different agents later in Settings → Models / each agent's Config tab.</div><div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn kind="primary" onClick={onClose}>Start working</Btn></div></>) : (<>
          {step === 1 && <div className="grid2">{presets.map((p) => <button key={p.kind} className="list-item" style={{ textAlign: 'left' }} onClick={() => pick(p)}><b>{p.label}</b><small>{p.note}</small><div>{p.needsKey ? <Tag color="#fbbf24">API key</Tag> : <Tag color="#34d399">No key needed</Tag>}{p.envVar && <small> · env {p.envVar}</small>}</div></button>)}</div>}
          {step === 2 && preset && <>
            <div className="row2"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Endpoint (base URL)"><input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></Field></div>
            {(preset.needsKey || preset.kind === 'openai_compatible') && <Field label={`API key${preset.needsKey ? '' : ' (optional)'}`} hint={preset.envVar ? `Or leave empty and set ${preset.envVar} in the runtime's .env.` : undefined}><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="paste your key" /></Field>}
            {err && <div className="banner bad">{err}</div>}
            <div className="hstack" style={{ justifyContent: 'space-between' }}><Btn onClick={() => setStep(1)}>← Back</Btn><Btn kind="primary" onClick={connect} disabled={busy || (preset.needsKey && !key && !providerId && false)}>{busy ? 'Testing…' : 'Test connection'}</Btn></div>
          </>}
          {step === 3 && <>
            <div className="banner" style={{ background: 'rgba(52,211,153,.12)', borderColor: 'rgba(52,211,153,.5)', color: '#a7f3d0' }}>✓ Connected — {models.length ? `${models.length} models available` : 'model list not provided by this endpoint'}</div>
            <Field label="Default model">{models.length ? <select value={model} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m}>{m}</option>)}</select> : <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model id" />}</Field>
            <Field label="…or type any model id"><input value={model} onChange={(e) => setModel(e.target.value)} /></Field>
            {err && <div className="banner bad">{err}</div>}
            <div className="hstack" style={{ justifyContent: 'space-between' }}><Btn onClick={() => setStep(2)}>← Back</Btn><Btn kind="primary" onClick={finish} disabled={busy || !model.trim()}>{busy ? 'Verifying model…' : 'Verify & use this model'}</Btn></div>
          </>}
          <div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn kind="ghost" small onClick={onClose}>Skip for now</Btn></div>
        </>)}
      </div>
    </div>
  );
}
