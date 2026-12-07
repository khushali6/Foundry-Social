import type { Tab } from './store';
export interface NavItem { id: Tab; label: string; icon: string; keywords?: string }
export interface NavGroup { group: string; items: NavItem[] }
/** Single source of truth for navigation: sidebar, command palette and breadcrumbs. */
export const NAV: NavGroup[] = [
  { group: 'Studio', items: [
    { id: 'office', label: 'Office', icon: 'home', keywords: 'home office 3d team agents' }, { id: 'create', label: 'Projects', icon: 'bulb', keywords: 'studio new project brief concepts script create' },
    { id: 'plan', label: 'Weekly plan', icon: 'cal', keywords: 'week plan schedule batch approve' },
    { id: 'approvals', label: 'Approvals', icon: 'check', keywords: 'review pending approve' }] },
  { group: 'Content', items: [
    { id: 'library', label: 'Library', icon: 'grid', keywords: 'posts media content' }, { id: 'production', label: 'Drafts', icon: 'pen', keywords: 'drafts editor production' }, { id: 'calendar', label: 'Calendar', icon: 'cal', keywords: 'schedule publish' },
    { id: 'performance', label: 'Performance', icon: 'trend', keywords: 'analytics metrics' }, { id: 'reports', label: 'Reports', icon: 'doc' }] },
  { group: 'Research', items: [
    { id: 'research', label: 'Research', icon: 'search', keywords: 'run research center' }, { id: 'graph', label: 'Knowledge Graph', icon: 'graph' }, { id: 'competitors', label: 'Competitors', icon: 'target' },
    { id: 'audience', label: 'Audience', icon: 'audience' }, { id: 'analysis', label: 'Video Analysis', icon: 'film', keywords: 'video reel transcript content analysis' },
    { id: 'signals', label: 'Signals', icon: 'pulse', keywords: 'watch trends competitors comments pains questions semantic search' }] },
  { group: 'Brand', items: [
    { id: 'brands', label: 'Brands', icon: 'brand' }, { id: 'intel', label: 'Brand Profile', icon: 'intel', keywords: 'facts evidence profile intelligence' }, { id: 'social', label: 'Social Accounts', icon: 'at', keywords: 'zernio connect' },
    { id: 'taste', label: 'Brand taste', icon: 'brand', keywords: 'feedback references voice history rights music' },
    { id: 'onboarding', label: 'Get Started', icon: 'flag', keywords: 'setup onboarding' }] },
  { group: 'Advanced', items: [
    { id: 'profiles', label: 'Team', icon: 'agents', keywords: 'agents employees personalities' }, { id: 'workflows', label: 'Missions (legacy)', icon: 'missions', keywords: 'workflows tasks missions' },
    { id: 'studio', label: 'Campaign scoring', icon: 'bulb', keywords: 'campaign concepts score legacy' }, { id: 'skills', label: 'Skills & Teams', icon: 'skill' }, { id: 'harness', label: 'Harness Lab', icon: 'lab' },
    { id: 'evals', label: 'Evaluations', icon: 'eval', keywords: 'benchmark' }, { id: 'promptlab', label: 'Prompt lab', icon: 'lab', keywords: 'prompt variants ab test studio eval' }, { id: 'traces', label: 'Traces', icon: 'trace', keywords: 'observability' }, { id: 'improve', label: 'Improvement', icon: 'up' },
    { id: 'memory', label: 'Memory', icon: 'mem' }, { id: 'activity', label: 'Activity', icon: 'pulse', keywords: 'events log' }] },
  { group: 'Settings', items: [
    { id: 'providers', label: 'Providers', icon: 'lab', keywords: 'models image video audio defaults gateway circuit' }, { id: 'env', label: 'Integrations', icon: 'plug', keywords: 'keys claude ollama firecrawl zernio' },
    { id: 'settings', label: 'Settings', icon: 'gear', keywords: 'budgets backup permissions' }] },
];
/** Groups collapsed until the owner opens them (power-user tools). */
export const DEFAULT_SHUT = ['Advanced'];
export const ALL_NAV = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));
