import { useEffect, useState } from 'react';
import type { SettingsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, Modal, Status, ago } from '../ui';
import { useLoad } from '../intel/common';
import { LocalAiCard } from './LocalAi';
import { XrayForm } from './XrayPage';
import { Help, YourData, useMultiUser } from '../panels/YourData';

/** Paid AI services an owner may already have a key for. The model is picked automatically from what the key can use. */
const PAID = [
  { kind: 'anthropic', env: 'ANTHROPIC_API_KEY', label: 'Claude (Anthropic)', prefer: [/sonnet/i, /haiku/i], url: 'https://console.anthropic.com/settings/keys' },
  { kind: 'openai', env: 'OPENAI_API_KEY', label: 'ChatGPT (OpenAI)', prefer: [/^gpt-4\.1-mini/i, /^gpt-4o-mini/i, /^gpt-4o/i, /^gpt/i], url: 'https://platform.openai.com/api-keys' },
  { kind: 'gemini', env: 'GEMINI_API_KEY', label: 'Gemini (Google)', prefer: [/flash/i, /pro/i], url: 'https://aistudio.google.com/app/apikey' },
  { kind: 'openrouter', env: 'OPENROUTER_API_KEY', label: 'OpenRouter', prefer: [/:free$/i, /llama|qwen|mistral/i], url: 'https://openrouter.ai/settings/keys' },
  { kind: 'groq', env: 'GROQ_API_KEY', label: 'Groq', prefer: [/llama-3\.3-70b/i, /llama/i], url: 'https://console.groq.com/keys' },
] as const;
const pickModel = (list: string[], prefer: readonly RegExp[]) => { const chat = list.filter((m) => !/embed|whisper|tts|audio|image|vision-only|moderation|dall-e|realtime/i.test(m)).sort().reverse(); for (const r of prefer) { const m = chat.find((x) => r.test(x)); if (m) return m; } return chat[0] ?? null; };

/** Settings for people who are not technical: AI, brand, spending, backup. The full pages are one link away. */
const SECTIONS = [['st-ai', 'AI', 'Who writes for your team'], ['st-brand', 'Your brand', 'Name, website, voice'], ['st-spend', 'Spending', 'Caps and limits'], ['st-backup', 'Backup', 'Your data, safe'], ['st-data', 'Your data', 'Export, keys, bills'], ['st-help', 'Help', 'Fixes and diagnostics'], ['st-adv', 'Advanced', 'For power users']] as const;
export function SimpleSettingsView() {
  const setTab = useStore((s) => s.setTab); const setSimple = useStore((s) => s.setSimple);
  const [on, setOn] = useState<string>('st-ai'); const multi = useMultiUser();
  useEffect(() => {
    const root = document.getElementById('canvas'); if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top)[0]; if (v) setOn(v.target.id); }, { root, rootMargin: '0px 0px -65% 0px' });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); }); return () => io.disconnect();
  }, []);
  const jump = (id: string) => { setOn(id); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
  return (
    <div className="view"><div className="view-inner st">
      <header className="st-head">
        <span className="ig-eyebrow mono">Control room</span><h1>Settings</h1>
        <p>Just the essentials. {multi ? 'Everything is stored in your own private space on this server.' : 'Everything is stored on this computer.'}</p>
        <ul className="st-facts" aria-label="Always on">
          <li><i className="ok" />{multi ? 'Your data is private to your account' : 'Data stays on this computer'}</li><li><i className="ok" />Nothing paid without your approval</li><li><i className="ok" />Nothing posts without your OK</li>
        </ul>
      </header>
      <div className="st-grid">
        <nav className="st-rail" aria-label="Settings sections">{SECTIONS.map(([id, label, sub], i) => (
          <button key={id} className={on === id ? 'on' : ''} aria-current={on === id ? 'true' : undefined} onClick={() => jump(id)}><span className="mono">{String(i + 1).padStart(2, '0')}</span><b>{label}</b><small>{sub}</small></button>))}</nav>
        <div className="st-body">
          <div id="st-ai" className="st-sec"><AiSection /></div>
          <div id="st-brand" className="st-sec"><BrandSection /></div>
          <div id="st-spend" className="st-sec"><SpendSection /></div>
          <div id="st-backup" className="st-sec"><BackupSection /></div>
          <section id="st-data" className="st-sec stack sm"><h3 className="xr-subhead">5 · Your data</h3><YourData /></section>
          <section id="st-help" className="st-sec stack sm"><h3 className="xr-subhead">6 · Help</h3><Help /></section>
          <section id="st-adv" className="st-sec stack sm">
            <h3 className="xr-subhead">7 · Advanced</h3>
            <Card>
              <p className="muted" style={{ marginTop: 0 }}>Model per job, usage logs, permissions, agents, connections (Firecrawl, Zernio, media generators) and more. You don’t need any of it to use Foundry.</p>
              <div className="hstack" style={{ flexWrap: 'wrap' }}><Btn small onClick={() => setTab('providers')}>Advanced AI settings</Btn><Btn small onClick={() => setTab('settings')}>All settings</Btn><Btn small onClick={() => setTab('env')}>Connections &amp; keys</Btn><Btn small kind="ghost" onClick={() => setSimple(false)}>Show all tools in the sidebar</Btn></div>
            </Card>
          </section>
        </div>
      </div>
    </div></div>
  );
}

