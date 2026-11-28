import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { WorkflowDto } from '@foundry/shared';
import { api } from './api';
import { useStore, type Tab } from './store';
import { OfficeScene } from './office/OfficeScene';
import { STATUS_META } from './office/status';
import { Btn, Card, Empty, Field, Progress, ago, useTick } from './ui';
import { AgentPanel } from './panels/AgentPanel';
import { SetupWizard } from './panels/SetupWizard';
const WorkflowsView = lazy(() => import('./panels/WorkflowsView').then((m) => ({ default: m.WorkflowsView })));
const ApprovalsView = lazy(() => import('./panels/ApprovalsView').then((m) => ({ default: m.ApprovalsView })));
const ActivityView = lazy(() => import('./panels/ActivityView').then((m) => ({ default: m.ActivityView })));
const AnalyticsView = lazy(() => import('./panels/AnalyticsView').then((m) => ({ default: m.AnalyticsView })));
const MemoryView = lazy(() => import('./panels/MemoryView').then((m) => ({ default: m.MemoryView })));
const SettingsView = lazy(() => import('./panels/SettingsView').then((m) => ({ default: m.SettingsView })));
const HarnessLab = lazy(() => import('./panels/HarnessLab').then((m) => ({ default: m.HarnessLab })));
const TraceExplorer = lazy(() => import('./panels/TraceExplorer').then((m) => ({ default: m.TraceExplorer })));
const EvalLab = lazy(() => import('./panels/EvalLab').then((m) => ({ default: m.EvalLab })));
const ImprovementLab = lazy(() => import('./panels/ImprovementLab').then((m) => ({ default: m.ImprovementLab })));

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'office', label: 'Office', icon: '⌂' }, { id: 'workflows', label: 'Workflows', icon: '⛓' }, { id: 'approvals', label: 'Approvals', icon: '✓' }, { id: 'activity', label: 'Activity', icon: '≋' },
  { id: 'analytics', label: 'Analytics', icon: '▥' }, { id: 'memory', label: 'Memory', icon: '◈' },
  { id: 'harness', label: 'Harness', icon: '⌬' }, { id: 'traces', label: 'Traces', icon: '⌇' }, { id: 'evals', label: 'Evals', icon: '✔︎' }, { id: 'improve', label: 'Improve', icon: '↗' },
];

