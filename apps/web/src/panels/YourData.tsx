import { useEffect, useState } from 'react';
import { ApiError } from '../api';
import { useStore } from '../store';
import { signOut } from '../auth';
import { Banner, Btn, Card, Empty, Field, Loading, Tag, ago, askText, money, useAsync } from '../ui';

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError('network', 'Cannot reach the Foundry runtime. Is it running?', 0); }
  const text = await res.text(); let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!res.ok) throw new ApiError(json?.error?.kind ?? 'error', json?.error?.message ?? res.statusText, res.status);
  return json as T;
}
interface KeyHealth { checkedAt: string | null; keys: { key: string; status: 'ok' | 'bad' | 'unknown'; detail: string }[] }
interface BillRow { month: string; provider: string; estimateUsd: number; actualUsd: number | null; diffUsd: number | null; note: string | null; id: string | null }

/** Same words as docs/PRIVACY.md. Kept short and literal: what is stored, where, for how long, and how to remove it. */
export const RETENTION = [
  'Your brands, projects, scripts, research, media and run logs are stored only in your own space and are never shared with other accounts.',
  'Saved API keys are encrypted at rest and are never shown again after saving. Exports include them only in encrypted form, without the key needed to read them.',
  'Everything is kept until you delete it. Event logs can be trimmed under Storage, and backups are kept until you remove them.',
  'Text and media are sent to the AI and media providers you choose, under those providers’ own terms. Foundry sends nothing anywhere else.',
  'Delete my data removes your whole space (database, media and backups) at once. It cannot be undone, so export first if you want a copy.',
];
/** On the owner's own computer there is no account to delete: the data is a folder they control. */
const RETENTION_LOCAL = [...RETENTION.slice(0, 4), 'Everything lives in Foundry’s data folder on this computer. To remove it all, stop Foundry and delete that folder; export first if you want a copy.'];

/** True when Foundry runs as a shared, signed-in server (each user has a private space) rather than on the owner's computer. */
export function useMultiUser() {
  const [multi, setMulti] = useState(false);
  useEffect(() => { fetch('/auth/me').then(async (r) => setMulti(r.ok && !!(await r.json().catch(() => null))?.userId)).catch(() => setMulti(false)); }, []);
  return multi;
}

export function YourData() {
  const toast = useStore((s) => s.toast);
  const multi = useMultiUser();
  const remove = async () => {
    const typed = await askText('This permanently deletes every brand, project, file and backup in your space. Type DELETE MY DATA to confirm.', { ok: 'Delete everything', danger: true });
    if (typed !== 'DELETE MY DATA') { if (typed !== null) toast({ kind: 'error', title: 'Not deleted', body: 'The confirmation text did not match.' }); return; }
    try { await call('/api/account', 'DELETE', { confirm: 'DELETE MY DATA' }); toast({ kind: 'success', title: 'Your data was deleted', body: 'Signing you out.' }); await signOut(); }
    catch (e) { toast({ kind: 'error', title: 'Could not delete', body: (e as Error).message }); }
  };
  return (
    <div className="stack lg">
      <Card title="Export your data">
        <p className="muted" style={{ marginTop: 0 }}>Downloads a .tar.gz with a verified copy of your database and every uploaded and produced file.</p>
        <a className="btn primary" href="/api/data/export" download>Download export</a>
      </Card>
      <Card title="Privacy and retention">
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>{(multi ? RETENTION : RETENTION_LOCAL).map((t) => <li key={t}>{t}</li>)}</ul>
      </Card>
      <KeyHealthCard />
      <BillsCard />
      {multi && (
        <Card title="Delete my data">
          <p className="muted" style={{ marginTop: 0 }}>Removes your whole space from this server. Your sign-in account itself is managed by the sign-in provider.</p>
          <Btn kind="danger" onClick={() => void remove()}>Delete my data</Btn>
        </Card>
      )}
    </div>
  );
}

