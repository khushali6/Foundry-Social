import { useEffect, useRef, useState } from 'react';
import type { HiggsfieldStatusDto, PreflightCheck, PreflightDto, PreflightKey } from '@ovelle/shared';
import { api } from '../api';
import { studio } from './api';
import { Btn } from '../ui';
import { HiggsfieldConnect } from './HiggsfieldConnect';

/**
 * "Before we start": what this project needs (keys, tools) and what is missing. Missing keys can be pasted right here; they are
 * saved to the same secret store as Providers, never shown again, and the check re-runs on save.
 */
export function PreflightPanel({ pf, onSaved, onOpenSettings }: { pf: PreflightDto; onSaved: () => void; onOpenSettings: () => void }) {
  const missing = pf.checks.filter((c) => c.status === 'missing'); const warn = pf.checks.filter((c) => c.status === 'warn'); const ok = pf.checks.filter((c) => c.status === 'ok');
  const uses = ok.filter((c) => c.provider);
  const credits = pf.estCredits != null ? ` · ≈ ${Math.ceil(pf.estCredits)} Higgsfield credits${pf.credits != null ? ` (you have ${Math.floor(pf.credits)})` : ''}` : '';
  if (!missing.length && !warn.length) return uses.length ? <div className="muted" role="status" style={{ fontSize: 13 }}>Ready. Will use {uses.map((c) => `${c.label.split(' (')[0].replace(' generation', '')}: ${c.provider}`).join(' · ')}{pf.estUsd ? ` · media ≈ $${pf.estUsd.toFixed(2)}` : ''}{credits}</div> : null;
  return (
    <div className={`banner ${missing.length ? 'bad' : 'warn'}`} style={{ display: 'block' }} role="status">
      <strong>{missing.length ? `Before this project can start, ${missing.length === 1 ? '1 thing is' : `${missing.length} things are`} missing` : 'Ready, with notes'}</strong>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
        {missing.map((c) => (
          <li key={c.id} style={{ marginBottom: 10 }}>
            <b>{c.label}</b> — {c.detail}
            <CliSteps c={c} onChecked={onSaved} />
            {c.keys?.length ? <div className="stack" style={{ gap: 6, marginTop: 6 }}>{c.keys.map((k) => <KeyRow key={k.envKey} k={k} onSaved={onSaved} />)}</div> : null}
          </li>
        ))}
        {warn.map((c) => <li key={c.id} style={{ marginBottom: 8 }}><b>{c.label}</b> — {c.detail}<CliSteps c={c} onChecked={onSaved} />{c.keys?.length ? <div className="stack" style={{ gap: 6, marginTop: 6 }}>{c.keys.map((k) => <KeyRow key={k.envKey} k={k} onSaved={onSaved} />)}</div> : null}</li>)}
        {uses.map((c) => <li key={c.id} className="muted">{c.label}: {c.provider}</li>)}
        {pf.estUsd > 0 && <li className="muted">Estimated media cost ≈ ${pf.estUsd.toFixed(2)} (only spent after you approve)</li>}
        {pf.estCredits != null && <li className="muted">Higgsfield credits ≈ {Math.ceil(pf.estCredits)}{pf.credits != null ? ` (you have ${Math.floor(pf.credits)})` : ''}, from your subscription, only used after you approve</li>}
      </ul>
      {missing.length > 0 && <div className="hstack" style={{ gap: 8, marginTop: 6 }}><Btn small kind="ghost" onClick={onOpenSettings}>Open Providers</Btn></div>}
    </div>
  );
}

/**
 * Higgsfield uses your own Higgsfield account, so there is no key to paste: the Connect button opens Higgsfield's sign-in in
 * your browser (Ovelle never sees the sign-in token). The check re-runs once it is connected.
 */
function CliSteps({ c, onChecked }: { c: PreflightCheck; onChecked: () => void }) {
  const [st, setSt] = useState<HiggsfieldStatusDto | null>(null); const was = useRef<string | null>(null);
  const show = c.action === 'higgsfield-check';
  useEffect(() => { if (show) studio.higgsfield().then(setSt).catch(() => undefined); }, [show]);
  useEffect(() => { if (!st) return; const key = `${st.state}:${st.connect?.step ?? ''}:${st.credits ?? ''}`; if (was.current && was.current !== key && (st.state === 'ready' || st.connect?.step === 'done')) onChecked(); was.current = key; }, [st, onChecked]);
  if (!show) return null;
  return <div style={{ marginTop: 6 }}><HiggsfieldConnect st={st} onChange={setSt} /></div>;
}

function KeyRow({ k, onSaved }: { k: PreflightKey; onSaved: () => void }) {
  const [v, setV] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.setEnv({ [k.envKey]: v.trim() }); setV(''); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label style={{ minWidth: 110 }}>{k.label}</label>
        <input type="password" autoComplete="off" value={v} onChange={(e) => setV(e.target.value)} placeholder={`Paste your ${k.label} key`} aria-label={`${k.label} API key`} style={{ flex: 1, minWidth: 180 }} />
        <Btn small kind="primary" onClick={() => void save()} disabled={busy || v.trim().length < 8}>{busy ? 'Saving…' : 'Save key'}</Btn>
        {k.keyUrl && <a href={k.keyUrl} target="_blank" rel="noreferrer noopener">Get a key ↗</a>}
      </div>
      {k.help && <small className="muted">{k.help}</small>}
      {err && <small style={{ color: 'var(--red)' }}>{err}</small>}
    </div>
  );
}
