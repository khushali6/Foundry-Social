import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { WorkflowDto } from '@foundry/shared';
import { api } from './api';
import { useStore, type Tab } from './store';
import { OfficeScene } from './office/OfficeScene';
import { STATUS_META } from './office/status';
import { Btn, Field, Loading, Modal, Progress, useTick } from './ui';
import { Icon } from './office/icons';
import { Portrait } from './art';
import { AgentPanel } from './panels/AgentPanel';
import { SetupWizard } from './panels/SetupWizard';
const lz = <T extends Record<string, unknown>>(f: () => Promise<T>, k: keyof T) => lazy(() => f().then((m) => ({ default: m[k] as React.ComponentType<any> })));
const WorkflowsView = lz(() => import('./panels/WorkflowsView'), 'WorkflowsView');
const ApprovalsView = lz(() => import('./panels/ApprovalsView'), 'ApprovalsView');
const ActivityView = lz(() => import('./panels/ActivityView'), 'ActivityView');
const AnalyticsView = lz(() => import('./panels/AnalyticsView'), 'AnalyticsView');
const MemoryView = lz(() => import('./panels/MemoryView'), 'MemoryView');
const SettingsView = lz(() => import('./panels/SettingsView'), 'SettingsView');
const HarnessLab = lz(() => import('./panels/HarnessLab'), 'HarnessLab');
const TraceExplorer = lz(() => import('./panels/TraceExplorer'), 'TraceExplorer');
const EvalLab = lz(() => import('./panels/EvalLab'), 'EvalLab');
const ImprovementLab = lz(() => import('./panels/ImprovementLab'), 'ImprovementLab');
const EnvView = lz(() => import('./panels/EnvView'), 'EnvView');
const ProfilesView = lz(() => import('./panels/ProfilesView'), 'ProfilesView');
const SkillsView = lz(() => import('./panels/SkillsView'), 'SkillsView');

