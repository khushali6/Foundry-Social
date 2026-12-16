import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Btn, Card, Progress, Status } from '../ui';
import { useLoad } from '../intel/common';
import { localAi, type LocalAiStatus } from './api';
import { api } from '../api';
import { useMultiUser } from '../panels/YourData';

/**
 * Free AI on this computer (Ollama). Says plainly what is true right now: not installed, installed with no model,
 * downloading, or connected. Nothing here is required: the X-Ray works on built-in rules without it.
 */
export function LocalAiCard({ compact }: { compact?: boolean }) {
  const multi = useMultiUser();
  if (multi) return <HostedAiCard compact={compact} />;
  return <LocalCard compact={compact} />;
}

/** On a shared server there is no "this computer": each person brings their own AI key. Ollama on the server is never offered. */
function HostedAiCard({ compact }: { compact?: boolean }) {
  const env = useLoad(() => api.env(), []); const setTab = useStore((x) => x.setTab);
  const m = env.data?.defaultModel;
  return (
    <Card title={compact ? undefined : 'Your AI'} right={<Status color={m ? 'var(--teal)' : 'var(--dim)'}>{m ? 'Connected' : 'Not set up'}</Status>}>
      <div className="stack sm">
        {m ? <p style={{ margin: 0 }}>Your team writes with <b className="mono">{m.model}</b>{m.provider ? <> via {m.provider}</> : null}, using your own key. Usage is billed by that provider to you.</p>
          : <p style={{ margin: 0 }}>Foundry works right now with its built-in rules. For better-written ideas, scripts and critique, add a key from an AI provider you use. Only you can see or use it.</p>}
        <div className="hstack"><Btn small kind={m ? 'ghost' : 'primary'} onClick={() => setTab('setup')}>{m ? 'Change AI' : 'Add an AI key'}</Btn></div>
      </div>
    </Card>
  );
}

function LocalCard({ compact }: { compact?: boolean }) {
  const s = useLoad(() => localAi.status(), []); const env = useLoad(() => api.env(), []); const other = env.data?.defaultModel && !/ollama/i.test(env.data.defaultModel.provider ?? '') ? env.data.defaultModel : null; const toast = useStore((x) => x.toast); const [busy, setBusy] = useState(false);
  const st = s.data; const pulling = !!st?.pulling && !st.pulling.error && st.pulling.percent !== 100;
  // While a download runs, events refresh this card; poll gently as a backstop.
  useEffect(() => { if (!pulling) return; const t = setInterval(s.reload, 3000); return () => clearInterval(t); }, [pulling]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<LocalAiStatus>, ok: string) => { setBusy(true); try { await fn(); s.reload(); toast({ kind: 'success', title: ok }); } catch (e) { toast({ kind: 'error', title: 'Local AI', body: (e as Error).message }); } finally { setBusy(false); } };
  const title = compact ? undefined : 'Free AI on this computer';
  if (!st) return <Card title={title}><p className="muted" style={{ margin: 0 }}>{s.error ? `Could not check: ${s.error}` : 'Checking for Ollama…'}</p></Card>;
  const usable = st.models.filter((m) => !/embed/i.test(m.name));
  return (
    <Card title={title} right={<Status color={st.connected ? 'var(--teal)' : st.running ? 'var(--amber)' : 'var(--dim)'}>{st.connected ? 'Connected' : st.running ? 'Ollama found' : other ? 'Optional' : 'Not installed'}</Status>}>
      <div className="stack sm">
        {st.connected ? <p style={{ margin: 0 }}>Your team writes with <b className="mono">{st.connected}</b>, running on this computer. Free, private, no key, no per-use cost.</p>
          : !st.running ? <>
            {other ? <p style={{ margin: 0 }}>Your team writes with <b className="mono">{other.model}</b>{other.provider ? <> via {other.provider}</> : null}. Optional: install <b>Ollama</b> (free) to run a model on this computer instead, with no per-use cost.</p>
              : <p style={{ margin: 0 }}>Foundry works right now with its built-in rules — no AI, no account. For better-written ideas, install <b>Ollama</b> (free) and Foundry will use it automatically.</p>}
            <div className="hstack"><a className="btn primary small" href={st.installUrl} target="_blank" rel="noreferrer">Get Ollama (free)</a><Btn small kind="ghost" onClick={s.reload}>I’ve installed it — check again</Btn></div>
            <small className="dim">Looked for Ollama at {st.baseUrl}.</small>
          </> : <>
            {usable.length > 0 && <div className="stack sm"><span className="muted">Models already on this computer:</span>
              <div className="hstack">{usable.map((m) => <Btn key={m.name} small disabled={busy} onClick={() => act(() => localAi.connect(m.name), `Using ${m.name}`)}>Use {m.name} <span className="dim">· {m.sizeGb} GB</span></Btn>)}</div></div>}
            <p style={{ margin: 0 }}>Recommended: <b className="mono">{st.recommended.model}</b> ({st.recommended.sizeGb} GB download). <span className="muted">{st.recommended.why}</span></p>
            {pulling ? <div className="stack sm"><span className="muted">Downloading {st.pulling!.model} — {st.pulling!.status}</span><Progress value={(st.pulling!.percent ?? 0) / 100} /></div>
              : <div className="hstack"><Btn small kind="primary" disabled={busy} onClick={() => act(() => localAi.pull(st.recommended.model), 'Download started')}>Download {st.recommended.model}</Btn></div>}
            {st.pulling?.error && <small style={{ color: 'var(--red)' }}>Download stopped: {st.pulling.error}</small>}
          </>}
      </div>
    </Card>
  );
}
