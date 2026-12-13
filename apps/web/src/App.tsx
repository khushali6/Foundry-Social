import { lazy, Suspense, useEffect, useState } from 'react';
import { useStore, type Tab } from './store';
import { Loading, cx, DialogHost } from './ui';
import { CommandPalette, Composer, Sidebar, Toasts, TopBar } from './Shell';

const lz = <T extends Record<string, unknown>>(f: () => Promise<T>, k: keyof T) => lazy(() => f().then((m) => ({ default: m[k] as React.ComponentType<any> })));
const OfficePage = lz(() => import('./pages/Office'), 'OfficePage');
const GetStarted = lz(() => import('./pages/GetStarted'), 'GetStarted');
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
const ResearchView = lz(() => import('./intel/ResearchCenter'), 'ResearchView');
const IntelView = lz(() => import('./intel/BrandIntelligence'), 'IntelView');
const SocialView = lz(() => import('./intel/SocialAccounts'), 'SocialView');
const LibraryView = lz(() => import('./intel/ContentLibrary'), 'LibraryView');
const AnalysisView = lz(() => import('./intel/ContentAnalysis'), 'AnalysisView');
const AudienceView = lz(() => import('./intel/AudiencePage'), 'AudienceView');
const CompetitorsView = lz(() => import('./intel/CompetitorsPage'), 'CompetitorsView');
const StudioView = lz(() => import('./intel/Studio'), 'StudioView');
const ProductionView = lz(() => import('./intel/Production'), 'ProductionView');
const CalendarView = lz(() => import('./intel/CalendarPage'), 'CalendarView');
const PerformanceView = lz(() => import('./intel/PerformancePage'), 'PerformanceView');
const ReportsView = lz(() => import('./intel/ReportsPage'), 'ReportsView');
const GraphView = lz(() => import('./intel/GraphView'), 'GraphView');
const OpsView = lz(() => import('./intel/OpsView'), 'OpsView');
const ProjectsView = lz(() => import('./studio/ProjectsPage'), 'ProjectsView');
const PlanView = lz(() => import('./studio/PlanPage'), 'PlanView');
const TasteView = lz(() => import('./studio/TastePage'), 'TasteView');
const SignalsView = lz(() => import('./studio/SignalsPage'), 'SignalsView');
const PromptLabView = lz(() => import('./studio/PromptLabPage'), 'PromptLabView');
const ProvidersView = lz(() => import('./studio/ProvidersPage'), 'ProvidersView');
const SimpleSettingsView = lz(() => import('./xray/SimpleSettings'), 'SimpleSettingsView');
const ToolsView = lz(() => import('./xray/ToolsView'), 'ToolsView');
const HomeView = lz(() => import('./xray/Home'), 'HomeView');
const XrayView = lz(() => import('./xray/XrayPage'), 'XrayView');
const OpportunitiesView = lz(() => import('./xray/XrayPage'), 'OpportunitiesView');

const PAGES: Partial<Record<Tab, React.ComponentType<any>>> = {
  home: HomeView, tools: ToolsView, setup: SimpleSettingsView, xray: XrayView, opportunities: OpportunitiesView,
  office: OfficePage, onboarding: GetStarted, workflows: WorkflowsView, approvals: ApprovalsView, activity: ActivityView, analytics: AnalyticsView, memory: MemoryView, settings: SettingsView, harness: HarnessLab, traces: TraceExplorer,
  evals: EvalLab, improve: ImprovementLab, env: EnvView, profiles: ProfilesView, brands: BrandsView, skills: SkillsView, research: ResearchView, intel: IntelView, social: SocialView, library: LibraryView, analysis: AnalysisView,
  audience: AudienceView, competitors: CompetitorsView, studio: StudioView, production: ProductionView, calendar: CalendarView, performance: PerformanceView, reports: ReportsView, graph: GraphView, ops: OpsView, create: ProjectsView, providers: ProvidersView, plan: PlanView, taste: TasteView, signals: SignalsView, promptlab: PromptLabView,
};

/** Three moods, one system: cinematic (default), warm editorial for making things, technical for engineering tools. */
const CREAM = new Set<Tab>(['opportunities', 'create']);
const EDITORIAL = new Set<Tab>(['approvals','reports', 'library', 'production', 'intel', 'taste', 'calendar', 'plan']);
const TECH = new Set<Tab>(['tools','setup','traces', 'harness', 'evals', 'promptlab', 'providers', 'memory', 'activity', 'skills', 'profiles', 'improve', 'env', 'settings', 'workflows', 'studio', 'ops']);
export const envOf = (t: Tab) => (CREAM.has(t) ? 'cream' : EDITORIAL.has(t) ? 'editorial' : TECH.has(t) ? 'tech' : 'cinema');

export function App() {
  const init = useStore((s) => s.init); const ready = useStore((s) => s.ready); const error = useStore((s) => s.error); const connected = useStore((s) => s.connected); const tab = useStore((s) => s.tab);
  const composeRequest = useStore((s) => s.composeRequest);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('foundry.nav') === 'c'; } catch { return false; } });
  const [navOpen, setNavOpen] = useState(false); const [palette, setPalette] = useState(false); const [composer, setComposer] = useState(false);
  useEffect(() => { void init(); }, [init]);
  useEffect(() => { if (composeRequest > 0) setComposer(true); }, [composeRequest]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); }
      else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setPalette(true); }
      else if (e.key === 'Escape') useStore.getState().selectAgent(null);
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => { setNavOpen(false); document.getElementById('canvas')?.scrollTo({ top: 0 }); }, [tab]);
  const toggle = () => setCollapsed((v) => { try { localStorage.setItem('foundry.nav', v ? 'o' : 'c'); } catch { /* ignore */ } return !v; });
  const Page = PAGES[tab] ?? HomeView;
  return (
    <div className={cx('app', collapsed && 'collapsed', navOpen && 'nav-open')}>
      <a href="#canvas" className="sr-only">Skip to content</a>
      <Sidebar collapsed={collapsed} onToggle={toggle} onNavigate={() => setNavOpen(false)} />
      {navOpen && <div className="scrim-nav" onClick={() => setNavOpen(false)} />}
      <div className="main">
        <TopBar onMenu={() => setNavOpen(true)} onSearch={() => setPalette(true)} />
        {(!connected || error) && ready && <div className="banner bad" role="alert" style={{ margin: 0, borderRadius: 0, borderLeft: 0, borderRight: 0 }}>{error ?? 'Reconnecting to the Foundry runtime…'}</div>}
        <main id="canvas" data-env={envOf(tab)} className={cx('canvas', tab === 'office' && 'office-canvas')} tabIndex={-1} style={tab === 'office' ? { overflow: 'hidden' } : undefined}>
          <Suspense fallback={<div className="page"><Loading /></div>}>{ready ? <Page key={tab} /> : <div className="page"><Loading label="Connecting to Foundry…" /></div>}</Suspense>
        </main>
      </div>
      <Toasts /><DialogHost />
      {palette && <CommandPalette onClose={() => setPalette(false)} onNewMission={() => setComposer(true)} />}
      {composer && <Composer onClose={() => setComposer(false)} />}
    </div>
  );
}