function KeyHealthCard() {
  const { data, reload } = useAsync(() => call<KeyHealth>('/api/env/health'), []); const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await call('/api/env/health', 'POST'); reload(); } finally { setBusy(false); } };
  const color = { ok: '#0f7a24', bad: '#c23526', unknown: '#6b7280' } as const;
  return (
    <Card title="Key health" right={<Btn small disabled={busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Check now'}</Btn>}>
      {!data ? <Loading /> : !data.keys.length ? <Empty compact>{data.checkedAt ? 'No saved keys have a free check.' : 'Not checked yet. Keys are checked every 12 hours, or press “Check now”.'}</Empty> : (
        <>
          {data.keys.some((k) => k.status === 'bad') && <Banner kind="bad">A saved key was refused. Replace it under Models and connections before the next project needs it.</Banner>}
          <div className="tbl-wrap"><table className="t"><tbody>{data.keys.map((k) => <tr key={k.key}><td className="mono">{k.key}</td><td><Tag color={color[k.status]}>{k.status === 'ok' ? 'working' : k.status === 'bad' ? 'refused' : 'not checked'}</Tag></td><td className="muted">{k.detail}</td></tr>)}</tbody></table></div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Last checked {data.checkedAt ? ago(data.checkedAt) : 'never'}. Checks only list models, which providers do not charge for.</div>
        </>
      )}
    </Card>
  );
}

function BillsCard() {
  const { data, reload } = useAsync(() => call<{ rows: BillRow[] }>('/api/spend/bills'), []); const toast = useStore((s) => s.toast);
  const [f, setF] = useState({ month: new Date().toISOString().slice(0, 7), provider: '', actualUsd: '' });
  const save = async () => {
    try { await call('/api/spend/bills', 'POST', { month: f.month, provider: f.provider, actualUsd: Number(f.actualUsd) }); setF({ ...f, provider: '', actualUsd: '' }); reload(); }
    catch (e) { toast({ kind: 'error', title: 'Not saved', body: (e as Error).message }); }
  };
  return (
    <Card title="Provider bills">
      <p className="muted" style={{ marginTop: 0 }}>Foundry’s spend figures are estimates. Type in the amount on each provider’s real invoice, or import OpenAI’s with an admin key, to see how far off they were.</p>
      <div className="hstack" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
        <Field label="Month"><input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>
        <Field label="Provider"><input placeholder="openai" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></Field>
        <Field label="Billed (USD)"><input type="number" min={0} step="0.01" value={f.actualUsd} onChange={(e) => setF({ ...f, actualUsd: e.target.value })} /></Field>
        <Btn kind="primary" disabled={!f.provider || f.actualUsd === ''} onClick={() => void save()}>Save</Btn>
        <Btn onClick={async () => { try { const r = await call<{ actualUsd: number }>('/api/spend/bills/import', 'POST', { month: f.month }); toast({ kind: 'success', title: 'OpenAI bill imported', body: `${f.month}: ${money(r.actualUsd)}` }); reload(); } catch (e) { toast({ kind: 'error', title: 'Could not import', body: (e as Error).message }); } }}>Import from OpenAI</Btn>
      </div>
      {!data ? <Loading /> : !data.rows.length ? <Empty compact>No spend recorded yet.</Empty> : (
        <div className="tbl-wrap" style={{ marginTop: 12 }}><table className="t">
          <thead><tr><th>Month</th><th>Provider</th><th>Estimate</th><th>Billed</th><th>Difference</th><th /></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={`${r.month}-${r.provider}`}><td>{r.month}</td><td>{r.provider}</td><td>{money(r.estimateUsd)}</td><td>{r.actualUsd === null ? <span className="dim">not entered</span> : money(r.actualUsd)}</td>
            <td>{r.diffUsd === null ? '' : <span style={{ color: Math.abs(r.diffUsd) > Math.max(1, r.estimateUsd * 0.2) ? '#c23526' : undefined }}>{r.diffUsd >= 0 ? '+' : '−'}{money(Math.abs(r.diffUsd))}</span>}</td>
            <td>{r.id && <Btn small onClick={async () => { await call(`/api/spend/bills/${r.id}`, 'DELETE'); reload(); }}>Remove</Btn>}</td></tr>)}</tbody>
        </table></div>
      )}
    </Card>
  );
}

const TIPS: [string, string][] = [
  ['A project is stuck or failed', 'Open it and use “Retry failed parts”. If the same part fails twice, try another provider for that part.'],
  ['A key shows as refused', 'The provider rejected it: it was revoked, expired or has no credit. Create a new key at the provider and save it again.'],
  ['A post did not go out', 'Check Social Accounts for a reconnect notice, then the Calendar for posts marked as missing their slot.'],
  ['Spend looks wrong', 'Compare with the real invoice under Your data → Provider bills. Estimates can drift when a provider changes prices.'],
  ['Video has no captions', 'The server’s FFmpeg build has no subtitles filter. The caption file is still saved next to the video.'],
];

export function Help() {
  const [busy, setBusy] = useState(false); const toast = useStore((s) => s.toast);
  const download = async () => {
    setBusy(true);
    try {
      const d = await call<unknown>('/api/diagnostics');
      const url = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `foundry-diagnostics-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
    } catch (e) { toast({ kind: 'error', title: 'Could not create diagnostics', body: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="stack lg">
      <Card title="Common problems">
        <dl style={{ margin: 0 }}>{TIPS.map(([q, a]) => <div key={q} style={{ marginBottom: 10 }}><dt style={{ fontWeight: 600 }}>{q}</dt><dd className="muted" style={{ margin: 0 }}>{a}</dd></div>)}</dl>
      </Card>
      <Card title="Diagnostics">
        <p className="muted" style={{ marginTop: 0 }}>A JSON file for support: versions, health, which keys are saved (names only), key check results and recent failures. Key values, content and email addresses are left out.</p>
        <Btn kind="primary" disabled={busy} onClick={() => void download()}>{busy ? 'Preparing…' : 'Download diagnostics'}</Btn>
      </Card>
    </div>
  );
}
