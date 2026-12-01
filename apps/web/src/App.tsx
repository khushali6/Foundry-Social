import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { FoundryEvent, WorkflowDto } from '@foundry/shared';
import { api } from './api';
import { useStore, type Tab } from './store';
import { OfficeScene } from './office/OfficeScene';
import { STATUS_META } from './office/status';
import { Btn, Field, Loading, Modal, Progress, ago, dur, money, useTick, useAsync } from './ui';
import { Icon } from './office/icons';
import { Portrait } from './art';
import { Ring, AreaChart } from './charts';
import { describe } from './panels/ActivityView';
import { badgeFor } from './office/icons';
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
const BrandsView = lz(() => import('./panels/BrandsView'), 'BrandsView');
const SkillsView = lz(() => import('./panels/SkillsView'), 'SkillsView');
const ResearchView = lz(() => import('./intel/ResearchViews'), 'ResearchView');
const IntelView = lz(() => import('./intel/ResearchViews'), 'IntelView');
const OnboardingView = lz(() => import('./intel/ResearchViews'), 'OnboardingView');
const SocialView = lz(() => import('./intel/SocialViews'), 'SocialView');
const LibraryView = lz(() => import('./intel/SocialViews'), 'LibraryView');
const AnalysisView = lz(() => import('./intel/SocialViews'), 'AnalysisView');
const AudienceView = lz(() => import('./intel/SocialViews'), 'AudienceView');
const CompetitorsView = lz(() => import('./intel/SocialViews'), 'CompetitorsView');
const StudioView = lz(() => import('./intel/CampaignViews'), 'StudioView');
const ProductionView = lz(() => import('./intel/CampaignViews'), 'ProductionView');
const CalendarView = lz(() => import('./intel/CampaignViews'), 'CalendarView');
const PerformanceView = lz(() => import('./intel/CampaignViews'), 'PerformanceView');
const ReportsView = lz(() => import('./intel/CampaignViews'), 'ReportsView');
const GraphView = lz(() => import('./intel/GraphView'), 'GraphView');
const OpsView = lz(() => import('./intel/OpsView'), 'OpsView');

