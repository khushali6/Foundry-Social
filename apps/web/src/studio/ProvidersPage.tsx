import { useEffect, useState } from 'react';
import type { SettingsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Empty, KeyFigures, Loading, Status, Tag, ago, money } from '../ui';
import { Page, useAct, useLoad } from '../intel/common';
import { studio } from './api';
import { LocalAiCard } from '../xray/LocalAi';

type Job = keyof SettingsDto['jobModelDefaults'];
const TEXT_JOBS: { id: Job; label: string; who: string; uses: string }[] = [
  { id: 'research', label: 'Research & extraction', who: 'Noah', uses: 'Research stages, fact extraction, competitor identification' },
  { id: 'ideation', label: 'Ideation', who: 'Bobo', uses: 'Studio concepts, campaign concepts' },
  { id: 'scripting', label: 'Scripting', who: 'Mira', uses: 'Studio scripts, production drafts' },
  { id: 'critique', label: 'Critique', who: 'Ava', uses: 'Studio script review' },
  { id: 'strategy', label: 'Strategy & planning', who: 'Nia', uses: 'Opportunities, mission planning, failure diagnosis' },
  { id: 'chat', label: 'Chat', who: 'Everyone', uses: 'Talking to an agent in the office' },
  { id: 'vision', label: 'Vision QA', who: 'Ava', uses: 'Looks at generated images and video frames; only vision-capable models are used' },
];
const MEDIA_JOBS: { id: Job; label: string; kind: 'image' | 'video' | 'audio' }[] = [
  { id: 'image', label: 'Images', kind: 'image' }, { id: 'video', label: 'Video', kind: 'video' }, { id: 'audio', label: 'Voice-over', kind: 'audio' },
];
const BREAKER: Record<string, string> = { closed: 'var(--teal)', open: 'var(--red)', half_open: 'var(--amber)' };

