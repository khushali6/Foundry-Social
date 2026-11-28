import { useEffect } from 'react';
import type { AnalyticsDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Card, Empty, dur, money, useAsync } from '../ui';

const PALETTE = ['#a78bfa', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#60a5fa', '#fb923c', '#c084fc'];
const pct = (n: number) => `${Math.round(n * 100)}%`;

function Bars({ rows, fmt, color }: { rows: { label: string; value: number; sub?: string; color?: string }[]; fmt: (n: number) => string; color?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1e-9);
  if (!rows.length) return <Empty>No data yet.</Empty>;
  return <div>{rows.map((r, i) => <div key={r.label} className="barrow"><span title={r.label} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span><div className="bar"><i style={{ width: `${(r.value / max) * 100}%`, background: r.color ?? color ?? PALETTE[i % PALETTE.length] }} /></div><span style={{ textAlign: 'right' }} title={r.sub}>{fmt(r.value)}</span></div>)}</div>;
}

export function AnalyticsView() {
  const { data: a, reload } = useAsync<AnalyticsDto>(() => api.analytics(), []); const agents = useStore((s) => s.agents);
  useEffect(() => { const t = setInterval(reload, 4000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return <div className="view"><div className="view-inner"><Empty>Loading analytics…</Empty></div></div>;
  const u = a.usage; const tok = u.totals.inputTokens + u.totals.outputTokens; const nm = (id: string) => agents[id]?.name ?? id;
  const priced = u.totals.costUsd > 0;
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Analytics</h2><div className="sub">Computed from the persisted task, usage and recovery records. Token counts come from provider responses; when a provider doesn't report usage the figure is an estimate and is flagged as such in Activity.</div></div>
      <div className="grid4">
        <div className="stat"><span>Tasks completed</span><b>{a.tasks.done}</b><small>of {a.tasks.total} total · {a.tasks.running} in progress</small></div>
        <div className="stat"><span>Success rate</span><b style={{ color: 'var(--good)' }}>{a.tasks.done + a.tasks.failed ? pct(a.tasks.successRate) : '—'}</b><small>{a.tasks.failed} failed · failure rate {pct(a.tasks.failureRate)}</small></div>
        <div className="stat"><span>Avg task time</span><b>{a.tasks.avgDurationMs ? dur(a.tasks.avgDurationMs) : '—'}</b><small>{a.workflows.completed} workflows completed · {a.workflows.failed} failed</small></div>
        <div className="stat"><span>Estimated API cost</span><b>{priced ? money(u.totals.costUsd) : 'n/a'}</b><small>{priced ? 'from the prices you set per model' : 'set model prices in Settings → Models'}</small></div>
        <div className="stat"><span>Model calls</span><b>{u.totals.calls}</b><small>{u.totals.failedCalls} failed · {u.totals.rateLimited} rate-limited</small></div>
        <div className="stat"><span>Tokens</span><b>{tok.toLocaleString()}</b><small>{u.totals.inputTokens.toLocaleString()} in · {u.totals.outputTokens.toLocaleString()} out</small></div>
        <div className="stat"><span>Recovery actions</span><b>{a.recovery.total}</b><small>{a.recovery.succeeded} succeeded · {a.recovery.failed} failed · {a.recovery.escalated} escalated</small></div>
        <div className="stat"><span>Workflows</span><b>{a.workflows.total}</b><small>{a.workflows.running} active</small></div>
      </div>
      <div className="grid2">
        <Card title="Tasks per agent (done)"><Bars rows={a.agents.map((x) => ({ label: nm(x.agentId), value: x.done, sub: `${x.failed} failed`, color: agents[x.agentId]?.appearance.accent }))} fmt={(n) => String(n)} /></Card>
        <Card title="Agent utilization (busy time / elapsed)"><Bars rows={a.agents.map((x) => ({ label: nm(x.agentId), value: x.utilization, sub: dur(x.busyMs), color: agents[x.agentId]?.appearance.accent }))} fmt={pct} /></Card>
        <Card title="Token usage by agent"><Bars rows={u.byAgent.map((x) => ({ label: nm(x.agentId), value: x.tokens, sub: `${x.calls} calls`, color: agents[x.agentId]?.appearance.accent }))} fmt={(n) => n.toLocaleString()} /></Card>
        <Card title="Usage by model"><Bars rows={u.byModel.map((x) => ({ label: x.model, value: x.tokens, sub: `${x.calls} calls · ${x.failed} failed · ${money(x.costUsd)}` }))} fmt={(n) => n.toLocaleString()} /></Card>
        <Card title="Recovery by strategy"><Bars rows={Object.entries(a.recovery.byStrategy).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: v }))} fmt={(n) => String(n)} color="#fbbf24" /></Card>
        <Card title="Recent model calls">{u.recent.length === 0 ? <Empty>No calls yet.</Empty> : <table className="t"><tbody>{u.recent.slice(0, 8).map((r, i) => <tr key={i}><td>{r.agentId ? nm(r.agentId) : 'system'}</td><td className="mono">{r.model}</td><td>{(r.inputTokens + r.outputTokens).toLocaleString()}</td><td style={{ color: r.status === 'ok' ? 'var(--good)' : 'var(--bad)' }}>{r.status === 'ok' ? 'ok' : r.errorKind}</td></tr>)}</tbody></table>}</Card>
      </div>
    </div></div>
  );
}