function activeWorkflow(workflows: Record<string, WorkflowDto>): WorkflowDto | undefined {
  const list = Object.values(workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.find((w) => ['planning', 'running', 'paused', 'needs_attention'].includes(w.status)) ?? list[0];
}

export function App() {
  const init = useStore((s) => s.init); const ready = useStore((s) => s.ready); const error = useStore((s) => s.error); const connected = useStore((s) => s.connected);
  const tab = useStore((s) => s.tab); const selected = useStore((s) => s.selectedAgent); const setupRequired = useStore((s) => s.setupRequired);
  const [wizard, setWizard] = useState(false); const [composer, setComposer] = useState(false);
  useEffect(() => { void init(); }, [init]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') useStore.getState().selectAgent(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  useEffect(() => { if (ready && setupRequired && !sessionStorage.getItem('foundry.setup.dismissed')) setWizard(true); }, [ready, setupRequired]);
  return (
    <div className="app">
      <div className="scene"><OfficeScene /></div>
      <TopBar onSetup={() => setWizard(true)} />
      {(!connected || error) && ready && <div className="netbanner banner bad">{error ?? 'Reconnecting to the Foundry runtime…'}</div>}
      {tab === 'office' && <OfficeOverlay onNew={() => setComposer(true)} onSetup={() => setWizard(true)} />}
      <Suspense fallback={null}>
        {tab === 'workflows' && <WorkflowsView onNew={() => setComposer(true)} />}{tab === 'approvals' && <ApprovalsView />}{tab === 'activity' && <ActivityView />}
        {tab === 'analytics' && <AnalyticsView />}{tab === 'memory' && <MemoryView />}{tab === 'harness' && <HarnessLab />}{tab === 'traces' && <TraceExplorer />}{tab === 'evals' && <EvalLab />}{tab === 'improve' && <ImprovementLab />}{tab === 'settings' && <SettingsView onSetup={() => setWizard(true)} />}
      </Suspense>
      {selected && <AgentPanel id={selected} />}
      <Toasts />
      {composer && <Composer onClose={() => setComposer(false)} onSetup={() => { setComposer(false); setWizard(true); }} />}
      {wizard && <SetupWizard onClose={() => { sessionStorage.setItem('foundry.setup.dismissed', '1'); setWizard(false); }} />}
    </div>
  );
}

function TopBar({ onSetup }: { onSetup: () => void }) {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length); const health = useStore((s) => s.health);
  const killed = useStore((s) => s.killed); const toast = useStore((s) => s.toast);
  const toggleKill = async () => { try { if (killed) { await api.release(); } else if (confirm('KILL SWITCH\n\nStop ALL workflows now, revoke every task grant, and block new work, model calls and tool use until you release it?')) { await api.kill('Engaged from the top bar'); } } catch (e) { toast({ kind: 'error', title: 'Kill switch failed', body: (e as Error).message }); } };
  const quality = useStore((s) => s.quality); const muted = useStore((s) => s.muted); const setupRequired = useStore((s) => s.setupRequired); const mode = useStore((s) => s.mode);
  const wf = useStore((s) => activeWorkflow(s.workflows));
  const status = setupRequired ? { cls: 'warn', text: 'Setup required' } : wf?.status === 'needs_attention' || pending ? { cls: 'warn', text: 'Needs your attention' } : { cls: '', text: 'All systems online' };
  return (
    <header className="topbar">
      <div className="brand"><svg viewBox="0 0 32 32" aria-hidden><path d="M16 1.5l3.9 10.1L30.5 15l-10.6 3.9L16 30.5l-3.9-11.6L1.5 15l10.6-3.9z" fill="#a78bfa" /></svg><div><b>Foundry</b><i>Autonomous work. Human control.</i></div></div>
      <nav className="nav" aria-label="Sections">
        {TABS.map((t) => <span key={t.id} style={{ display: 'contents' }}>{t.id === 'harness' && <i className="sep" />}<button className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} aria-current={tab === t.id} title={t.label}><span aria-hidden>{t.icon}</span><span className="lbl">{t.label}</span>{t.id === 'approvals' && pending > 0 && <span className="count">{pending}</span>}</button></span>)}
      </nav>
      <div className="spacer" />
      <button className={`killbtn${killed ? ' on' : ''}`} onClick={toggleKill} title={killed ? 'Kill switch ENGAGED — click to release' : 'Emergency stop: cancel everything and block all execution'} aria-label={killed ? 'Release kill switch' : 'Engage kill switch'}>⏻{killed ? ' KILLED' : ''}</button>
      {mode === 'test' && <div className="pill warn"><i className="led" />TEST MODE (mock model)</div>}
      <button className={`pill ${status.cls}`} onClick={setupRequired ? onSetup : undefined} style={{ cursor: setupRequired ? 'pointer' : 'default', color: 'inherit' }}><i className="led" />{status.text}{health ? <small style={{ marginLeft: 4 }}>· {health.models} model{health.models === 1 ? '' : 's'}</small> : null}</button>
      <button className={`iconbtn${muted ? '' : ' on'}`} title={muted ? 'Sound off — click to enable' : 'Sound on'} aria-label="Toggle sound" onClick={() => useStore.getState().setMuted(!muted)}>{muted ? '🔇' : '🔊'}</button>
      <button className={`iconbtn${tab === 'settings' ? ' on' : ''}`} title="Settings" aria-label="Settings" onClick={() => setTab('settings')}>⚙</button>
      <button className={`iconbtn${quality === 'low' ? ' on' : ''}`} title={`Graphics: ${quality === 'high' ? 'high (shadows, bloom)' : 'low-performance mode'} — click to switch`} aria-label="Toggle low-performance mode" onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')}>{quality === 'high' ? '✦' : '◇'}</button>
    </header>
  );
}

