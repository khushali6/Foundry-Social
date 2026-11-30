import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { WorkflowDto } from '@foundry/shared';
import { api } from './api';
import { useStore, type Tab } from './store';
import { OfficeScene } from './office/OfficeScene';
import { STATUS_META } from './office/status';
import { Btn, Field, Progress, useTick } from './ui';
import { Icon } from './office/icons';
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
const EnvView = lazy(() => import('./panels/EnvView').then((m) => ({ default: m.EnvView })));
const ImprovementLab = lazy(() => import('./panels/ImprovementLab').then((m) => ({ default: m.ImprovementLab })));

const MAIN_TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'office', label: 'Office', icon: 'home' }, { id: 'workflows', label: 'Workflows', icon: 'flow' }, { id: 'approvals', label: 'Approvals', icon: 'check' }, { id: 'activity', label: 'Activity', icon: 'pulse' },
  { id: 'analytics', label: 'Analytics', icon: 'bars' }, { id: 'memory', label: 'Memory', icon: 'mem' },
];
const MORE_TABS: { id: Tab; label: string }[] = [{ id: 'harness', label: 'Harness' }, { id: 'traces', label: 'Traces' }, { id: 'evals', label: 'Evals' }, { id: 'improve', label: 'Improve' }];

const NavIco = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'home' && <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></>}
    {k === 'flow' && <><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="15" y="15" width="6" height="6" rx="1" /><path d="M9 6h4a2 2 0 012 2v7M15 6h6M3 15h6M3 19h6" /></>}
    {k === 'check' && <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>}
    {k === 'pulse' && <path d="M3 12h4l3-8 4 16 3-8h4" />}
    {k === 'bars' && <><path d="M5 20V10M12 20V4M19 20v-8" /></>}
    {k === 'mem' && <><path d="M5 4h11l3 3v13H5z" /><path d="M8 11h8M8 15h6" /></>}
    {k === 'key' && <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></>}
    {k === 'gear' && <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></>}
    {k === 'more' && <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>}
  </svg>
);
const shortAgo = (iso: string | null | undefined) => { if (!iso) return ''; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`; };

function activeWorkflow(workflows: Record<string, WorkflowDto>): WorkflowDto | undefined {
  const list = Object.values(workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.find((w) => ['planning', 'running', 'paused', 'needs_attention'].includes(w.status)) ?? list[0];
}

export function App() {
  const init = useStore((s) => s.init); const ready = useStore((s) => s.ready); const error = useStore((s) => s.error); const connected = useStore((s) => s.connected);
  const tab = useStore((s) => s.tab); const selected = useStore((s) => s.selectedAgent); const setupRequired = useStore((s) => s.setupRequired);
  const [wizard, setWizard] = useState(false); const [composer, setComposer] = useState(false);
  useEffect(() => { void init(); }, [init]);
  const composeRequest = useStore((s) => s.composeRequest);
  useEffect(() => { if (composeRequest > 0) setComposer(true); }, [composeRequest]);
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
        {tab === 'analytics' && <AnalyticsView />}{tab === 'memory' && <MemoryView />}{tab === 'harness' && <HarnessLab />}{tab === 'traces' && <TraceExplorer />}{tab === 'evals' && <EvalLab />}{tab === 'improve' && <ImprovementLab />}{tab === 'env' && <EnvView />}{tab === 'settings' && <SettingsView onSetup={() => setWizard(true)} />}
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
  const killed = useStore((s) => s.killed); const toast = useStore((s) => s.toast); const [more, setMore] = useState(false);
  const toggleKill = async () => { try { if (killed) { await api.release(); } else if (confirm('KILL SWITCH\n\nStop ALL workflows now, revoke every task grant, and block new work, model calls and tool use until you release it?')) { await api.kill('Engaged from the top bar'); } } catch (e) { toast({ kind: 'error', title: 'Kill switch failed', body: (e as Error).message }); } };
  const muted = useStore((s) => s.muted); const setupRequired = useStore((s) => s.setupRequired); const mode = useStore((s) => s.mode);
  const wf = useStore((s) => activeWorkflow(s.workflows));
  useEffect(() => { if (!more) return; const f = () => setMore(false); window.addEventListener('pointerdown', f); return () => window.removeEventListener('pointerdown', f); }, [more]);
  const status = setupRequired ? { cls: 'warn', text: 'Setup required' } : wf?.status === 'needs_attention' || pending ? { cls: 'warn', text: 'Needs your attention' } : { cls: '', text: 'All Systems Online' };
  const inMore = MORE_TABS.find((t) => t.id === tab);
  return (
    <header className="topbar">
      <div className="brand" title="Autonomous work. Human control."><svg viewBox="0 0 32 32" aria-hidden><path d="M16 1.5c.9 7.2 3.7 11.9 14.5 14.5-10.8 2.6-13.6 7.3-14.5 14.5C15.1 23.3 12.3 18.6 1.5 16 12.3 13.4 15.1 8.7 16 1.5z" fill="url(#sg)" /><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c4b5fd" /><stop offset="1" stopColor="#6366f1" /></linearGradient></defs></svg><b>Foundry<br />Social</b></div>
      <nav className="nav" aria-label="Sections">
        {MAIN_TABS.map((t) => <button key={t.id} className={`${tab === t.id ? 'on' : ''}${['approvals', 'activity'].includes(t.id) ? ' minor' : ''}`} onClick={() => setTab(t.id)} aria-current={tab === t.id} title={t.label}><NavIco k={t.icon} /><span className="lbl">{t.label}</span>{t.id === 'approvals' && pending > 0 && <span className="count">{pending}</span>}</button>)}
        <div className="morewrap" onPointerDown={(e) => e.stopPropagation()}>
          <button className={`${inMore ? 'on' : ''} minor`} onClick={() => setMore((v) => !v)} aria-haspopup="menu" aria-expanded={more} title="Harness, traces, evaluations, improvement"><NavIco k="more" /><span className="lbl">{inMore ? inMore.label : 'More'}</span></button>
          {more && <div className="moremenu" role="menu">{MORE_TABS.map((t) => <button key={t.id} role="menuitem" className={tab === t.id ? 'on' : ''} onClick={() => { setTab(t.id); setMore(false); }}>{t.label}</button>)}</div>}
        </div>
        <button className={`${tab === 'env' ? 'on' : ''} minor`} onClick={() => setTab('env')} aria-current={tab === 'env'} title="API keys & environment"><NavIco k="key" /><span className="lbl">Env</span></button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')} aria-current={tab === 'settings'} title="Settings"><NavIco k="gear" /><span className="lbl">Settings</span></button>
      </nav>
      <div className="spacer" />
      <button className={`killbtn${killed ? ' on' : ''}`} onClick={toggleKill} title={killed ? 'Kill switch ENGAGED — click to release' : 'Emergency stop: cancel everything and block all execution'} aria-label={killed ? 'Release kill switch' : 'Engage kill switch'}>⏻{killed ? ' KILLED' : ''}</button>
      {mode === 'test' && <div className="pill warn"><i className="led" />TEST MODE</div>}
      <button className={`pill ${status.cls}`} onClick={setupRequired ? () => setTab('env') : undefined} style={{ cursor: setupRequired ? 'pointer' : 'default', color: 'inherit' }} title={health ? `${health.models} model${health.models === 1 ? '' : 's'} configured` : undefined}><i className="led" />{status.text}</button>
      <button className={`iconbtn${muted ? '' : ' on'}`} title={muted ? 'Sound off — click to enable' : 'Sound on'} aria-label="Toggle sound" onClick={() => useStore.getState().setMuted(!muted)}>{muted ? '🔇' : '🔊'}</button>
      <button className="avatar" title="Owner — open Settings" aria-label="Owner settings" onClick={() => setTab('settings')}><svg viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" fill="#4c3d8f" /><rect x="8" y="9" width="16" height="15" rx="3" fill="#f2c9a5" /><rect x="7" y="6" width="18" height="7" rx="3" fill="#2a1a22" /><rect x="7" y="9" width="3" height="7" fill="#2a1a22" /><rect x="22" y="9" width="3" height="7" fill="#2a1a22" /><rect x="11" y="15" width="3" height="4" fill="#1c1430" /><rect x="18" y="15" width="3" height="4" fill="#1c1430" /><rect x="14" y="21" width="4" height="1.5" fill="#8a3a4a" /><rect x="5" y="26" width="22" height="6" rx="3" fill="#7c5cd6" /></svg></button>
    </header>
  );
}

function OfficeOverlay({ onNew, onSetup }: { onNew: () => void; onSetup: () => void }) {
  useTick(5000);
  const wf = useStore((s) => activeWorkflow(s.workflows)); const workflows = useStore((s) => s.workflows); const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const presence = useStore((s) => s.presence);
  const selected = useStore((s) => s.selectedAgent); const setupRequired = useStore((s) => s.setupRequired); const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab); const selectWorkflow = useStore((s) => s.selectWorkflow);
  const pixel = useStore((s) => s.pixel); const quality = useStore((s) => s.quality); const [missionOpen, setMissionOpen] = useState(true); const [actOpen, setActOpen] = useState(true);
  const live = wf && ['planning', 'running', 'paused', 'needs_attention'].includes(wf.status);
  const paused = Object.values(workflows).filter((w) => w.status === 'paused');
  const act = async (a: 'pause' | 'resume' | 'stop') => { if (!wf) return; try { if (a === 'stop' && !confirm('Stop this workflow? Running work is cancelled.')) return; await api.wfAction(wf.id, a); useStore.getState().refreshWorkflows(); } catch (e) { toast({ kind: 'error', title: `Could not ${a}`, body: (e as Error).message }); } };
  const runAll = async () => { if (!paused.length) return onNew(); try { await Promise.all(paused.map((w) => api.wfAction(w.id, 'resume'))); useStore.getState().refreshWorkflows(); } catch (e) { toast({ kind: 'error', title: 'Could not resume', body: (e as Error).message }); } };
  const failedTasks = wf ? wf.tasks.filter((t) => t.status === 'failed').length : 0;
  const shortTitle = wf ? wf.title.replace(/\s*\(demo\)\s*$/i, '') : '';
  const stat = !wf ? null : wf.status === 'completed' ? { cls: '', text: `${shortTitle} complete!` } : wf.status === 'failed' ? { cls: 'bad', text: `${shortTitle} failed` } : wf.status === 'needs_attention' ? { cls: 'warn', text: `${shortTitle} needs your decision` } : wf.status === 'paused' ? { cls: 'warn', text: `${shortTitle} is paused` } : live ? (failedTasks ? { cls: 'warn', text: `${shortTitle} has ${failedTasks} failed task${failedTasks > 1 ? 's' : ''}` } : { cls: '', text: `${shortTitle} workflow on track!` }) : null;
  const sorted = useMemo(() => order.map((id) => agents[id]).filter(Boolean), [order, agents]);
  return (
    <div className="overlay">
      <section className="mission">
        <button className="mission-h" onClick={() => setMissionOpen((v) => !v)} aria-expanded={missionOpen}><span className="mi-ico"><Icon.target /></span><span>Current Mission</span><span className={`chev${missionOpen ? ' open' : ''}`}>⌄</span></button>
        {wf ? (<>
          <div className="objective">{wf.title}</div>
          <div className="mission-bar"><Progress value={wf.progress} /><span className="pct">{Math.round(wf.progress * 100)}%</span></div>
          {missionOpen && <div className="mission-meta"><span>{wf.status.replace('_', ' ')} · {wf.tasks.filter((t) => t.status === 'done').length}/{wf.tasks.length} tasks</span><span>{wf.tokensUsed.toLocaleString()} tokens · {wf.costUsd > 0 ? `$${wf.costUsd.toFixed(4)}` : 'cost n/a'}</span></div>}
        </>) : <div className="mission-empty">No mission yet. Give your team an objective.</div>}
        {setupRequired && <div className="banner" style={{ marginTop: 10 }}><span>No AI model configured.</span><Btn small kind="primary" onClick={() => setTab('env')}>Add keys</Btn></div>}
      </section>
      <section className="activity">
        <button className="mission-h" onClick={() => setActOpen((v) => !v)} aria-expanded={actOpen}><span className="act-title">Agent Activity</span><span className={`chev${actOpen ? ' open' : ''}`}>⌄</span></button>
        {actOpen && <ul>{sorted.map((a) => { const p = presence[a.id]; const m = STATUS_META[p?.status ?? 'idle']; return (
          <li key={a.id} className={selected === a.id ? 'sel' : ''} onClick={() => useStore.getState().selectAgent(a.id, true)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && useStore.getState().selectAgent(a.id, true)} title={`${m.label} — ${p?.caption ?? ''}`}>
            <i className="adot" style={{ background: m.color, boxShadow: `0 0 8px ${m.color}` }} /><span className="line"><b>{a.name}</b> {p?.caption ?? '—'}</span><time>{p ? shortAgo(p.since) : ''}</time>
          </li>); })}</ul>}
      </section>
      <div className="dock">
        <button className="runall" onClick={runAll} title={paused.length ? `Resume ${paused.length} paused workflow${paused.length > 1 ? 's' : ''}` : 'Give the team a new objective'}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>{paused.length ? 'Run All' : 'New mission'}</button>
        <button className="dk" onClick={() => act(wf?.status === 'paused' ? 'resume' : 'pause')} disabled={!live} title={wf?.status === 'paused' ? 'Resume workflow' : 'Pause after current steps'}><span><Icon.pause /></span>{wf?.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <button className="dk" onClick={() => act('stop')} disabled={!live} title="Stop and cancel the workflow"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="4" y="4" width="16" height="16" rx="3" /><rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" /></svg></span>Stop</button>
        <button className="dk" onClick={() => { if (wf) selectWorkflow(wf.id); setTab('workflows'); }} disabled={!wf} title="View the plan and task graph"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M12 3l9 9-9 9-9-9z" /><circle cx="12" cy="12" r="1.8" fill="currentColor" /></svg></span>View Plan</button>
      </div>
      <div className="camdock">
        <div className="hstack camtools">
          <Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1 / 1.25)} title="Zoom out">−</Btn><Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1.25)} title="Zoom in">+</Btn>
          <Btn kind="ghost" onClick={() => useStore.getState().resetCamera()} title="Reset view">⟲</Btn>
          <Btn kind="ghost" onClick={() => useStore.getState().setPixel(pixel === 'chunky' ? 'fine' : pixel === 'fine' ? 'smooth' : 'chunky')} title={`Rendering: ${pixel} — click to change (chunky → fine → smooth)`}>{pixel === 'chunky' ? '▦ Chunky' : pixel === 'fine' ? '▫ Fine' : '◌ Smooth'}</Btn>
          <Btn kind="ghost" onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')} title={`Effects: ${quality === 'high' ? 'shadows + bloom' : 'off (low-performance)'} — click to switch`}>{quality === 'high' ? '✦' : '◇'}</Btn>
          <Btn kind="ghost" onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))} title="Toggle name labels">Aa</Btn>
        </div>
        {stat && <div className={`statuscard ${stat.cls}`}><span className="ok">{stat.cls === 'bad' ? '✕' : stat.cls === 'warn' ? '!' : '✓'}</span><span className="st-text">{stat.text}</span><svg className="st-chart" viewBox="0 0 24 24" width="22" height="22" aria-hidden><rect x="3" y="14" width="4" height="7" fill="currentColor" /><rect x="10" y="9" width="4" height="12" fill="currentColor" /><rect x="17" y="3" width="4" height="18" fill="currentColor" /></svg></div>}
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