export function ProvidersView() {
  const setTab = useStore((s) => s.setTab); const toast = useStore((s) => s.toast); const { busy, run } = useAct();
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const prov = useLoad(() => api.providers(), []);
  const media = useLoad(() => studio.mediaProviders(), []);
  const gw = useLoad(() => studio.gateway(), []);
  const calls = useLoad(() => studio.calls(60), []);
  const routes = useLoad(() => studio.routes(), []);
  const spend = useLoad(() => studio.spend(), []);
  const ollama = useLoad(() => studio.ollama(), []);
  useEffect(() => { api.settings().then(setSettings, (e: Error) => toast({ kind: 'error', title: 'Could not load settings', body: e.message })); }, [toast]);
  useEffect(() => { const t = setInterval(() => { gw.reload(); calls.reload(); }, 10_000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const models = prov.data?.models ?? []; const providers = prov.data?.providers ?? [];
  const provName = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  const setJob = (job: Job, value: string) => run(`job:${job}`, async () => { const s = await api.patchSettings({ jobModelDefaults: { ...(settings?.jobModelDefaults ?? {}), [job]: value || null } }); setSettings(s); return s; }, 'Default saved');
  const setVal = (k: 'monthlyBudgetUsd' | 'defaultProjectBudgetUsd' | 'cacheTtlHours' | 'visionRegenerations', v: number | null) => run(k, async () => { const s = await api.patchSettings({ [k]: v }); setSettings(s); spend.reload(); return s; }, 'Saved');
  const setNum = (k: 'providerConcurrency' | 'modelConcurrency' | 'retryBudgetPerMinute', v: number) => run(k, async () => { const s = await api.patchSettings({ [k]: v }); setSettings(s); return s; }, 'Saved');
  const workspaceDefault = models.find((m) => m.id === settings?.defaultModelConfigId);

  return (
    <Page title="AI models" sub="Free local AI first (Ollama on this computer). Paid services are optional; their keys are stored in Connections and are never shown here."
      right={<Btn onClick={() => setTab('env')}>Optional: paid services</Btn>}>
      <LocalAiCard />
      {prov.error && <Banner kind="bad">{prov.error}</Banner>}
      {!prov.loading && !models.length && <Banner kind="warn" action={<Btn small onClick={() => setTab('env')}>Use a paid key instead</Btn>}>No AI model yet. Brand X-Ray still works on built-in rules; Creative Studio projects (ideas, scripts, critique) need a model — the free local one above is enough.</Banner>}

      <Card title="Default model per job" right={workspaceDefault ? <small className="muted">Unset jobs use the workspace default: <b>{workspaceDefault.label || workspaceDefault.model}</b></small> : undefined}>
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>The job default is tried first; the agent's own model and the workspace default stay as fallbacks if it is unavailable or its circuit is open.</p>
        {!settings || prov.loading ? <Loading /> : <table className="beats"><thead><tr><th>Job</th><th>Used for</th><th style={{ minWidth: 220 }}>Model</th></tr></thead><tbody>
          {TEXT_JOBS.map((j) => <tr key={j.id}><td><b style={{ fontWeight: 600 }}>{j.label}</b><br /><small className="muted">{j.who}</small></td><td className="muted">{j.uses}</td>
            <td><select aria-label={`${j.label} model`} value={settings.jobModelDefaults[j.id] ?? ''} disabled={busy === `job:${j.id}` || !models.length} onChange={(e) => void setJob(j.id, e.target.value)}>
              <option value="">Workspace default</option><option value="auto">Auto — {j.id === 'vision' ? 'a vision-capable model' : ['research', 'chat'].includes(j.id) ? 'cheapest suitable' : 'best for this job'}</option>{models.map((m) => <option key={m.id} value={m.id}>{m.label || m.model} · {provName(m.providerId)}</option>)}</select></td></tr>)}
        </tbody></table>}
      </Card>

      <Card title="Auto routing and cache" right={<Btn small kind="ghost" onClick={() => void run('cache', () => studio.clearCache(), 'Cache cleared').then(() => routes.reload())} disabled={busy === 'cache'}>Clear cache</Btn>}>
        <div className="stack" style={{ gap: 10 }}>
          <small className="muted">“Auto” sends cheap work (the wide idea pass, hook drafts, research extraction, vision checks) to the cheapest configured model — a local Ollama model counts as free — and scripts, critique and planning to the strongest. Without benchmarks, list price is the proxy for strength. Repeated research, judging and vision checks with identical inputs are answered from a cache instead of paying again; creative writing is never cached.</small>
          {routes.data && <KeyFigures items={[{ label: 'Cached answers', value: routes.data.cache.entries }, { label: 'Cache hits', value: routes.data.cache.hits, note: 'calls not paid for' }]} />}
          {routes.data && Object.keys(routes.data.routes).length > 0 && <table className="beats"><thead><tr><th>Job</th><th>Last auto choice</th></tr></thead><tbody>{Object.entries(routes.data.routes).map(([k, v]) => <tr key={k}><td className="mono" style={{ fontSize: 12 }}>{k}</td><td>{v}</td></tr>)}</tbody></table>}
          {settings && <div className="grid3">
            <NumField label="Cache answers for (hours, 0 = off)" value={settings.cacheTtlHours} min={0} max={720} onSave={(v) => void setVal('cacheTtlHours', v)} />
            <NumField label="Vision re-generations per slot" value={settings.visionRegenerations} min={0} max={3} onSave={(v) => void setVal('visionRegenerations', v)} />
          </div>}
        </div>
      </Card>

      <Card title="Budget caps" right={spend.data ? <small className="muted">Since {new Date(spend.data.since).toLocaleDateString()}</small> : undefined}>
        {spend.loading && !spend.data ? <Loading /> : spend.data ? <div className="stack" style={{ gap: 10 }}>
          <KeyFigures items={[{ label: 'This month (est.)', value: money(spend.data.total) }, { label: 'Models', value: money(spend.data.model) }, { label: 'Media', value: money(spend.data.media) }, { label: 'Monthly cap', value: spend.data.monthlyCap ? money(spend.data.monthlyCap) : 'none' }]} />
          {settings && <div className="grid2">
            <CapField label="Monthly cap, USD" value={settings.monthlyBudgetUsd} onSave={(v) => void setVal('monthlyBudgetUsd', v)} />
            <CapField label="Default cap per project, USD" value={settings.defaultProjectBudgetUsd} onSave={(v) => void setVal('defaultProjectBudgetUsd', v)} />
          </div>}
          <small className="muted">Reaching a cap pauses the work and asks you in Approvals whether to raise it; nothing is lost. {spend.data.note}</small>
        </div> : <Banner kind="bad">{spend.error}</Banner>}
      </Card>

      <Card title="Local models (Ollama)" right={<Btn small kind="ghost" onClick={() => ollama.reload()}>Check again</Btn>}>
        {ollama.loading && !ollama.data ? <Loading /> : ollama.data ? <div className="stack" style={{ gap: 8 }}>
          <Status color={ollama.data.running ? 'var(--teal)' : 'var(--dim)'}>{ollama.data.running ? `Running at ${ollama.data.baseUrl}` : 'Not running'}</Status>
          {ollama.data.models.length > 0 && <div className="hstack" style={{ flexWrap: 'wrap', gap: 6 }}>{ollama.data.models.map((m) => <Tag key={m.name}>{m.name}{m.sizeGb ? ` · ${m.sizeGb} GB` : ''}</Tag>)}</div>}
          <small className="muted">{ollama.data.note} Local runs are free and private; they are slower and usually weaker than hosted models, so “Auto” only sends cheap jobs there.</small>
        </div> : null}
      </Card>

      <Card title="Media providers" right={<small className="muted">Used only after you approve a project's production plan</small>}>
        {media.loading && !media.data ? <Loading /> : <>
          <table className="beats"><thead><tr><th>Provider</th><th>Kind</th><th>Key</th><th>Status</th><th>Est. cost</th></tr></thead><tbody>
            {(media.data ?? []).map((m) => <tr key={m.id}><td><b style={{ fontWeight: 600 }}>{m.label}</b><br /><small className="muted">{m.note}</small></td><td><Tag>{m.kind}</Tag></td><td className="mono" style={{ fontSize: 12 }}>{m.envKey}</td>
              <td>{!m.enabled ? <Status color="var(--dim)">Not available</Status> : m.configured ? <Status color="var(--teal)">Ready</Status> : <Status color="var(--amber)">Missing key</Status>}</td><td>{m.estCostUsd}</td></tr>)}
          </tbody></table>
          {settings && <div className="grid3" style={{ marginTop: 14 }}>{MEDIA_JOBS.map((j) => {
            const opts = (media.data ?? []).filter((m) => m.kind === j.kind && m.enabled);
            return <label key={j.id} className="field"><span>Preferred for {j.label.toLowerCase()}</span>
              <select value={settings.jobModelDefaults[j.id] ?? ''} disabled={busy === `job:${j.id}`} onChange={(e) => void setJob(j.id, e.target.value)}>
                <option value="">Any configured provider</option>{opts.map((m) => <option key={m.id} value={m.id}>{m.label}{m.configured ? '' : ' (missing key)'}</option>)}</select>
              <small>Falls back to another configured provider of this kind.</small></label>;
          })}</div>}
        </>}
      </Card>

      <Card title="Gateway health" right={<Btn small kind="ghost" onClick={() => { gw.reload(); calls.reload(); }}>Refresh</Btn>}>
        {gw.loading && !gw.data ? <Loading /> : gw.data ? <div className="stack" style={{ gap: 14 }}>
          <KeyFigures items={[{ label: 'Calls sent', value: gw.data.counters.sent }, { label: 'Shared (deduplicated)', value: gw.data.counters.deduped, note: 'identical concurrent calls answered once' },
            { label: 'Blocked by open circuit', value: gw.data.counters.circuitRejected }, { label: 'Retry budget exhausted', value: gw.data.counters.retryBudgetExhausted }]} />
          {!gw.data.providers.length ? <small className="muted">No provider has been called since the runtime started.</small> :
            <table className="beats"><thead><tr><th>Provider</th><th>Circuit</th><th>In flight</th><th>Retries / min</th><th /></tr></thead><tbody>
              {gw.data.providers.map((p) => <tr key={p.providerId}>
                <td><b style={{ fontWeight: 600 }}>{provName(p.providerId)}</b>{p.models.filter((m) => m.state !== 'closed').map((m) => <div key={m.model}><small style={{ color: 'var(--amber)' }}>{m.model}: {m.state.replace('_', '-')}{m.reason ? ` — ${m.reason}` : ''}</small></div>)}</td>
                <td><Status color={BREAKER[p.breaker.state] ?? 'var(--dim)'}>{p.breaker.state.replace('_', '-')}</Status>{p.breaker.reason && <div><small className="muted">{p.breaker.reason}{p.breaker.openUntil ? ` · until ${new Date(p.breaker.openUntil).toLocaleTimeString()}` : ''}</small></div>}</td>
                <td>{p.active}/{p.max}{p.queued ? <small className="muted"> · {p.queued} queued</small> : null}</td><td>{p.retriesLastMinute}</td>
                <td>{(p.breaker.state !== 'closed' || p.models.some((m) => m.state !== 'closed')) && <Btn small onClick={() => void run(`reset:${p.providerId}`, () => studio.resetProvider(p.providerId), 'Circuit reset').then(() => gw.reload())} disabled={busy === `reset:${p.providerId}`}>Reset</Btn>}</td></tr>)}
            </tbody></table>}
          {settings && <div className="grid3">
            <NumField label="Concurrent calls per provider" value={settings.providerConcurrency} min={1} max={32} onSave={(v) => void setNum('providerConcurrency', v)} />
            <NumField label="Concurrent calls per model" value={settings.modelConcurrency} min={1} max={32} onSave={(v) => void setNum('modelConcurrency', v)} />
            <NumField label="Retries per provider per minute" value={settings.retryBudgetPerMinute} min={0} max={500} onSave={(v) => void setNum('retryBudgetPerMinute', v)} />
          </div>}
        </div> : <Banner kind="bad">{gw.error}</Banner>}
      </Card>

      <Card title="Recent model calls" flush>
        {calls.loading && !calls.data ? <Loading /> : !(calls.data ?? []).length ? <div style={{ padding: 16 }}><Empty compact title="No calls yet">Calls appear here with their request ID, attempt and outcome.</Empty></div> :
          <DataTable label="Recent model calls" rows={calls.data ?? []} rowKey={(r) => `${r.requestId}-${r.ts}-${r.attempt}`} pageSize={15} cols={[
            { key: 'ts', header: 'When', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{ago(r.ts)}</span> },
            { key: 'purpose', header: 'Purpose', render: (r) => r.purpose ?? '—' },
            { key: 'model', header: 'Model', render: (r) => <span>{r.model}<br /><small className="muted">{r.provider ?? ''}</small></span> },
            { key: 'status', header: 'Outcome', render: (r) => r.status === 'ok' ? <Tag color="#5fc9b8">ok</Tag> : <Tag color="#f07878">{r.errorKind ?? r.status}</Tag> },
            { key: 'attempt', header: 'Try', render: (r) => r.attempt ?? '—' },
            { key: 'latency', header: 'Latency', render: (r) => `${(r.latencyMs / 1000).toFixed(1)}s` },
            { key: 'tokens', header: 'Tokens', render: (r) => <span title={r.tokensReported ? 'Reported by the provider' : 'Estimated — the provider did not report usage'}>{(r.inputTokens + r.outputTokens).toLocaleString()}{r.tokensReported ? '' : '*'}</span> },
            { key: 'cost', header: 'Cost', render: (r) => money(r.costUsd) },
            { key: 'req', header: 'Request ID', render: (r) => <span className="mono" style={{ fontSize: 11.5 }}>{r.requestId ?? '—'}</span> },
          ]} />}
      </Card>
    </Page>
  );
}

function NumField({ label, value, min, max, onSave }: { label: string; value: number; min: number; max: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value)); useEffect(() => setV(String(value)), [value]);
  const n = Number(v); const ok = Number.isInteger(n) && n >= min && n <= max;
  return <label className="field"><span>{label}</span><div className="hstack" style={{ gap: 6 }}><input type="number" min={min} max={max} value={v} onChange={(e) => setV(e.target.value)} /><Btn small onClick={() => onSave(n)} disabled={!ok || n === value}>Save</Btn></div></label>;
}

function CapField({ label, value, onSave }: { label: string; value: number | null; onSave: (v: number | null) => void }) {
  const [v, setV] = useState(value === null ? '' : String(value)); useEffect(() => setV(value === null ? '' : String(value)), [value]);
  const n = v.trim() === '' ? null : Number(v); const ok = n === null || (Number.isFinite(n) && n > 0 && n <= 100_000);
  return <label className="field"><span>{label}</span><div className="hstack" style={{ gap: 6 }}><input type="number" min={0} step="1" value={v} placeholder="No cap" onChange={(e) => setV(e.target.value)} /><Btn small onClick={() => onSave(n)} disabled={!ok || n === value}>Save</Btn></div></label>;
}
