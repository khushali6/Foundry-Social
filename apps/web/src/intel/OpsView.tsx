import { useEffect, useState } from 'react';
import { Btn, Card, Field, Loading, PageHeader, Tag, ago } from '../ui';
import { intel, type IntelSettings } from './api';
import { useAct, useLoad } from './common';

const RES: Record<string, string> = { firecrawl_credits: 'Firecrawl credits', zernio_requests: 'Zernio requests', web_fetches: 'Direct web fetches', search_queries: 'Search queries' };
const STATUS_C: Record<string, string> = { queued: '#94a3b8', running: '#5fd8e8', succeeded: '#5be3a8', failed: '#ff7a8c', dead: '#ff4d5e', cancelled: '#a7b0bd' };

/** Usage limits, privacy switches and the durable job queue (leases, retries, dead letters). */
export function OpsView() {
  const s = useLoad(() => intel.settings(), []); const u = useLoad(() => intel.usage(), []); const [st, setSt] = useState(''); const jobs = useLoad(() => intel.jobs({ status: st || undefined }), [st]);
  const [d, setD] = useState<IntelSettings | null>(null); const { busy, run } = useAct();
  useEffect(() => { if (s.data) setD(s.data); }, [s.data]);
  const N = (k: keyof IntelSettings, label: string, hint?: string) => <Field label={label} hint={hint}><input type="number" min={0} value={Number(d![k])} onChange={(e) => setD({ ...d!, [k]: Number(e.target.value) })} /></Field>;
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Usage & Jobs" sub="Hard monthly limits are checked before any metered call is made. Background work runs on a durable queue that survives restarts." />
      <div className="grid4" style={{ marginBottom: 16 }}>{(u.data ?? []).map((r) => <div key={r.resource} className="stat"><span>{RES[r.resource] ?? r.resource}</span><b>{r.used.toLocaleString()}</b><small>{r.limit !== null ? `of ${r.limit.toLocaleString()} this month (${r.period})` : `this month (${r.period}), no cap`}</small></div>)}</div>
      <div className="grid2">
        <Card title="Limits & privacy">{!d ? <Loading /> : <>
          <div className="grid2">{N('firecrawlMonthlyCredits', 'Firecrawl credits / month', 'Stays under the free allowance by default')}{N('zernioMonthlyRequests', 'Zernio requests / month')}{N('webFetchesPerRun', 'Web pages per research run')}{N('searchQueriesPerRun', 'Search queries per run')}{N('maxPostsPerSync', 'Posts per account per sync')}{N('maxCommentsPerPost', 'Comments per post')}</div>
          <label className="hstack" style={{ marginTop: 10 }}><input type="checkbox" checked={d.allowCloudModelsForPrivateContent} onChange={(e) => setD({ ...d, allowCloudModelsForPrivateContent: e.target.checked })} /> Allow speech transcribed from uploads to become research facts (which the configured model may read). Off by default; each upload also needs its own “Allow cloud models” tick.</label>
          <label className="hstack" style={{ marginTop: 6 }}><input type="checkbox" checked={d.transcription === 'auto'} onChange={(e) => setD({ ...d, transcription: e.target.checked ? 'auto' : 'off' })} /> Transcribe uploaded media when a local engine is installed</label>
          <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn kind="primary" disabled={busy === 's'} onClick={() => run('s', () => intel.patchSettings({ ...d, weights: undefined } as never), 'Settings saved').then(() => { s.reload(); u.reload(); })}>Save</Btn></div></>}</Card>
        <Card title="Background jobs" right={<select className="sel" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Status"><option value="">All</option>{Object.keys(STATUS_C).map((k) => <option key={k}>{k}</option>)}</select>}>
          {!jobs.data ? <Loading /> : !jobs.data.length ? <p className="muted">No jobs.</p> : <table className="t"><thead><tr><th>Job</th><th>Status</th><th>Tries</th><th>Updated</th><th /></tr></thead><tbody>{jobs.data.slice(0, 60).map((j) => <tr key={j.id}><td><b>{j.kind}</b>{j.error && <div className="muted" style={{ fontSize: 11, maxWidth: 260 }}>{j.error.slice(0, 140)}</div>}</td><td><Tag color={STATUS_C[j.status]}>{j.status}</Tag></td><td>{j.attempts}/{j.maxAttempts}</td><td>{ago(j.updatedAt)}</td><td>{['queued', 'running'].includes(j.status) && <button className="linkbtn" onClick={() => run('c', () => intel.cancelJob(j.id), 'Cancel requested').then(jobs.reload)}>Cancel</button>}{['dead', 'failed', 'cancelled'].includes(j.status) && <button className="linkbtn" onClick={() => run('r', () => intel.retryJob(j.id), 'Re-queued').then(jobs.reload)}>Retry</button>}</td></tr>)}</tbody></table>}
        </Card>
      </div>
    </div></div>
  );
}
