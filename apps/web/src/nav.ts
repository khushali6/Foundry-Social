import type { Tab } from './store';
export interface NavItem { id: Tab; label: string; icon: string; keywords?: string }
export interface NavGroup { group: string; items: NavItem[] }
/** Single source of truth for navigation: sidebar, command palette and breadcrumbs. */
export const NAV: NavGroup[] = [
  { group: 'Main', items: [
    { id: 'home', label: 'Home', icon: 'home', keywords: 'today overview start dashboard' },
    { id: 'xray', label: 'Brand X-Ray', icon: 'search', keywords: 'xray audit website analyse free report share' },
    { id: 'opportunities', label: 'Ideas', icon: 'bulb', keywords: 'ideas hooks concepts what to post' },
    { id: 'create', label: 'Create', icon: 'pen', keywords: 'studio new project brief concepts script create' },
    { id: 'plan', label: 'Campaigns', icon: 'cal', keywords: 'week plan schedule batch approve campaign' },
    { id: 'performance', label: 'Growth & Learnings', icon: 'trend', keywords: 'analytics metrics learnings results' },
    { id: 'office', label: 'My AI Team', icon: 'agents', keywords: 'office 3d team agents' }] },
  { group: 'More tools', items: [
    { id: 'approvals', label: 'Approvals', icon: 'check', keywords: 'review pending approve' },
    { id: 'library', label: 'Library', icon: 'grid', keywords: 'posts media content' }, { id: 'production', label: 'Drafts', icon: 'pen', keywords: 'drafts editor production' }, { id: 'calendar', label: 'Calendar', icon: 'cal', keywords: 'schedule publish' },
    { id: 'reports', label: 'Reports', icon: 'doc' },
    { id: 'research', label: 'Research', icon: 'search', keywords: 'run research center' }, { id: 'competitors', label: 'Competitors', icon: 'target' },
    { id: 'audience', label: 'Audience', icon: 'audience' }, { id: 'signals', label: 'Signals', icon: 'pulse', keywords: 'watch trends competitors comments pains questions semantic search' },
    { id: 'analysis', label: 'Video Analysis', icon: 'film', keywords: 'video reel transcript content analysis' }, { id: 'graph', label: 'Knowledge Graph', icon: 'graph' },
    { id: 'brands', label: 'Brands', icon: 'brand' }, { id: 'intel', label: 'Brand Profile', icon: 'intel', keywords: 'facts evidence profile intelligence' }, { id: 'taste', label: 'Brand taste', icon: 'brand', keywords: 'feedback references voice history rights music' },
    { id: 'social', label: 'Social Accounts', icon: 'at', keywords: 'zernio connect' },
    { id: 'onboarding', label: 'Setup checklist', icon: 'flag', keywords: 'setup onboarding get started' },
    { id: 'profiles', label: 'Team settings', icon: 'agents', keywords: 'agents employees personalities' }, { id: 'workflows', label: 'Missions (legacy)', icon: 'missions', keywords: 'workflows tasks missions' },
    { id: 'studio', label: 'Campaign scoring', icon: 'bulb', keywords: 'campaign concepts score legacy' }, { id: 'skills', label: 'Skills & Teams', icon: 'skill' }, { id: 'harness', label: 'Harness Lab', icon: 'lab' },
    { id: 'evals', label: 'Evaluations', icon: 'eval', keywords: 'benchmark' }, { id: 'promptlab', label: 'Prompt lab', icon: 'lab', keywords: 'prompt variants ab test studio eval' }, { id: 'traces', label: 'Traces', icon: 'trace', keywords: 'observability' }, { id: 'improve', label: 'Improvement', icon: 'up' },
    { id: 'memory', label: 'Memory', icon: 'mem' }, { id: 'activity', label: 'Activity', icon: 'pulse', keywords: 'events log' },
    { id: 'tools', label: 'All tools', icon: 'grid', keywords: 'tools directory every page list advanced' }] },
  { group: 'Advanced', items: [
    { id: 'setup', label: 'Settings', icon: 'gear', keywords: 'ai key ollama brand budget backup' },
    { id: 'providers', label: 'AI settings', icon: 'lab', keywords: 'models image video audio defaults gateway circuit ollama local' },
    { id: 'env', label: 'Providers', icon: 'plug', keywords: 'connections keys claude ollama firecrawl zernio integrations' },
    { id: 'settings', label: 'Advanced configuration', icon: 'gear', keywords: 'all settings budgets backup permissions' }] },
];
/** Groups collapsed until the owner opens them (power-user tools). */
export const DEFAULT_SHUT = ['More tools'];
export const ALL_NAV = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));

/** Simple view (the default): the seven things a new owner needs, in the order they use them. Everything else is one switch away. */
export const SIMPLE: NavItem[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'xray', label: 'Brand X-Ray', icon: 'search' },
  { id: 'opportunities', label: 'Ideas', icon: 'bulb' },
  { id: 'create', label: 'Create', icon: 'pen' },
  { id: 'plan', label: 'Campaigns', icon: 'cal' },
  { id: 'performance', label: 'Growth & Learnings', icon: 'trend' },
  { id: 'office', label: 'My AI Team', icon: 'agents' },
];
export const SIMPLE_PINNED: NavItem[] = [{ id: 'setup', label: 'Settings', icon: 'gear', keywords: 'ai key ollama brand budget backup' }];
