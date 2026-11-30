import { useEffect } from 'react';
import type { AnalyticsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Portrait } from '../art';
import { AreaChart, BarList, Donut, Ring, Sparkline, PALETTE } from '../charts';
import { Card, Empty, Loading, PageHeader, StateBox, Btn, dur, money, useAsync } from '../ui';

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function AnalyticsView() {
  const { data: a, error, reload } = useAsync<AnalyticsDto>(() => api.analytics(), []); const agents = useStore((s) => s.agents);
  useEffect(() => { const t = setInterval(reload, 4000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return <div className="view"><div className="view-inner">{error ? <StateBox kind="failure" title="Could not load analytics" action={<Btn onClick={reload}>Retry</Btn>}>{error}</StateBox> : <Loading label="Loading analytics…" />}</div></div>;
  const u = a.usage; const tok = u.totals.inputTokens + u.totals.outputTokens; const nm = (id: string) => agents[id]?.name ?? id; const priced = u.totals.costUsd > 0;
  const series = [...u.recent].reverse().map((r) => r.inputTokens + r.outputTokens);
  const stat = (label: string, value: string, sub: string, tone?: string, spark?: number[]) => (
    <div className="stat"><span>{label}</span><b style={tone ? { color: tone } : undefined}>{value}</b><div className="hstack" style={{ justifyContent: 'space-between' }}><small>{sub}</small>{spark && spark.length > 1 && <Sparkline points={spark} color={tone ?? '#4fd8e8'} />}</div></div>
  );
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Analytics" sub="Computed from persisted task, usage and recovery records. Token counts come from provider responses; when a provider doesn't report usage the figure is an estimate and is flagged in Activity." />
      <div className="grid4">
        {stat('Success rate', a.tasks.done + a.tasks.failed ? pct(a.tasks.successRate) : '—', `${a.tasks.failed} failed · ${a.tasks.done} done`, '#2ee6a6')}
        {stat('Avg task time', a.tasks.avgDurationMs ? dur(a.tasks.avgDurationMs) : '—', `${a.workflows.completed} workflows completed`)}
        {stat('Tokens used', tok.toLocaleString(), `${u.totals.inputTokens.toLocaleString()} in · ${u.totals.outputTokens.toLocaleString()} out`, '#ffb36b', series)}
        {stat('Estimated cost', priced ? money(u.totals.costUsd) : 'n/a', priced ? 'from the prices you set per model' : 'set model prices in Settings → Models', '#ffb84d')}
      </div>
      <div className="grid2" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
        <Card title="Token usage · recent model calls" right={<small className="mono">{u.totals.calls} calls · {u.totals.failedCalls} failed · {u.totals.rateLimited} rate-limited</small>}>
          {series.length < 2 ? <Empty art="chart" compact>Not enough calls yet to draw a trend.</Empty> : <AreaChart points={series} height={190} fmt={(n) => n.toLocaleString()} labels={['older', 'latest']} />}
        </Card>
        <Card title="Task outcomes">
          <Donut parts={[{ label: 'Done', value: a.tasks.done, color: '#2ee6a6' }, { label: 'Running', value: a.tasks.running, color: '#4fd8e8' }, { label: 'Failed', value: a.tasks.failed, color: '#ff5c7a' }, { label: 'Other', value: Math.max(0, a.tasks.total - a.tasks.done - a.tasks.running - a.tasks.failed), color: '#6c709b' }]} center={<div><b style={{ fontFamily: 'var(--font-head)', fontSize: 26 }}>{a.tasks.total}</b><small style={{ display: 'block' }}>tasks</small></div>} />
        </Card>
      </div>
      <Card title="Agent performance" right={<small>ring = share of finished tasks that succeeded</small>}>
        {a.agents.length === 0 ? <Empty art="chart" compact>No agent has finished a task yet.</Empty> : (
          <div className="hstack" style={{ justifyContent: 'space-around', gap: 18 }}>{a.agents.map((x, i) => { const ag = agents[x.agentId]; const fin = x.done + x.failed; const v = fin ? x.done / fin : 0; return (
            <div key={x.agentId} className="ring-stat"><Ring value={v} size={76} stroke={5} color={PALETTE[i % PALETTE.length]} label={`${nm(x.agentId)} ${fin ? pct(v) : 'no finished tasks'}`}>{ag ? <Portrait look={ag.appearance} size={52} ring={false} /> : null}</Ring><b>{nm(x.agentId)}</b><span className="mono" style={{ color: 'var(--muted)' }}>{fin ? pct(v) : '—'} · {x.done}/{fin}</span></div>); })}</div>)}
      </Card>
      <div className="grid2">
        <Card title="Tasks done per agent"><BarList rows={a.agents.map((x) => ({ label: nm(x.agentId), value: x.done, sub: `${x.failed} failed`, color: agents[x.agentId]?.appearance.accent }))} /></Card>
        <Card title="Agent utilization (busy time / elapsed)"><BarList rows={a.agents.map((x) => ({ label: nm(x.agentId), value: x.utilization, sub: dur(x.busyMs), color: agents[x.agentId]?.appearance.accent }))} fmt={pct} /></Card>
        <Card title="Token usage by agent"><BarList rows={u.byAgent.map((x) => ({ label: nm(x.agentId), value: x.tokens, sub: `${x.calls} calls`, color: agents[x.agentId]?.appearance.accent }))} fmt={(n) => n.toLocaleString()} /></Card>
        <Card title="Usage by model">{u.byModel.length === 0 ? <Empty art="chart" compact>No model calls yet.</Empty> : <BarList rows={u.byModel.map((x) => ({ label: x.model, value: x.tokens, sub: `${x.calls} calls · ${x.failed} failed · ${money(x.costUsd)}` }))} fmt={(n) => n.toLocaleString()} />}</Card>
        <Card title="Recovery by strategy" right={<small className="mono">{a.recovery.succeeded} ok · {a.recovery.failed} failed · {a.recovery.escalated} escalated</small>}>{Object.keys(a.recovery.byStrategy).length === 0 ? <Empty art="approval" compact>No recovery actions were needed.</Empty> : <BarList rows={Object.entries(a.recovery.byStrategy).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: v }))} color="#ffb84d" />}</Card>
        <Card title="Recent model calls">{u.recent.length === 0 ? <Empty art="chart" compact>No calls yet.</Empty> : <table className="t"><tbody>{u.recent.slice(0, 8).map((r, i) => <tr key={i}><td>{r.agentId ? nm(r.agentId) : 'system'}</td><td className="mono">{r.model}</td><td className="mono">{(r.inputTokens + r.outputTokens).toLocaleString()}</td><td style={{ color: r.status === 'ok' ? 'var(--good)' : 'var(--bad)' }}>{r.status === 'ok' ? 'ok' : r.errorKind}</td></tr>)}</tbody></table>}</Card>
      </div>
    </div></div>
  );
}
