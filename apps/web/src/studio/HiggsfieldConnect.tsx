import { useEffect, useRef, useState } from 'react';
import type { HiggsfieldStatusDto } from '@ovelle/shared';
import { Btn } from '../ui';
import { studio } from './api';

/**
 * One button to use your Higgsfield subscription: Ovelle starts Higgsfield's own sign-in, which opens in your browser; you approve
 * there, then pick a workspace here if your account has more than one. Nothing to type in a terminal and no key to paste. Ovelle
 * never sees the sign-in token: Higgsfield's connector (installed with Ovelle) keeps it on this computer.
 * While the sign-in is open this polls the real status every 1.5 s; it shows only what the runtime reports.
 */
export function HiggsfieldConnect({ st, onChange }: { st: HiggsfieldStatusDto | null; onChange: (s: HiggsfieldStatusDto) => void }) {
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [ws, setWs] = useState('');
  const step = st?.connect?.step ?? 'idle';
  const live = useRef(onChange); live.current = onChange;
  useEffect(() => {
    if (step !== 'signing_in' || st?.connect?.redirect) return;
    const t = setInterval(() => { studio.higgsfield().then((s) => live.current(s)).catch(() => undefined); }, 1500);
    return () => clearInterval(t);
  }, [step]);
  useEffect(() => { if (step === 'choose_workspace') setWs(st?.connect?.workspaces[0]?.id ?? ''); }, [step, st?.connect?.workspaces]);
  const act = async (name: string, fn: () => Promise<HiggsfieldStatusDto>) => {
    setBusy(name); setErr(null);
    try {
      const s = await fn(); onChange(s);
      // Hosted app: Higgsfield asks the user to approve once, then sends this tab back here. Only an https Higgsfield address is followed.
      const to = s.connect?.redirect && s.connect.step === 'signing_in' ? s.connect.signInUrl : null;
      if (to) { try { const u = new URL(to); if (u.protocol === 'https:' && (u.hostname === 'higgsfield.ai' || u.hostname.endsWith('.higgsfield.ai'))) { window.location.assign(u.toString()); return; } } catch { /* not a link */ } setErr('Higgsfield sent an address Ovelle does not trust, so it was not opened.'); }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  if (!st) return <small className="muted">Checking Higgsfield…</small>;
  if (st.state === 'hosted') return <small className="muted">{st.detail}</small>;
  const errLine = err ?? (step === 'failed' ? st.connect?.error : null);
  const errEl = errLine ? <small role="alert" style={{ color: 'var(--red)' }}>{errLine}</small> : null;

  if (st.state === 'not_installed') return (
    <div className="stack" style={{ gap: 6 }}>
      <small className="muted">{st.detail}</small>
      <div className="hstack" style={{ gap: 8 }}><Btn small onClick={() => void act('check', studio.checkHiggsfield)} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Check again'}</Btn></div>
      {errEl}
    </div>
  );

  if (step === 'signing_in') return (
    <div className="stack" style={{ gap: 6 }} role="status">
      <span><b>Approve Ovelle in the browser window that opened.</b> Sign in to Higgsfield there if it asks; this updates by itself once you approve.</span>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        {st.connect?.signInUrl && <a className="btn small" href={st.connect.signInUrl} target="_blank" rel="noreferrer noopener">No window? Open the sign-in page ↗</a>}
        <Btn small kind="ghost" onClick={() => void act('cancel', studio.cancelHiggsfield)} disabled={!!busy}>Cancel</Btn>
      </div>
      {errEl}
    </div>
  );

  if (step === 'choose_workspace') return (
    <div className="stack" style={{ gap: 6 }}>
      <span><b>Signed in.</b> Which Higgsfield workspace should Ovelle use? Its credits pay for the videos.</span>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Higgsfield workspace" style={{ width: 'auto', minWidth: 220, maxWidth: '100%' }}>{st.connect!.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        <Btn small kind="primary" onClick={() => void act('ws', () => studio.higgsfieldWorkspace(ws))} disabled={!!busy || !ws}>{busy === 'ws' ? 'Saving…' : 'Use this workspace'}</Btn>
        <Btn small kind="ghost" onClick={() => void act('cancel', studio.cancelHiggsfield)} disabled={!!busy}>Cancel</Btn>
      </div>
      {errEl}
    </div>
  );

  if (st.state === 'ready') return (
    <div className="stack" style={{ gap: 6 }}>
      <span>Connected{st.plan ? ` · ${st.plan} plan` : ''}{st.credits != null ? ` · ${Math.floor(st.credits)} credits left` : ''}</span>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Btn small onClick={() => void act('check', studio.checkHiggsfield)} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Check again'}</Btn>
        <Btn small kind="ghost" onClick={() => void act('off', studio.disconnectHiggsfield)} disabled={!!busy}>{busy === 'off' ? 'Disconnecting…' : 'Disconnect'}</Btn>
      </div>
      {errEl}
    </div>
  );

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Btn small kind="primary" onClick={() => void act('connect', studio.connectHiggsfield)} disabled={!!busy}>{busy === 'connect' ? 'Opening Higgsfield…' : step === 'failed' || step === 'cancelled' ? 'Try again' : 'Connect Higgsfield'}</Btn>
        <Btn small kind="ghost" onClick={() => void act('check', studio.checkHiggsfield)} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Check again'}</Btn>
      </div>
      <small className="muted">{st.connect?.redirect ? 'Takes you to Higgsfield to approve once, then brings you back here. You stay connected; Ovelle never sees your Higgsfield password.' : 'Opens Higgsfield\'s sign-in page in your browser. You approve there; Ovelle never sees your password or sign-in token.'}</small>
      {errEl}
    </div>
  );
}