const NAV: ({ id: Tab; label: string; icon: string } | 'sep' | 'grow')[] = [
  { id: 'office', label: '3D Office', icon: 'home' }, { id: 'workflows', label: 'Workflows', icon: 'flow' }, { id: 'profiles', label: 'Agents', icon: 'agents' }, { id: 'approvals', label: 'Approvals', icon: 'check' },
  { id: 'analytics', label: 'Analytics', icon: 'bars' }, { id: 'memory', label: 'Memory', icon: 'mem' }, { id: 'activity', label: 'Activity', icon: 'pulse' }, 'sep',
  { id: 'harness', label: 'Harness Lab', icon: 'lab' }, { id: 'traces', label: 'Trace Explorer', icon: 'trace' }, { id: 'evals', label: 'Evaluations', icon: 'eval' }, { id: 'improve', label: 'Improvement', icon: 'up' }, { id: 'skills', label: 'Skills & Teams', icon: 'skill' }, 'grow',
  { id: 'env', label: 'Env & Keys', icon: 'key' }, { id: 'settings', label: 'Settings', icon: 'gear' },
];
const NavIco = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'home' && <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></>}
    {k === 'flow' && <><rect x="3" y="3" width="6" height="6" rx="1.5" /><rect x="15" y="15" width="6" height="6" rx="1.5" /><path d="M9 6h4a2 2 0 012 2v7M3 15h6M3 19h6" /></>}
    {k === 'agents' && <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c2 .7 3.2 2.4 3.5 5" /></>}
    {k === 'check' && <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>}
    {k === 'bars' && <><path d="M5 20V10M12 20V4M19 20v-8" /></>}
    {k === 'mem' && <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>}
    {k === 'pulse' && <path d="M3 12h4l3-8 4 16 3-8h4" />}
    {k === 'lab' && <><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 001.3 2.2h12.4a1.5 1.5 0 001.3-2.2L14 9V3" /><path d="M7.5 15h9" /></>}
    {k === 'trace' && <><path d="M3 6h10M3 12h14M3 18h8" /><circle cx="17" cy="6" r="2" /><circle cx="21" cy="12" r="1.5" /><circle cx="14" cy="18" r="2" /></>}
    {k === 'eval' && <><path d="M4 4h16v16H4z" /><path d="M8 12l3 3 5-6" /></>}
    {k === 'up' && <><path d="M4 17l6-6 4 4 6-8" /><path d="M15 7h5v5" /></>}
    {k === 'skill' && <><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" /></>}
    {k === 'key' && <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></>}
    {k === 'gear' && <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></>}
    {k === 'menu' && <><path d="M4 7h16M4 12h16M4 17h16" /></>}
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
      <TopBar />
      <Rail />
      {(!connected || error) && ready && <div className="netbanner banner bad">{error ?? 'Reconnecting to the Foundry runtime…'}</div>}
      {tab === 'office' && <OfficeOverlay onNew={() => useStore.getState().requestCompose()} />}
      <Suspense fallback={tab !== 'office' ? <div className="view"><div className="view-inner"><Loading /></div></div> : null}>
        {tab === 'workflows' && <WorkflowsView onNew={() => useStore.getState().requestCompose()} />}{tab === 'approvals' && <ApprovalsView />}{tab === 'activity' && <ActivityView />}
        {tab === 'analytics' && <AnalyticsView />}{tab === 'memory' && <MemoryView />}{tab === 'harness' && <HarnessLab />}{tab === 'traces' && <TraceExplorer />}{tab === 'evals' && <EvalLab />}{tab === 'improve' && <ImprovementLab />}
        {tab === 'profiles' && <ProfilesView />}{tab === 'skills' && <SkillsView />}{tab === 'env' && <EnvView />}{tab === 'settings' && <SettingsView onSetup={() => setWizard(true)} />}
      </Suspense>
      {selected && tab === 'office' && <AgentPanel id={selected} />}
      <Toasts />
      {composer && <Composer onClose={() => setComposer(false)} onSetup={() => { setComposer(false); useStore.getState().setTab('env'); }} />}
      {wizard && <SetupWizard onClose={() => { sessionStorage.setItem('foundry.setup.dismissed', '1'); setWizard(false); }} />}
    </div>
  );
}

function Rail() {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('foundry.rail') === '1'; } catch { return false; } });
  const toggle = () => setOpen((v) => { try { localStorage.setItem('foundry.rail', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  return (
    <nav className={`rail${open ? ' open' : ''}`} aria-label="Sections">
      <button className="rail-btn" onClick={toggle} aria-label={open ? 'Collapse navigation' : 'Expand navigation'} aria-expanded={open} title={open ? 'Collapse' : 'Expand'}><NavIco k="menu" /><span className="lbl">Navigation</span></button>
      <i className="rail-sep" />
      {NAV.map((n, i) => n === 'sep' ? <i key={i} className="rail-sep" /> : n === 'grow' ? <i key={i} className="rail-grow" /> : (
        <button key={n.id} className={`rail-btn${tab === n.id ? ' on' : ''}`} onClick={() => setTab(n.id)} aria-current={tab === n.id ? 'page' : undefined} title={n.label}>
          <NavIco k={n.icon} /><span className="lbl">{n.label}</span>{n.id === 'approvals' && pending > 0 && <span className="count" aria-label={`${pending} pending`}>{pending}</span>}
        </button>
      ))}
    </nav>
  );
}

function TopBar() {
  const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length); const health = useStore((s) => s.health);
  const killed = useStore((s) => s.killed); const toast = useStore((s) => s.toast);
  const toggleKill = async () => { try { if (killed) { await api.release(); } else if (confirm('KILL SWITCH\n\nStop ALL workflows now, revoke every task grant, and block new work, model calls and tool use until you release it?')) { await api.kill('Engaged from the top bar'); } } catch (e) { toast({ kind: 'error', title: 'Kill switch failed', body: (e as Error).message }); } };
  const muted = useStore((s) => s.muted); const setupRequired = useStore((s) => s.setupRequired); const mode = useStore((s) => s.mode);
  const wf = useStore((s) => activeWorkflow(s.workflows));
  const status = setupRequired ? { cls: 'warn', text: 'Setup required' } : wf?.status === 'needs_attention' || pending ? { cls: 'warn', text: 'Needs your attention' } : { cls: '', text: 'All Systems Online' };
  return (
    <header className="topbar">
      <div className="brand" title="Autonomous work. Human control.">
        <svg viewBox="0 0 32 32" aria-hidden><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a56bff" /><stop offset="1" stopColor="#00d9ff" /></linearGradient></defs><path d="M16 1.5c.9 7.2 3.7 11.9 14.5 14.5-10.8 2.6-13.6 7.3-14.5 14.5C15.1 23.3 12.3 18.6 1.5 16 12.3 13.4 15.1 8.7 16 1.5z" fill="url(#sg)" /></svg>
        <div><b>FOUNDRY</b><i>Autonomous work. Human control.</i></div>
      </div>
      <div className="spacer" />
      <button className={`killbtn${killed ? ' on' : ''}`} onClick={toggleKill} title={killed ? 'Kill switch ENGAGED — click to release' : 'Emergency stop: cancel everything and block all execution'} aria-label={killed ? 'Release kill switch' : 'Engage kill switch'}>⏻{killed ? ' KILLED' : ''}</button>
      {mode === 'test' && <div className="pill warn"><i className="led" />TEST MODE</div>}
      <button className={`pill ${status.cls}`} onClick={setupRequired ? () => setTab('env') : undefined} style={{ cursor: setupRequired ? 'pointer' : 'default', color: 'inherit' }} title={health ? `${health.models} model${health.models === 1 ? '' : 's'} configured` : undefined}><i className="led" />{status.text}</button>
      <button className={`iconbtn${muted ? '' : ' on'}`} title={muted ? 'Sound off — click to enable' : 'Sound on'} aria-label="Toggle sound" onClick={() => useStore.getState().setMuted(!muted)}>{muted ? '🔇' : '🔊'}</button>
      <button className="userchip" title="Owner — open Settings" onClick={() => setTab('settings')}><Portrait look={{ skin: '#f2c9a5', hair: '#2a1a22', outfit: '#5a3ad6', accent: '#00d9ff', hairStyle: 'short', glasses: false, headphones: false } as never} size={32} /><span>Owner</span></button>
    </header>
  );
}

function OfficeOverlay({ onNew }: { onNew: () => void }) {
  useTick(5000);
  const wf = useStore((s) => activeWorkflow(s.workflows)); const workflows = useStore((s) => s.workflows); const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const presence = useStore((s) => s.presence);
  const selected = useStore((s) => s.selectedAgent); const setupRequired = useStore((s) => s.setupRequired); const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab); const selectWorkflow = useStore((s) => s.selectWorkflow);
  const quality = useStore((s) => s.quality); const [missionOpen, setMissionOpen] = useState(true); const [actOpen, setActOpen] = useState(true);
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
            <span style={{ position: 'relative', display: 'grid' }}><Portrait look={a.appearance} size={32} /><i style={{ position: 'absolute', right: -1, bottom: -1, width: 10, height: 10, borderRadius: '50%', background: m.color, border: '2px solid #17152d', boxShadow: `0 0 8px ${m.color}` }} /></span>
            <span className="line"><b>{a.name}</b>{p?.caption ?? '—'}</span><time>{p ? shortAgo(p.since) : ''}</time>
          </li>); })}</ul>}
      </section>
      <div className="dock">
        <button className="runall" onClick={runAll} title={paused.length ? `Resume ${paused.length} paused workflow${paused.length > 1 ? 's' : ''}` : 'Give the team a new objective'}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>{paused.length ? 'Run All' : 'New mission'}</button>
        <button className="dk" onClick={() => act(wf?.status === 'paused' ? 'resume' : 'pause')} disabled={!live} title={wf?.status === 'paused' ? 'Resume workflow' : 'Pause after current steps'}><span><Icon.pause /></span>{wf?.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <button className="dk" onClick={() => act('stop')} disabled={!live} title="Stop and cancel the workflow"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="4" y="4" width="16" height="16" rx="3" /><rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" /></svg></span>Stop</button>
        <button className="dk" onClick={() => { if (wf) selectWorkflow(wf.id); setTab('workflows'); }} disabled={!wf} title="View the plan and task graph"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M12 3l9 9-9 9-9-9z" /><circle cx="12" cy="12" r="1.8" fill="currentColor" /></svg></span>View Plan</button>
      </div>
      <div className="camdock">
        <div className="camtools">
          <Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1 / 1.25)} title="Zoom out">−</Btn><Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1.25)} title="Zoom in">+</Btn>
          <Btn kind="ghost" onClick={() => useStore.getState().resetCamera()} title="Reset view">⟲ Reset</Btn>
          <Btn kind="ghost" onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')} title={`Effects: ${quality === 'high' ? 'shadows, bloom, anti-aliasing' : 'off (low-performance mode)'} — click to switch`}>{quality === 'high' ? '✦ High' : '◇ Light'}</Btn>
          <Btn kind="ghost" onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))} title="Toggle name labels">Aa</Btn>
        </div>
        {stat && <div className={`statuscard ${stat.cls}`}><span className="ok">{stat.cls === 'bad' ? '✕' : stat.cls === 'warn' ? '!' : '✓'}</span><span className="st-text">{stat.text}</span><svg className="st-chart" viewBox="0 0 24 24" width="22" height="22" aria-hidden><rect x="3" y="14" width="4" height="7" rx="1" fill="currentColor" /><rect x="10" y="9" width="4" height="12" rx="1" fill="currentColor" /><rect x="17" y="3" width="4" height="18" rx="1" fill="currentColor" /></svg></div>}
      </div>
    </div>
  );
}