function AiSection() {
  const toast = useStore((s) => s.toast); const env = useLoad(() => api.env(), []);
  const [open, setOpen] = useState(false); const [kind, setKind] = useState<(typeof PAID)[number]['kind']>('anthropic'); const [key, setKey] = useState('');
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const cur = env.data?.defaultModel ?? null; const p = PAID.find((x) => x.kind === kind)!;
  const connect = async () => {
    setErr(null);
    try {
      setBusy('Saving the key…'); await api.setEnv({ [p.env]: key.trim() });
      const prov = (await api.providers()).providers.find((x) => x.kind === p.kind); if (!prov) throw new Error('The key was saved but the service could not be set up. Try Advanced AI settings.');
      setBusy('Checking the key…'); const t = await api.testProvider(prov.id); if (!t.ok) { await api.deleteEnv(p.env).catch(() => undefined); throw new Error(/\b(401|403)\b|auth|invalid/i.test(t.error ?? '') ? `${p.label} did not accept that key. Check that you copied all of it, and that billing is set up on that account.` : `Could not reach ${p.label}: ${(t.error ?? 'connection failed').slice(0, 120)}`); }
      const model = pickModel(t.models ?? [], p.prefer); if (!model) throw new Error('The key works, but no usable model was listed. Choose one in Advanced AI settings.');
      setBusy(`Trying ${model}…`); const t2 = await api.testProvider(prov.id, model); if (!t2.ok) throw new Error(`${model} did not answer: ${t2.error ?? 'failed'}`);
      const existing = (await api.providers()).models.find((m) => m.providerId === prov.id && m.model === model);
      const m = existing ?? await api.createModel({ providerId: prov.id, model });
      await api.patchSettings({ defaultModelConfigId: m.id }); await useStore.getState().refreshSnapshot();
      setKey(''); setOpen(false); env.reload(); toast({ kind: 'success', title: `Your team now uses ${model}`, body: `${p.label}. Paid per use by that service.` });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <section className="stack sm">
      <h3 className="xr-subhead">1 · AI</h3>
      {cur && <Banner kind="ok">Your team writes with <b className="mono">{cur.model}</b>{cur.provider ? <> via {cur.provider}</> : null}.</Banner>}
      <LocalAiCard />
      <Card title="Already pay for an AI service?" right={!open && <Btn small onClick={() => setOpen(true)}>Use my key</Btn>}>
        {!open ? <p className="muted" style={{ margin: 0 }}>Optional. If you have a key for Claude, ChatGPT, Gemini, OpenRouter or Groq, Foundry can use it instead. That service charges you per use; Foundry itself stays free.</p>
          : <form className="stack" onSubmit={(e) => { e.preventDefault(); if (key.trim().length > 8 && !busy) void connect(); }}>
            <div className="segmented" role="radiogroup" aria-label="Service">{PAID.map((x) => <button type="button" key={x.kind} role="radio" aria-checked={kind === x.kind} className={kind === x.kind ? 'on' : ''} onClick={() => setKind(x.kind)} style={{ textTransform: 'none' }}>{x.label}</button>)}</div>
            <label className="field"><span>Your {p.label} key</span><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key here" />
              <small>Get one at <a href={p.url} target="_blank" rel="noreferrer">{new URL(p.url).hostname}</a>. It is stored encrypted and never shown again.</small></label>
            {err && <Banner kind="bad">{err}</Banner>}
            <div className="hstack"><Btn type="submit" kind="primary" disabled={key.trim().length <= 8 || !!busy}>{busy ?? 'Connect'}</Btn><Btn kind="ghost" onClick={() => { setOpen(false); setErr(null); }}>Cancel</Btn></div>
          </form>}
      </Card>
    </section>
  );
}

function BrandSection() {
  const all = useStore((s) => s.brands); const brands = all.filter((b) => b.status === 'active'); const active = useStore((s) => s.activeBrandId); const toast = useStore((s) => s.toast);
  const cur = brands.find((b) => b.id === active) ?? null;
  const [name, setName] = useState(''); const [site, setSite] = useState(''); const [sells, setSells] = useState(''); const [adding, setAdding] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { setName(cur?.name ?? ''); setSite(cur?.domain ?? ''); setSells(cur?.description ?? ''); }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!cur && (name.trim() !== cur.name || site.trim() !== (cur.domain ?? '') || sells.trim() !== (cur.description ?? ''));
  const save = async () => { if (!cur) return; setBusy(true); try { await api.updateBrand(cur.id, { name: name.trim(), domain: site.trim() || null, description: sells.trim() || null }); await useStore.getState().refreshBrands(); toast({ kind: 'success', title: 'Saved' }); } catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <section className="stack sm">
      <h3 className="xr-subhead">2 · Your brand</h3>
      <Card right={<Btn small onClick={() => setAdding(true)}>Add another brand</Btn>} title={brands.length > 1 ? `${brands.length} brands — editing the one selected at the top` : 'Brand details'}>
        {!cur ? <p className="muted" style={{ margin: 0 }}>No brand yet. Add one with its website.</p> : <div className="stack">
          <div className="row2"><label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
            <label className="field"><span>Website</span><input value={site} onChange={(e) => setSite(e.target.value)} placeholder="yourbrand.com" /></label></div>
          <label className="field"><span>What you sell, in a few words</span><input value={sells} onChange={(e) => setSells(e.target.value)} maxLength={300} /><small>Your team uses this in every idea and script.</small></label>
          <div className="hstack"><Btn kind="primary" small disabled={!dirty || busy || name.trim().length < 1} onClick={() => void save()}>Save</Btn></div>
        </div>}
      </Card>
      {adding && <Modal label="Add a brand" onClose={() => setAdding(false)}><h3 style={{ margin: 0 }}>Add a brand</h3><p className="muted" style={{ margin: 0 }}>Your team runs a free Brand X-Ray on it straight away.</p><XrayForm onStarted={() => { setAdding(false); useStore.getState().setTab('xray'); }} /></Modal>}
    </section>
  );
}

function SpendSection() {
  const toast = useStore((s) => s.toast); const s = useLoad(() => api.settings(), []); const [cap, setCap] = useState('');
  useEffect(() => { if (s.data) setCap(s.data.monthlyBudgetUsd ? String(s.data.monthlyBudgetUsd) : ''); }, [s.data]);
  const save = async () => { const v = cap.trim() ? Number(cap) : null; if (v !== null && !(v > 0)) return toast({ kind: 'warn', title: 'Enter an amount above 0, or leave it empty for no limit' }); try { await api.patchSettings({ monthlyBudgetUsd: v } as Partial<SettingsDto>); s.reload(); toast({ kind: 'success', title: v ? `Limit set to $${v} a month` : 'No monthly limit' }); } catch (e) { toast({ kind: 'error', title: 'Could not save', body: (e as Error).message }); } };
  return (
    <section className="stack sm">
      <h3 className="xr-subhead">3 · Spending</h3>
      <Card>
        <p style={{ marginTop: 0 }}>Foundry, the Brand X-Ray and local AI cost nothing. Money is only spent if you connect a paid service and approve work that uses it — you are always asked first.</p>
        <div className="hstack" style={{ alignItems: 'flex-end' }}>
          <label className="field" style={{ width: 220 }}><span>Monthly limit for paid services (USD)</span><input type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="No limit" /></label>
          <Btn small onClick={() => void save()}>Save</Btn>
        </div>
        <small className="dim">When the limit is reached, work pauses and asks you. Nothing is lost.</small>
      </Card>
    </section>
  );
}

function BackupSection() {
  const toast = useStore((s) => s.toast); const list = useLoad(() => api.backups(), []); const [busy, setBusy] = useState(false);
  const last = (list.data ?? [])[0];
  const when = last ? last.name.match(/(\d{4}-\d{2}-\d{2})[T_-]?(\d{2})[-:]?(\d{2})/) : null;
  const backup = async () => { setBusy(true); try { await api.backup(); list.reload(); toast({ kind: 'success', title: 'Backup saved' }); } catch (e) { toast({ kind: 'error', title: 'Backup failed', body: (e as Error).message }); } finally { setBusy(false); } };
  return (
    <section className="stack sm">
      <h3 className="xr-subhead">4 · Backup</h3>
      <Card right={<Status color={last ? 'var(--teal)' : 'var(--amber)'}>{last ? `${list.data!.length} backup${list.data!.length === 1 ? '' : 's'}` : 'No backup yet'}</Status>}>
        <p style={{ marginTop: 0 }}>Saves your brands, reports and settings to a file in Foundry’s <span className="mono">data/backups</span> folder.{last && when ? <> Latest: {ago(`${when[1]}T${when[2]}:${when[3]}:00Z`)}.</> : null}</p>
        <Btn small kind="primary" disabled={busy} onClick={() => void backup()}>{busy ? 'Backing up…' : 'Back up now'}</Btn>
      </Card>
    </section>
  );
}