function OfficeOverlay({ onNew, onSetup }: { onNew: () => void; onSetup: () => void }) {
  useTick(5000);
  const wf = useStore((s) => activeWorkflow(s.workflows)); const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const presence = useStore((s) => s.presence);
  const selected = useStore((s) => s.selectedAgent); const setupRequired = useStore((s) => s.setupRequired); const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab); const selectWorkflow = useStore((s) => s.selectWorkflow);
  const live = wf && ['planning', 'running', 'paused', 'needs_attention'].includes(wf.status);
  const act = async (a: 'pause' | 'resume' | 'stop') => { if (!wf) return; try { if (a === 'stop' && !confirm('Stop this workflow? Running work is cancelled.')) return; await api.wfAction(wf.id, a); useStore.getState().refreshWorkflows(); } catch (e) { toast({ kind: 'error', title: `Could not ${a}`, body: (e as Error).message }); } };
  const stat = wf?.status === 'completed' ? { cls: '', text: 'Mission complete', sub: wf.summary?.slice(0, 80) } : wf?.status === 'failed' ? { cls: 'bad', text: 'Workflow failed', sub: wf.error ?? '' } : wf?.status === 'needs_attention' ? { cls: 'warn', text: 'Needs your decision', sub: wf.error ?? '' } : wf?.status === 'paused' ? { cls: 'warn', text: 'Paused', sub: '' } : live ? { cls: '', text: 'Campaign workflow on track', sub: '' } : null;
  const sorted = useMemo(() => order.map((id) => agents[id]).filter(Boolean), [order, agents]);
  return (
    <div className="overlay">
      <Card className="mission" title="🎯 Current mission" right={wf && <small>{ago(wf.createdAt)}</small>}>
        {wf ? (<>
          <div className="objective">{wf.title}</div>
          <Progress value={wf.progress} /><div className="row"><span>{wf.status.replace('_', ' ')} · {wf.tasks.filter((t) => t.status === 'done').length}/{wf.tasks.length} tasks</span><span className="pct">{Math.round(wf.progress * 100)}%</span></div>
          <div className="row"><span>{wf.tokensUsed.toLocaleString()} tokens</span><span>{wf.costUsd > 0 ? `$${wf.costUsd.toFixed(4)}` : 'cost n/a'}</span></div>
        </>) : <Empty>No mission yet.<br />Give your team an objective.</Empty>}
        {setupRequired && <div className="banner" style={{ marginTop: 10 }}><span>No AI model configured.</span><Btn small kind="primary" onClick={onSetup}>Set up</Btn></div>}
      </Card>
      <Card className="activity" title="Agent activity">
        <ul>{sorted.map((a) => { const p = presence[a.id]; const m = STATUS_META[p?.status ?? 'idle']; return (
          <li key={a.id} className={selected === a.id ? 'sel' : ''} onClick={() => useStore.getState().selectAgent(a.id, true)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && useStore.getState().selectAgent(a.id, true)}>
            <i style={{ width: 10, height: 10, borderRadius: '50%', background: m.color, boxShadow: `0 0 8px ${m.color}` }} /><span><span className="nm">{a.name}</span><span className="ct">{p?.caption ?? '—'}</span></span><time>{p ? ago(p.since) : ''}</time>
          </li>); })}</ul>
      </Card>
      <div className="dock">
        <Btn kind="primary" onClick={onNew} title="Give the team a new objective">▶ New mission</Btn>
        <Btn onClick={() => act(wf?.status === 'paused' ? 'resume' : 'pause')} disabled={!live} title={wf?.status === 'paused' ? 'Resume workflow' : 'Pause after current steps'}><span>{wf?.status === 'paused' ? '▶' : '❚❚'}</span>{wf?.status === 'paused' ? 'Resume' : 'Pause'}</Btn>
        <Btn onClick={() => act('stop')} disabled={!live} title="Stop and cancel the workflow"><span>■</span>Stop</Btn>
        <Btn onClick={() => { if (wf) selectWorkflow(wf.id); setTab('workflows'); }} disabled={!wf} title="View the plan and task graph"><span>◇</span>View plan</Btn>
      </div>
      <div className="camdock">
        {stat && <div className={`statuscard ${stat.cls}`}><span className="ok">{stat.cls === 'bad' ? '✕' : stat.cls === 'warn' ? '!' : '✓'}</span><span>{stat.text}{stat.sub ? <small style={{ display: 'block', fontWeight: 400 }}>{stat.sub}</small> : null}</span></div>}
        <div className="hstack"><Btn onClick={() => useStore.getState().resetCamera()} title="Reset camera">⟲ Reset view</Btn><Btn kind="ghost" onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))} title="Toggle name labels">Aa</Btn></div>
      </div>
    </div>
  );
}

function Composer({ onClose, onSetup }: { onClose: () => void; onSetup: () => void }) {
  const [text, setText] = useState(''); const [budget, setBudget] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const setupRequired = useStore((s) => s.setupRequired);
  const go = async () => {
    setBusy(true); setErr(null);
    try { const w = await api.createWorkflow(text.trim(), budget ? Number(budget) : null); useStore.setState((s) => ({ workflows: { ...s.workflows, [w.id]: w } })); onClose(); }
    catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  const examples = ['Research 50 AI startups, identify their founders, analyse their products, prepare personalized outreach emails, and organize the results into a report. Ask me before sending any email.', 'Plan and draft a launch campaign for our new product, including three creative concepts and social posts.'];
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal stack" role="dialog" aria-label="New mission">
        <div><h2>New mission</h2><div className="sub muted">Describe the outcome. Mira will plan it and assign the work. Anything externally visible (like sending email) will ask for your approval first.</div></div>
        <Field label="Objective"><textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="e.g. Research 50 AI startups, identify their founders, … Ask me before sending any email." /></Field>
        <div className="hstack">{examples.map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setText(x)}>Example {i + 1}</Btn>)}</div>
        <Field label="Token budget for this mission (optional)" hint="The workflow stops and asks you when the limit is reached."><input type="number" min={1000} step={1000} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="no limit" /></Field>
        {setupRequired && <div className="banner">No AI model is configured yet — agents can't think without one. <Btn small kind="primary" onClick={onSetup}>Configure</Btn></div>}
        {err && <div className="banner bad">{err.msg}{err.kind === 'no_model' && <Btn small onClick={onSetup}>Set up models</Btn>}</div>}
        <div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={go} disabled={busy || text.trim().length < 8}>{busy ? 'Starting…' : 'Start mission'}</Btn></div>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts); const dismiss = useStore((s) => s.dismissToast); const setTab = useStore((s) => s.setTab);
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`} onClick={() => { dismiss(t.id); if (t.title === 'Approval needed' || t.title === 'Needs your attention') setTab('approvals'); }}><span style={{ fontSize: 18 }}>{t.kind === 'success' ? '✅' : t.kind === 'error' ? '⛔' : t.kind === 'warn' ? '⚠️' : 'ℹ️'}</span><div><b>{t.title}</b>{t.body && <span>{t.body}</span>}</div></div>)}</div>;
}
