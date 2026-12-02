import { useEffect, useState } from 'react';
import { Btn, Card, DataTable, Field, KeyFigures, Loading, Tag, ago } from '../ui';
import { intel, type IntelSettings } from './api';
import { Page, useAct, useLoad } from './common';

const RES: Record<string, string> = { firecrawl_credits: 'Firecrawl credits', zernio_requests: 'Zernio requests', web_fetches: 'Direct web fetches', search_queries: 'Search queries' };
const STATUS_C: Record<string, string> = { queued: '#8a99ab', running: '#74c7e6', succeeded: '#5fc9b8', failed: '#e57f78', dead: '#e57f78', cancelled: '#8a99ab' };

/** Monthly metered usage against the hard limits that are checked before any metered call. */
export function UsagePanel() {
  const u = useLoad(() => intel.usage(), []);
  if (!u.data) return <Loading />;
  return <KeyFigures items={u.data.map((r) => ({ label: RES[r.resource] ?? r.resource, value: r.used.toLocaleString(), note: r.limit !== null ? `of ${r.limit.toLocaleString()} this month (${r.period})` : `this month (${r.period}), no cap` }))} />;
}

/** Limits and privacy switches. */
export function LimitsPanel() {
  const s = useLoad(() => intel.settings(), []); const { busy, run } = useAct(); const [d, setD] = useState<IntelSettings | null>(null);
  useEffect(() => { if (s.data) setD(s.data); }, [s.data]);
  const N = (k: keyof IntelSettings, label: string, hint?: string) => <Field label={label} hint={hint}><input type="number" min={0} value={Number(d![k])} onChange={(e) => setD({ ...d!, [k]: Number(e.target.value) })} /></Field>;
  return (
    <Card title="Limits and privacy" right={<Btn kind="primary" small disabled={busy === 's' || !d} onClick={() => d && void run('s', () => intel.patchSettings({ ...d, weights: undefined } as never), 'Settings saved').then(s.reload)}>Save</Btn>}>
      {!d ? <Loading /> : <div className="stack lg">
        <div className="row3">{N('firecrawlMonthlyCredits', 'Firecrawl credits per month', 'Stays under the free allowance by default')}{N('zernioMonthlyRequests', 'Zernio requests per month')}{N('webFetchesPerRun', 'Web pages per research run')}{N('searchQueriesPerRun', 'Search queries per run')}{N('maxPostsPerSync', 'Posts per account per sync')}{N('maxCommentsPerPost', 'Comments per post')}</div>
        <div className="stack sm">
          <label className="hstack" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" style={{ marginTop: 3 }} checked={d.allowCloudModelsForPrivateContent} onChange={(e) => setD({ ...d, allowCloudModelsForPrivateContent: e.target.checked })} /><span>Allow speech transcribed from uploads to become research facts, which the configured model may read. Off by default; each upload also needs its own “Allow cloud models” tick.</span></label>
          <label className="hstack" style={{ flexWrap: 'nowrap' }}><input type="checkbox" checked={d.transcription === 'auto'} onChange={(e) => setD({ ...d, transcription: e.target.checked ? 'auto' : 'off' })} /><span>Transcribe uploaded media when a local engine is installed</span></label></div></div>}
    </Card>
  );
}

/** Durable background job queue with leases, retries and dead letters. */
export function JobsPanel() {
  const [st, setSt] = useState(''); const jobs = useLoad(() => intel.jobs({ status: st || undefined }), [st]); const { run } = useAct();
  return (
    <Card title="Background jobs" right={<select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Job status" style={{ width: 'auto' }}><option value="">All statuses</option>{Object.keys(STATUS_C).map((k) => <option key={k}>{k}</option>)}</select>}>
      {!jobs.data ? <Loading /> : <DataTable label="Background jobs" rows={jobs.data} rowKey={(j) => j.id} pageSize={10} empty={<span className="muted">No jobs.</span>} cols={[
        { key: 'j', header: 'Job', render: (j) => <div><b style={{ fontWeight: 600 }}>{j.kind}</b>{j.error && <div className="dim" style={{ fontSize: 12, maxWidth: 360 }}>{j.error.slice(0, 140)}</div>}</div> },
        { key: 's', header: 'Status', render: (j) => <Tag color={STATUS_C[j.status]}>{j.status}</Tag> }, { key: 't', header: 'Tries', num: true, render: (j) => `${j.attempts}/${j.maxAttempts}` }, { key: 'u', header: 'Updated', render: (j) => ago(j.updatedAt) },
        { key: 'a', header: '', render: (j) => <>{['queued', 'running'].includes(j.status) && <button className="linkbtn" onClick={() => void run('c', () => intel.cancelJob(j.id), 'Cancel requested').then(jobs.reload)}>Cancel</button>}{['dead', 'failed', 'cancelled'].includes(j.status) && <button className="linkbtn" onClick={() => void run('r', () => intel.retryJob(j.id), 'Re-queued').then(jobs.reload)}>Retry</button>}</> }]} />}
    </Card>
  );
}

export function OpsView() {
  return (
    <Page title="Usage and jobs" sub="Hard monthly limits are checked before any metered call is made. Background work runs on a durable queue that survives restarts.">
      <div className="stack lg"><UsagePanel /><LimitsPanel /><JobsPanel /></div>
    </Page>
  );
}