type NavItem = { id: Tab; label: string; icon: string };
const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Overview', items: [{ id: 'office', label: 'Home', icon: 'home' }, { id: 'onboarding', label: 'Get started', icon: 'flag' }] },
  { group: 'Brand', items: [{ id: 'brands', label: 'Brands', icon: 'brand' }, { id: 'intel', label: 'Intelligence', icon: 'intel' }, { id: 'research', label: 'Research Center', icon: 'search' }, { id: 'graph', label: 'Graph', icon: 'graph' }, { id: 'competitors', label: 'Competitors', icon: 'target' }, { id: 'audience', label: 'Audience', icon: 'aud' }] },
  { group: 'Social', items: [{ id: 'social', label: 'Social Accounts', icon: 'at' }, { id: 'library', label: 'Content Library', icon: 'grid' }, { id: 'analysis', label: 'Content Analysis', icon: 'film' }] },
  { group: 'Campaigns', items: [{ id: 'studio', label: 'Studio', icon: 'bulb' }, { id: 'production', label: 'Production', icon: 'pen' }, { id: 'calendar', label: 'Calendar', icon: 'cal' }, { id: 'performance', label: 'Performance', icon: 'up' }, { id: 'reports', label: 'Reports', icon: 'doc' }] },
  { group: 'Team', items: [{ id: 'workflows', label: 'Workflows', icon: 'flow' }, { id: 'profiles', label: 'Agents', icon: 'agents' }, { id: 'approvals', label: 'Approvals', icon: 'check' }, { id: 'analytics', label: 'Analytics', icon: 'bars' }, { id: 'activity', label: 'Activity', icon: 'pulse' }] },
  { group: 'Lab', items: [{ id: 'harness', label: 'Harness Lab', icon: 'lab' }, { id: 'traces', label: 'Traces', icon: 'trace' }, { id: 'evals', label: 'Evaluations', icon: 'eval' }, { id: 'improve', label: 'Improvement', icon: 'up' }, { id: 'memory', label: 'Memory', icon: 'mem' }, { id: 'skills', label: 'Skills & Teams', icon: 'skill' }] },
  { group: 'System', items: [{ id: 'ops', label: 'Usage & Jobs', icon: 'gauge' }, { id: 'env', label: 'Env & Keys', icon: 'key' }, { id: 'settings', label: 'Settings', icon: 'gear' }] },
];
const NavIco = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'brand' && <><path d="M4 7l8-4 8 4v10l-8 4-8-4z" /><path d="M4 7l8 4 8-4M12 11v10" /></>}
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
    {k === 'flag' && <><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></>}
    {k === 'intel' && <><path d="M12 3a6 6 0 016 6c0 2.4-1.3 3.7-2.3 4.8-.7.7-.7 1.4-.7 2.2h-6c0-.8 0-1.5-.7-2.2C7.3 12.7 6 11.4 6 9a6 6 0 016-6z" /><path d="M9.5 19h5M10.5 22h3" /></>}
    {k === 'search' && <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>}
    {k === 'graph' && <><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="8" r="2.5" /><circle cx="9" cy="18" r="2.5" /><path d="M8.3 7l7.4.8M7 8.4l1.4 7.2M16.6 10l-5.8 6.3" /></>}
    {k === 'target' && <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" /></>}
    {k === 'aud' && <><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20c.8-3.5 3.3-5.3 6.5-5.3s5.7 1.8 6.5 5.3" /><circle cx="4.5" cy="10" r="2" /><circle cx="19.5" cy="10" r="2" /></>}
    {k === 'at' && <><circle cx="12" cy="12" r="3.8" /><path d="M15.8 12v1.5a2.7 2.7 0 005.2 0V12a9 9 0 10-3.6 7.2" /></>}
    {k === 'grid' && <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>}
    {k === 'film' && <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5z" /></>}
    {k === 'bulb' && <><path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z" /></>}
    {k === 'pen' && <><path d="M4 20l4-1 10.5-10.5a2.1 2.1 0 00-3-3L5 16z" /><path d="M14 6.5l3 3" /></>}
    {k === 'cal' && <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>}
    {k === 'doc' && <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>}
    {k === 'gauge' && <><path d="M4 16a8 8 0 1116 0" /><path d="M12 16l4-5" /><circle cx="12" cy="16" r="1.2" /></>}
  </svg>
);
const shortAgo = (iso: string | null | undefined) => { if (!iso) return ''; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`; };

function activeWorkflow(workflows: Record<string, WorkflowDto>): WorkflowDto | undefined {
  const list = Object.values(workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.find((w) => ['planning', 'running', 'paused', 'needs_attention'].includes(w.status)) ?? list[0];
}

import { backdropUrl } from './office/materials';
import { intel as intelApi } from './intel/api';
let backdropCache = '';
function useBackdrop() { const [u, setU] = useState(backdropCache); useEffect(() => { if (!backdropCache) { backdropCache = backdropUrl(); setU(backdropCache); } }, []); return u; }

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
    <div className={`app${tab === 'office' ? ' home' : ''}`}>
      <div className="scene" style={{ backgroundImage: `url(${useBackdrop()})` }}><OfficeScene /></div>
      <TopBar />
      <Rail />
      {(!connected || error) && ready && <div className="netbanner banner bad">{error ?? 'Reconnecting to the Foundry runtime…'}</div>}
      {tab === 'office' && <Home onNew={() => useStore.getState().requestCompose()} />}
      <Suspense fallback={tab !== 'office' ? <div className="view"><div className="view-inner"><Loading /></div></div> : null}>
        {tab === 'workflows' && <WorkflowsView onNew={() => useStore.getState().requestCompose()} />}{tab === 'approvals' && <ApprovalsView />}{tab === 'activity' && <ActivityView />}
        {tab === 'analytics' && <AnalyticsView />}{tab === 'memory' && <MemoryView />}{tab === 'harness' && <HarnessLab />}{tab === 'traces' && <TraceExplorer />}{tab === 'evals' && <EvalLab />}{tab === 'improve' && <ImprovementLab />}
        {tab === 'brands' && <BrandsView />}{tab === 'onboarding' && <OnboardingView />}{tab === 'intel' && <IntelView />}{tab === 'research' && <ResearchView />}{tab === 'graph' && <GraphView />}{tab === 'competitors' && <CompetitorsView />}{tab === 'audience' && <AudienceView />}
        {tab === 'social' && <SocialView />}{tab === 'library' && <LibraryView />}{tab === 'analysis' && <AnalysisView />}{tab === 'studio' && <StudioView />}{tab === 'production' && <ProductionView />}{tab === 'calendar' && <CalendarView />}{tab === 'performance' && <PerformanceView />}{tab === 'reports' && <ReportsView />}{tab === 'ops' && <OpsView />}{tab === 'profiles' && <ProfilesView />}{tab === 'skills' && <SkillsView />}{tab === 'env' && <EnvView />}{tab === 'settings' && <SettingsView onSetup={() => setWizard(true)} />}
      </Suspense>
      {selected && tab === 'office' && <AgentPanel id={selected} />}
      <Footer />
      <Toasts />
      {composer && <Composer onClose={() => setComposer(false)} onSetup={() => { setComposer(false); useStore.getState().setTab('env'); }} />}
      {wizard && <SetupWizard onClose={() => { sessionStorage.setItem('foundry.setup.dismissed', '1'); setWizard(false); }} />}
    </div>
  );
}

const Sparkle = ({ id = 'sk' }: { id?: string }) => <svg viewBox="0 0 32 32" aria-hidden><defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#9cc8ff" /></linearGradient></defs><path d="M16 1.5c.9 7.2 3.7 11.9 14.5 14.5-10.8 2.6-13.6 7.3-14.5 14.5C15.1 23.3 12.3 18.6 1.5 16 12.3 13.4 15.1 8.7 16 1.5z" fill={`url(#${id})`} /></svg>;

function Rail() {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('foundry.rail') === 'c'; } catch { return false; } });
  const toggle = () => setCollapsed((v) => { try { localStorage.setItem('foundry.rail', v ? 'o' : 'c'); } catch { /* ignore */ } return !v; });
  const [open, setOpen] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('foundry.railGroups') ?? '{}'); } catch { return {}; } });
  const toggleGroup = (g: string, v: boolean) => setOpen((o) => { const n = { ...o, [g]: v }; try { localStorage.setItem('foundry.railGroups', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  return (
    <nav className={`rail${collapsed ? ' collapsed' : ''}`} aria-label="Sections">
      <button className="rail-brand" onClick={toggle} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title="Foundry — click to collapse / expand"><Sparkle /><span>Foundry</span></button>
      {NAV.map((g) => {
        const isOpen = open[g.group] ?? (g.group !== 'Lab' && g.group !== 'Team') ; const showItems = isOpen || g.items.some((n) => n.id === tab);
        return <div key={g.group} className="rail-group">
          <button className="rail-gh" onClick={() => toggleGroup(g.group, !isOpen)} aria-expanded={showItems}><span>{g.group}</span><i>{showItems ? '▾' : '▸'}</i></button>
          {showItems && g.items.map((n) => (
            <button key={n.id} className={`rail-btn${tab === n.id ? ' on' : ''}`} onClick={() => setTab(n.id)} aria-current={tab === n.id ? 'page' : undefined} title={n.label}>
              <NavIco k={n.icon} /><span className="lbl">{n.label}</span>{n.id === 'approvals' && pending > 0 && <span className="count" aria-label={`${pending} pending`}>{pending}</span>}
            </button>))}
        </div>;
      })}
    </nav>
  );
}

function BrandSwitcher() {
  const brands = useStore((s) => s.brands); const active = useStore((s) => s.activeBrandId); const setTab = useStore((s) => s.setTab);
  const usable = brands.filter((b) => b.status === 'active');
  if (!usable.length) return <button className="pill" onClick={() => setTab('brands')} title="Create a brand workspace"><span style={{ opacity: 0.8 }}>＋</span>Add brand</button>;
  return (
    <label className="pill brandpick" title="Active brand — new missions and memories are scoped to it">
      <span className="muted" style={{ fontSize: 12 }}>Brand</span>
      <select value={active ?? ''} onChange={(e) => void useStore.getState().setActiveBrand(e.target.value || null)} aria-label="Active brand">
        <option value="">No brand (workspace-wide)</option>{usable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

function TopBar() {
  const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length); const health = useStore((s) => s.health);
  const killed = useStore((s) => s.killed); const toast = useStore((s) => s.toast);
  const toggleKill = async () => { try { if (killed) { await api.release(); } else if (confirm('KILL SWITCH\n\nStop ALL workflows now, revoke every task grant, and block new work, model calls and tool use until you release it?')) { await api.kill('Engaged from the top bar'); } } catch (e) { toast({ kind: 'error', title: 'Kill switch failed', body: (e as Error).message }); } };
  const muted = useStore((s) => s.muted); const setupRequired = useStore((s) => s.setupRequired); const mode = useStore((s) => s.mode);
  const wf = useStore((s) => activeWorkflow(s.workflows));
  const status = setupRequired ? { cls: 'warn', text: 'Setup required' } : wf?.status === 'needs_attention' || pending ? { cls: 'warn', text: 'Needs your attention' } : { cls: '', text: 'System Online' };
  return (
    <header className="topbar">
      <BrandSwitcher />
      <button className={`killbtn${killed ? ' on' : ''}`} onClick={toggleKill} title={killed ? 'Kill switch ENGAGED — click to release' : 'Emergency stop: cancel everything and block all execution'} aria-label={killed ? 'Release kill switch' : 'Engage kill switch'}>⏻{killed ? ' KILLED' : ''}</button>
      <button className={`iconbtn${muted ? '' : ' on'}`} title={muted ? 'Sound off — click to enable' : 'Sound on'} aria-label="Toggle sound" onClick={() => useStore.getState().setMuted(!muted)}>{muted ? '🔇' : '🔊'}</button>
      <button className={`pill ${status.cls}`} onClick={setupRequired ? () => setTab('env') : undefined} style={{ cursor: setupRequired ? 'pointer' : 'default', color: 'inherit' }}><i className="led" />{status.text}{mode === 'test' && <><span className="sep" />TEST MODE</>}{health && <><span className="sep" />{health.models} model{health.models === 1 ? '' : 's'}</>}</button>
      <button className="avatar-btn" title="Owner — open Settings" aria-label="Owner settings" onClick={() => setTab('settings')}><Portrait look={{ skin: '#f2c9a5', hair: '#2a1a22', outfit: '#3b6fb0', accent: '#ffb36b', hairStyle: 'short', glasses: false, headphones: false } as never} size={44} /></button>
    </header>
  );
}

const Ic = ({ children }: { children: React.ReactNode }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
const LIVE_TYPES = new Set(['agent.task_started', 'agent.task_completed', 'agent.task_failed', 'approval.requested', 'approval.resolved', 'workflow.completed', 'workflow.failed', 'workflow.needs_attention', 'deliverable.created', 'task.revision_requested', 'agent.message_created']);
/** One short, factual line per real event (the full text is in the tooltip and the Activity page). */
function liveLine(e: FoundryEvent, nm: (id: string | null) => string): string | null {
  const p = e.payload as Record<string, any>; const who = nm(e.agentId);
  const t = (x: unknown, n = 34) => { const v = String(x ?? ''); return v.length > n ? `${v.slice(0, n - 1)}…` : v; };
  switch (e.type) {
    case 'agent.task_started': return `${who} started ${t(p.title)}`;
    case 'agent.task_completed': return `${who} completed ${t(p.title)}`;
    case 'agent.task_failed': return `${who} failed ${t(p.title)}`;
    case 'task.revision_requested': return `${who} requested revision`;
    case 'approval.requested': return `${who} requested approval`;
    case 'approval.resolved': return `Owner ${String(p.decision).replace('_', ' ')} ${t(p.approval?.title, 22)}`;
    case 'deliverable.created': return `${who} delivered ${t(p.title, 26)}`;
    case 'workflow.completed': return `Mission complete: ${t(p.title, 24)}`;
    case 'workflow.failed': return 'Mission failed';
    case 'workflow.needs_attention': return 'Mission needs your decision';
    case 'agent.message_created': { const m = p.message; if (!m || m.from === 'user' || !['task_assignment', 'help_request', 'review_request', 'feedback'].includes(m.type)) return null; return `${nm(m.from)} → ${m.to === 'user' ? 'Owner' : nm(m.to)}: ${String(m.type).replace(/_/g, ' ')}`; }
    default: return null;
  }
}
const relShort = (iso: string) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };

/** Small isometric building illustration for the mission card (original artwork). */
const MissionArt = () => (
  <svg className="mission-art" viewBox="0 0 160 110" aria-hidden>
    <defs><linearGradient id="ma-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b5f9e" /><stop offset="1" stopColor="#f0a77a" /></linearGradient><linearGradient id="ma-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#bfe3ff" /><stop offset="1" stopColor="#4d7fc4" /></linearGradient></defs>
    <rect width="160" height="110" rx="10" fill="url(#ma-sky)" />
    <path d="M18 96l50-22 74 18-46 16z" fill="#2b4a3a" opacity=".55" />
    <path d="M40 84V44l34-14 46 12v40L84 96z" fill="#1d2e4f" /><path d="M74 30l46 12v40L74 70z" fill="url(#ma-g)" opacity=".9" /><path d="M40 44l34-14v40L40 84z" fill="#9cc6f0" opacity=".75" />
    {[0, 1, 2, 3].map((r) => <path key={r} d={`M76 ${40 + r * 9}l42 11`} stroke="#ffe2b8" strokeWidth="1.6" opacity=".8" />)}
    {[0, 1, 2, 3].map((r) => <path key={`l${r}`} d={`M42 ${54 + r * 8}l30 -12`} stroke="#ffd9a0" strokeWidth="1.4" opacity=".7" />)}
    <path d="M70 20l4-10 4 10" stroke="#fff" strokeWidth="1.5" fill="none" /><circle cx="30" cy="90" r="6" fill="#2f7a4c" /><circle cx="134" cy="94" r="7" fill="#2f7a4c" />
  </svg>
);

function Home({ onNew }: { onNew: () => void }) {
  useTick(5000);
  const wf = useStore((s) => activeWorkflow(s.workflows)); const events = useStore((s) => s.events); const agents = useStore((s) => s.agents); const approvals = useStore((s) => s.approvals); const setTab = useStore((s) => s.setTab);
  const quality = useStore((s) => s.quality); const selectWorkflow = useStore((s) => s.selectWorkflow); const setupRequired = useStore((s) => s.setupRequired);
  const { data: an, reload } = useAsync(() => api.analytics(), []);
  useEffect(() => { const t = setInterval(reload, 6000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nm = (id: string | null) => (id ? agents[id]?.name ?? id : 'Foundry');
  const live = useMemo(() => { const out: { e: FoundryEvent; line: string }[] = []; for (let i = events.length - 1; i >= 0 && out.length < 6; i--) { const e = events[i]; if (!LIVE_TYPES.has(e.type)) continue; const line = liveLine(e, nm); if (line) out.push({ e, line }); } return out; }, [events, agents]); // eslint-disable-line react-hooks/exhaustive-deps
  const u = an?.usage; const tok = u ? u.totals.inputTokens + u.totals.outputTokens : 0; const series = u ? [...u.recent].reverse().map((r) => r.inputTokens + r.outputTokens) : [];
  const done = an ? an.tasks.done + an.tasks.failed : 0; const rate = an && done ? an.tasks.successRate : 0;
  const first = approvals[0]; const firstAgent = first ? agents[first.agentId] : undefined;
  const openWf = () => { if (wf) selectWorkflow(wf.id); setTab('workflows'); };
  const brandId = useStore((s) => s.activeBrandId); const intelRev = useStore((s) => s.intelRev);
  const { data: rs } = useAsync(() => (brandId ? intelApi.runs(brandId).catch(() => []) : Promise.resolve([])), [brandId, intelRev]);
  const run = (rs ?? [])[0] && ['queued', 'running', 'needs_input', 'paused'].includes((rs ?? [])[0].status) ? (rs ?? [])[0] : null;
  const runProgress = run ? run.stages.filter((x) => !['pending', 'running'].includes(x.status)).length / run.stages.length : 0;
  const wfActive = !!wf && ['planning', 'running', 'paused', 'needs_attention'].includes(wf.status);
  const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
  return (
    <div className="overlay">
      <div className="tagline-pill">A living office for autonomous AI.</div>
      <button className="mini-mission" onClick={wf && wfActive ? openWf : run ? () => setTab('research') : wf ? openWf : onNew} aria-label={wf ? `Current mission: ${wf.title}` : 'Start a new mission'}>
        <span className="mm-h"><span className="mm-ico"><Ic><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /></Ic></span>Current Mission<span className="mm-arr">→</span></span>
        {wf && (wfActive || !run) ? <><span className="mm-t">{wf.title}</span><span className="mm-bar"><Progress value={wf.progress} /><b>{Math.round(wf.progress * 100)}%</b></span></>
          : run ? <><span className="mm-t">Brand research · {run.stages.find((x) => x.status === 'running')?.title ?? (run.status === 'needs_input' ? 'needs your input' : run.status)}</span><span className="mm-bar"><Progress value={runProgress} /><b>{Math.round(runProgress * 100)}%</b></span></>
          : <span className="mm-t muted">No mission yet — start one</span>}
      </button>
      {setupRequired && <div className="banner setup-banner"><span>No AI model configured.</span><Btn small kind="primary" onClick={() => setTab('env')}>Add keys</Btn></div>}

      <section className="live" aria-label="Live activity">
        <div className="live-h"><b>Live Activity</b><button onClick={() => setTab('activity')}>View All →</button></div>
        {live.length === 0 ? <div className="live-empty">Nothing yet — activity appears here as agents work.</div> : <ul>{live.map(({ e, line }) => {
          const a = e.agentId ? agents[e.agentId] : undefined; const b = a ? badgeFor(a) : { icon: e.type.startsWith('workflow') ? 'target' : 'sparkle', color: '#8fb3ff' }; const B = Icon[b.icon] ?? Icon.sparkle;
          return <li key={e.seq} title={describe(e, nm)}><span className="ic" style={{ background: b.color }}><B /></span><span className="t">{line}</span><time>{relShort(e.ts)}</time></li>; })}</ul>}
      </section>

      <div className="camtools">
        <Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1 / 1.25)} title="Zoom out">−</Btn><Btn kind="ghost" onClick={() => useStore.getState().zoomBy(1.25)} title="Zoom in">+</Btn>
        <Btn kind="ghost" onClick={() => useStore.getState().resetCamera()} title="Reset view">⟲</Btn>
        <Btn kind="ghost" onClick={() => useStore.getState().setQuality(quality === 'high' ? 'low' : 'high')} title={`Effects: ${quality === 'high' ? 'reflections, shadows, bloom' : 'off (low-performance mode)'} — click to switch`}>{quality === 'high' ? '✦' : '◇'}</Btn>
        <Btn kind="ghost" onClick={() => useStore.setState((s) => ({ showLabels: !s.showLabels }))} title="Toggle name labels">Aa</Btn>
      </div>

      <div className="cards">
        <section className="gcard" aria-label="Current mission">
          <h4><Ic><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /></Ic>Current Mission<button className="h-arr" onClick={openWf} disabled={!wf} aria-label="Open workflow">»</button></h4>
          {wf ? (
            <div className="mc-body">
              <div className="mc-text"><div className="mission-title">{wf.title}</div><div className="mission-desc">{wf.objective}</div></div>
              <MissionArt />
              <div className="bar-row"><Progress value={wf.progress} /><span>{Math.round(wf.progress * 100)}%</span><Btn small onClick={openWf}>View Details →</Btn></div>
            </div>
          ) : <div className="empty-s">No mission yet. <button className="linkbtn" onClick={onNew}>Start one</button> and Mira will plan it.</div>}
        </section>
        <section className="gcard" aria-label="Team performance">
          <h4><Ic><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" /></Ic>Team Performance<button className="h-arr" onClick={() => setTab('analytics')} aria-label="Open analytics">»</button></h4>
          <div className="perf">
            <Ring value={rate} size={124} stroke={9} color="#36d6f0" label={`Success rate ${Math.round(rate * 100)}%`}><div className="ring-c"><b>{done ? Math.round(rate * 100) : '—'}<i>{done ? '%' : ''}</i></b><small>Success Rate</small></div></Ring>
            <div className="metrics">
              <div className="m"><Ic><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></Ic><div><b>{an?.tasks.avgDurationMs ? dur(an.tasks.avgDurationMs) : '—'}</b><small>Avg Time</small></div></div>
              <div className="m"><Ic><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></Ic><div><b>{fmtTok(tok)}</b><small>Tokens</small></div></div>
              <div className="m"><Ic><path d="M12 2v20M17 6.5C16 5 14 4 12 4c-3 0-5 1.5-5 3.5S9 11 12 11.5s5 1.5 5 3.5-2 3.5-5 3.5c-2 0-4-1-5-2.5" /></Ic><div><b className={u && u.totals.costUsd > 0 ? 'gold' : ''}>{u && u.totals.costUsd > 0 ? money(u.totals.costUsd) : 'n/a'}</b><small>Est. Cost</small></div></div>
              {series.length > 1 && <div className="spark"><AreaChart points={series} height={30} color="#6fe0f0" /></div>}
            </div>
          </div>
        </section>
        <section className="gcard" aria-label="Approvals">
          <h4><Ic><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M8.5 12l2.5 2.5L16 9.5" /></Ic>Approvals{approvals.length > 0 && <span className="badge">{approvals.length} Pending</span>}</h4>
          {first ? (<>
            <button className="appr" onClick={() => setTab('approvals')}><span className="ico"><Ic><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></Ic></span><span style={{ minWidth: 0, flex: 1 }}><b>{first.title}</b><p>{firstAgent ? `${firstAgent.name}: ` : ''}{first.description}</p></span><span className="arr">→</span></button>
            <div className="acts"><Btn kind="primary" onClick={() => setTab('approvals')}>Review</Btn><Btn onClick={() => setTab('approvals')}>View All →</Btn></div>
          </>) : <div className="empty-s">All clear — nothing is waiting for your decision.</div>}
        </section>
        <section className="gcard" aria-label="Quick actions">
          <h4><Ic><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" /></Ic>Quick Actions<button className="h-arr" onClick={onNew} aria-label="New mission">→</button></h4>
          <div className="qa">
            <button onClick={onNew}><Ic><path d="M5 12h14M12 5l7 7-7 7" /></Ic>Run New Workflow<span className="arr">›</span></button>
            <button onClick={() => setTab('profiles')}><Ic><path d="M4 5h16v11H10l-5 4v-4H4z" /></Ic>Chat with Agents<span className="arr">›</span></button>
            <button onClick={() => setTab('analytics')}><Ic><path d="M5 20V10M12 20V4M19 20v-8" /></Ic>View Analytics<span className="arr">›</span></button>
            <button onClick={() => setTab('harness')}><Ic><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 001.3 2.2h12.4a1.5 1.5 0 001.3-2.2L14 9V3" /></Ic>Open Harness Lab<span className="arr">›</span></button>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Global footer (shown on every page). Links go to real destinations; no placeholder social links. */
function Footer() {
  const setTab = useStore((s) => s.setTab);
  return (
    <footer className="foot">
      <span className="fb"><Sparkle id="sk2" />Foundry</span><i className="fsep" />
      <span className="ftag">Change your future today using autonomous AI — everything you need starts here.</span>
      <nav aria-label="Footer"><button onClick={() => setTab('skills')}>Solutions</button><i className="fsep" /><button onClick={() => setTab('harness')}>Capabilities</button><i className="fsep" /><button onClick={() => setTab('traces')}>Resources</button></nav>
      <span className="fcopy">© {new Date().getFullYear()} Foundry. Local-first · MIT</span>
    </footer>
  );
}

const EXAMPLES = [
  'Research 50 AI startups, identify their founders, analyse their products, prepare personalized outreach emails, and organize the results into a report. Ask me before sending any email.',
  'Plan and draft a launch campaign for our new product, including three creative concepts and social posts.',
];
function Composer({ onClose, onSetup }: { onClose: () => void; onSetup: () => void }) {
  const [text, setText] = useState(useStore.getState().composeDraft ?? ''); const [budget, setBudget] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const setupRequired = useStore((s) => s.setupRequired); const activeBrand = useStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const go = async () => {
    setBusy(true); setErr(null);
    try { const w = await api.createWorkflow(text.trim(), budget ? Number(budget) : null); useStore.setState((s) => ({ workflows: { ...s.workflows, [w.id]: w } })); useStore.getState().setTab('office'); onClose(); }
    catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="New mission">
      <div><h2>New mission</h2><div className="muted" style={{ marginTop: 4 }}>{activeBrand ? <>For brand <b style={{ color: '#fff' }}>{activeBrand.name}</b> — research and memories stay in this brand. </> : <>Workspace-wide (no brand selected). </>}Describe the outcome. Mira will plan it and assign the work. Anything externally visible (like sending email) will ask for your approval first.</div></div>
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
