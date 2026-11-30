import { useEffect } from 'react';
import { useStore } from '../store';
import { STATUS_META } from '../office/status';
import { Portrait } from '../art';
import { Ring } from '../charts';
import { Empty, PageHeader, Status, ago } from '../ui';
import { AgentPanel } from './AgentPanel';

/** Agent Profiles: the roster of the real team, with the full deep-dive profile of the selected agent alongside. */
export function ProfilesView() {
  const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const presence = useStore((s) => s.presence); const selected = useStore((s) => s.selectedAgent);
  useEffect(() => { if (!useStore.getState().selectedAgent && order[0]) useStore.getState().selectAgent(order[0], false); }, [order]);
  const list = order.map((id) => agents[id]).filter(Boolean);
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Agent Profiles" sub="Your AI employees: what each one is doing now, how it is configured, and its full history. Everything here is read from the live backend." />
      {list.length === 0 ? <Empty art="workflow" title="No agents yet">Agents appear here as soon as the runtime has seeded the team.</Empty> : (
        <div className="split" style={{ gridTemplateColumns: '360px 1fr' }}>
          <div className="stack" role="list" aria-label="Agents">
            {list.map((a) => { const p = presence[a.id]; const m = STATUS_META[p?.status ?? 'idle']; return (
              <button key={a.id} role="listitem" className={`list-item${selected === a.id ? ' sel' : ''}`} onClick={() => useStore.getState().selectAgent(a.id, false)} style={{ ['--accent' as string]: a.appearance.accent, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Ring value={p?.status === 'idle' ? 0.12 : 0.85} size={64} color={m.color} stroke={4}><Portrait look={a.appearance} size={46} ring={false} /></Ring>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <b style={{ fontFamily: 'var(--font-head)', fontSize: 16 }}>{a.name}</b>
                  <span className="muted" style={{ fontSize: 12 }}>{a.title || a.role}</span>
                  <Status color={m.color} live={p?.status !== 'idle'}>{m.label}</Status>
                  <small className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p?.caption ?? '—'} · {p ? ago(p.since) : ''}</small>
                </span>
              </button>); })}
          </div>
          {selected && agents[selected] ? <AgentPanel id={selected} inline /> : <Empty art="activity" title="Select an agent" />}
        </div>
      )}
    </div></div>
  );
}