const EXAMPLES = [
  'Research 50 AI startups, identify their founders, analyse their products, prepare personalized outreach emails, and organize the results into a report. Ask me before sending any email.',
  'Plan and draft a launch campaign for our new product, including three creative concepts and social posts.',
];
function Composer({ onClose, onSetup }: { onClose: () => void; onSetup: () => void }) {
  const [text, setText] = useState(useStore.getState().composeDraft ?? ''); const [budget, setBudget] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const setupRequired = useStore((s) => s.setupRequired);
  const go = async () => {
    setBusy(true); setErr(null);
    try { const w = await api.createWorkflow(text.trim(), budget ? Number(budget) : null); useStore.setState((s) => ({ workflows: { ...s.workflows, [w.id]: w } })); useStore.getState().setTab('office'); onClose(); }
    catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="New mission">
      <div><h2>New mission</h2><div className="muted" style={{ marginTop: 4 }}>Describe the outcome. Mira will plan it and assign the work. Anything externally visible (like sending email) will ask for your approval first.</div></div>
      <Field label="Objective"><textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="e.g. Research 50 AI startups, identify their founders, … Ask me before sending any email." /></Field>
      <div className="hstack">{EXAMPLES.map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setText(x)}>Example {i + 1}</Btn>)}</div>
      <Field label="Token budget for this mission (optional)" hint="The workflow stops and asks you when the limit is reached."><input type="number" min={1000} step={1000} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="no limit" /></Field>
      {setupRequired && <div className="banner">No AI model is configured yet — agents can't think without one. <Btn small kind="primary" onClick={onSetup}>Add keys</Btn></div>}
      {err && <div className="banner bad">{err.msg}{err.kind === 'no_model' && <Btn small onClick={onSetup}>Set up models</Btn>}</div>}
      <div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={go} disabled={busy || text.trim().length < 8}>{busy ? 'Starting…' : 'Start mission'}</Btn></div>
    </Modal>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts); const dismiss = useStore((s) => s.dismissToast); const setTab = useStore((s) => s.setTab);
  const ic = { success: <Icon.check />, error: <Icon.alert />, warn: <Icon.alert />, info: <Icon.chat /> };
  const col = { success: 'var(--good)', error: 'var(--bad)', warn: 'var(--warn)', info: 'var(--cyan)' };
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`} onClick={() => { dismiss(t.id); if (t.title === 'Approval needed' || t.title === 'Needs your attention') setTab('approvals'); }}><span style={{ fontSize: 20, color: col[t.kind], display: 'grid', placeItems: 'center' }}>{ic[t.kind]}</span><div><b>{t.title}</b>{t.body && <span>{t.body}</span>}</div></div>)}</div>;
}
