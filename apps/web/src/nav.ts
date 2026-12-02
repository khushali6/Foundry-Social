import type { Tab } from './store';
export interface NavItem { id: Tab; label: string; icon: string; keywords?: string }
export interface NavGroup { group: string; items: NavItem[] }
/** Single source of truth for navigation: sidebar, command palette and breadcrumbs. */
export const NAV: NavGroup[] = [
  { group: 'Workspace', items: [
    { id: 'office', label: 'Home', icon: 'home', keywords: 'office 3d agents' }, { id: 'onboarding', label: 'Get Started', icon: 'flag', keywords: 'setup onboarding' },
    { id: 'workflows', label: 'Missions', icon: 'missions', keywords: 'workflows tasks' }, { id: 'approvals', label: 'Approvals', icon: 'check', keywords: 'review pending' }] },
  { group: 'Brand Intelligence', items: [
    { id: 'brands', label: 'Brands', icon: 'brand' }, { id: 'intel', label: 'Brand Intelligence', icon: 'intel', keywords: 'facts evidence profile' }, { id: 'research', label: 'Research Center', icon: 'search', keywords: 'run research' },
    { id: 'graph', label: 'Knowledge Graph', icon: 'graph' }, { id: 'competitors', label: 'Competitors', icon: 'target' }, { id: 'audience', label: 'Audience', icon: 'audience' }] },
  { group: 'Social', items: [
    { id: 'social', label: 'Social Accounts', icon: 'at', keywords: 'zernio connect' }, { id: 'library', label: 'Content Library', icon: 'grid', keywords: 'posts media' }, { id: 'analysis', label: 'Content Analysis', icon: 'film', keywords: 'video reel transcript' }] },
  { group: 'Campaigns', items: [
    { id: 'studio', label: 'Campaign Studio', icon: 'bulb', keywords: 'concepts score' }, { id: 'production', label: 'Production', icon: 'pen', keywords: 'drafts editor' }, { id: 'calendar', label: 'Calendar', icon: 'cal', keywords: 'schedule publish' },
    { id: 'performance', label: 'Performance', icon: 'trend', keywords: 'analytics metrics' }, { id: 'reports', label: 'Reports', icon: 'doc' }] },
  { group: 'AI Operations', items: [
    { id: 'profiles', label: 'Agents', icon: 'agents', keywords: 'employees' }, { id: 'skills', label: 'Skills & Teams', icon: 'skill' }, { id: 'harness', label: 'Harness Lab', icon: 'lab' }, { id: 'evals', label: 'Evaluations', icon: 'eval', keywords: 'benchmark' },
    { id: 'traces', label: 'Traces', icon: 'trace', keywords: 'observability' }, { id: 'improve', label: 'Improvement', icon: 'up' }, { id: 'memory', label: 'Memory', icon: 'mem' }, { id: 'activity', label: 'Activity', icon: 'pulse', keywords: 'events log' }] },
  { group: 'System', items: [
    { id: 'env', label: 'Integrations', icon: 'plug', keywords: 'keys claude ollama firecrawl zernio providers' }, { id: 'settings', label: 'Settings', icon: 'gear', keywords: 'budgets backup permissions' }] },
];
export const ALL_NAV = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));
