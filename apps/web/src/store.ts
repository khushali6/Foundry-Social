import { create } from 'zustand';
import type { BrandDto, AgentDto, AgentPresence, ApprovalDto, OvelleEvent, HealthDto, MessageDto, Snapshot, TaskDto, WorkflowDto } from '@ovelle/shared';
import { api } from './api';
import { sfx } from './sound';

export type Tab = 'home' | 'setup' | 'xray' | 'opportunities' | 'office' | 'brands' | 'workflows' | 'approvals' | 'activity' | 'analytics' | 'memory' | 'harness' | 'traces' | 'evals' | 'improve' | 'env' | 'settings' | 'profiles' | 'skills'
  | 'onboarding' | 'intel' | 'research' | 'graph' | 'competitors' | 'audience' | 'social' | 'library' | 'analysis' | 'studio' | 'production' | 'calendar' | 'performance' | 'reports' | 'ops' | 'create' | 'providers' | 'plan' | 'taste' | 'signals' | 'promptlab' | 'tools';
export interface Bubble { text: string; to: string; type: string; ts: number }
export interface Toast { id: number; kind: 'info' | 'warn' | 'error' | 'success'; title: string; body?: string; ts: number }

interface State {
  intelRev: number; seed: { page: Tab; q: string } | null;
  brands: BrandDto[]; brandsLoaded: boolean; activeBrandId: string | null; briefPending: boolean; startBrief(draft: string): void; refreshBrands(): Promise<void>; setActiveBrand(id: string | null): Promise<void>;
  killed: boolean; focusTrace: string | null; ready: boolean; connected: boolean; error: string | null; setupRequired: boolean; mode: 'live' | 'test'; health: HealthDto | null;
  agents: Record<string, AgentDto>; order: string[]; presence: Record<string, AgentPresence>; workflows: Record<string, WorkflowDto>; approvals: ApprovalDto[];
  events: OvelleEvent[]; lastSeq: number; bubbles: Record<string, Bubble>; toasts: Toast[]; messages: MessageDto[];
  tab: Tab; selectedAgent: string | null; focusRequest: { agentId: string; n: number } | null; resetRequest: number; composeRequest: number; composeDraft: string | null; selectedWorkflow: string | null; selectedProject: string | null; openProject(id: string | null): void;
  quality: 'high' | 'low'; muted: boolean; showLabels: boolean; simple: boolean; setSimple(v: boolean): void;
  init(): Promise<void>; applyEvent(e: OvelleEvent): void; refreshWorkflows(): Promise<void>; refreshAgents(): Promise<void>; refreshSnapshot(): Promise<void>;
  setTab(t: Tab): void; selectAgent(id: string | null, focus?: boolean): void; focus(id: string): void; resetCamera(): void; requestCompose(draft?: string): void; setQuality(q: 'high' | 'low'): void; zoomBy(f: number): void; zoomRequest: { f: number; n: number } | null; setMuted(m: boolean): void; selectWorkflow(id: string | null): void; openTrace(id: string): void;
  toast(t: Omit<Toast, 'id' | 'ts'>): void; dismissToast(id: number): void;
}
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };
let toastId = 1; let es: EventSource | null = null; const timers: Record<string, ReturnType<typeof setTimeout>> = {};
const debounce = (k: string, ms: number, fn: () => void) => { clearTimeout(timers[k]); timers[k] = setTimeout(fn, ms); };
const MAX_EVENTS = 500;

export const useStore = create<State>((set, get) => ({
  intelRev: 0, seed: null, brands: [], brandsLoaded: false, activeBrandId: null, briefPending: false,
  startBrief: (draft) => set({ composeDraft: draft, briefPending: true, selectedProject: null, tab: 'create' }),
  async refreshBrands() { try { const r = await api.brands(); set({ brands: r.brands, brandsLoaded: true, activeBrandId: r.activeBrandId }); } catch { /* connection banner covers it */ } },
  async setActiveBrand(id) { try { const r = await api.setActiveBrand(id); set({ activeBrandId: r.activeBrandId, intelRev: get().intelRev + 1 }); void get().refreshBrands(); } catch (e) { get().toast({ kind: 'error', title: 'Could not switch brand', body: (e as Error).message }); } },
  killed: false, focusTrace: null, ready: false, connected: false, error: null, setupRequired: false, mode: 'live', health: null, agents: {}, order: [], presence: {}, workflows: {}, approvals: [], events: [], lastSeq: 0, bubbles: {}, toasts: [], messages: [],
  tab: 'home', selectedAgent: null, focusRequest: null, resetRequest: 0, composeRequest: 0, composeDraft: null, selectedWorkflow: null, selectedProject: null,
  openProject: (id) => set({ selectedProject: id, ...(id ? { tab: 'create' as Tab } : {}) }),
  quality: (ls.get('ovelle.quality') as 'high' | 'low') ?? (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high'), muted: ls.get('ovelle.muted') !== '0', showLabels: true,
  simple: ls.get('ovelle.simple') !== '0', setSimple: (simple) => { ls.set('ovelle.simple', simple ? '1' : '0'); set({ simple }); },

  async init() {
    try {
      const s = await api.snapshot(); applySnapshot(set, s);
      const recent = await api.events({ limit: 200 }); set({ events: recent.slice(-MAX_EVENTS) });
      set({ ready: true, error: null }); connect(s.seq); void get().refreshBrands();
    } catch (e) { set({ error: (e as Error).message, ready: true }); setTimeout(() => get().init(), 3000); }
  },
  async refreshSnapshot() { try { applySnapshot(set, await api.snapshot()); } catch { /* connection banner covers it */ } },
  async refreshWorkflows() { try { const w = await api.workflows(); set({ workflows: Object.fromEntries(w.map((x) => [x.id, x])) }); } catch { /* ignore */ } },
  async refreshAgents() { try { const a = await api.agents(); set({ agents: Object.fromEntries(a.agents.map((x) => [x.id, x])), order: a.agents.map((x) => x.id), presence: { ...get().presence, ...Object.fromEntries(a.presence.map((p) => [p.agentId, p])) } }); } catch { /* ignore */ } },

  applyEvent(e) {
    const s = get();
    if (e.seq > 0 && e.seq <= s.lastSeq) return; // already shown (polling and the live stream can overlap)
    const patch: Partial<State> = { lastSeq: Math.max(s.lastSeq, e.seq), events: [...s.events, e].slice(-MAX_EVENTS) };
    const p = e.payload as Record<string, any>;
    switch (e.type) {
      case 'agent.status_changed': if (e.agentId && s.presence[e.agentId]) patch.presence = { ...s.presence, [e.agentId]: { ...s.presence[e.agentId], status: p.status, caption: p.caption, taskId: e.taskId, workflowId: e.workflowId, location: p.location ?? s.presence[e.agentId].location, since: e.ts } }; break;
      case 'agent.mood_changed': if (e.agentId && s.presence[e.agentId]) patch.presence = { ...s.presence, [e.agentId]: { ...s.presence[e.agentId], mood: p.mood ?? null, moodReason: p.reason ?? null } }; break;
      case 'agent.banter': if (s.agents[p.from]) patch.bubbles = { ...s.bubbles, [p.from]: { text: String(p.text), to: String(p.to), type: 'banter', ts: Date.now() } }; break;
      case 'agent.moved': if (e.agentId && s.presence[e.agentId]) patch.presence = { ...s.presence, [e.agentId]: { ...s.presence[e.agentId], location: p.to, pace: p.pace } }; break;
      case 'agent.updated': if (e.agentId && typeof p.paused === 'boolean' && s.presence[e.agentId]) patch.presence = { ...s.presence, [e.agentId]: { ...s.presence[e.agentId], paused: p.paused } }; else debounce('agents', 200, () => get().refreshAgents()); break;
      case 'agent.message_created': {
        const m = p.message as MessageDto; patch.messages = [...s.messages, m].slice(-300);
        if (s.agents[m.from]) patch.bubbles = { ...s.bubbles, [m.from]: { text: m.content, to: m.to, type: m.type, ts: Date.now() } };
        if (m.from === 'user' && s.agents[m.to]) patch.bubbles = { ...(patch.bubbles ?? s.bubbles), [m.to]: { text: `Owner: ${m.content}`, to: m.to, type: m.type, ts: Date.now() } };
        if (!s.muted) sfx.message(); break;
      }
      case 'task.created': case 'task.updated': {
        const t = p.task as TaskDto; const w = s.workflows[t.workflowId];
        if (w) { const tasks = w.tasks.some((x) => x.id === t.id) ? w.tasks.map((x) => (x.id === t.id ? t : x)) : [...w.tasks, t]; const done = tasks.filter((x) => x.status === 'done').length; patch.workflows = { ...s.workflows, [w.id]: { ...w, tasks, progress: tasks.length ? Math.round((done / tasks.length) * 1000) / 1000 : 0 } }; }
        else debounce('wf', 150, () => get().refreshWorkflows());
        break;
      }
      case 'workflow.created': { const w = p.workflow as WorkflowDto; if (w) patch.workflows = { ...s.workflows, [w.id]: w }; break; }
      case 'workflow.started': case 'workflow.plan_created': case 'workflow.paused': case 'workflow.resumed': case 'workflow.needs_attention': debounce('wf', 120, () => get().refreshWorkflows()); break;
      case 'workflow.completed': debounce('wf', 120, () => get().refreshWorkflows()); get().toast({ kind: 'success', title: 'Workflow complete', body: String(p.title ?? '') }); if (!s.muted) sfx.success(); break;
      case 'workflow.failed': case 'workflow.cancelled': debounce('wf', 120, () => get().refreshWorkflows()); get().toast({ kind: e.type === 'workflow.failed' ? 'error' : 'info', title: e.type === 'workflow.failed' ? 'Workflow failed' : 'Workflow stopped', body: String(p.reason ?? '') }); break;
      case 'model.call_completed': debounce('wf', 1500, () => get().refreshWorkflows()); break;
      case 'approval.requested': { const a = p.approval as ApprovalDto; patch.approvals = [a, ...s.approvals.filter((x) => x.id !== a.id)]; get().toast({ kind: 'warn', title: 'Approval needed', body: a.title }); if (!s.muted) sfx.alert(); break; }
      case 'approval.resolved': { const a = p.approval as ApprovalDto; patch.approvals = s.approvals.filter((x) => x.id !== a.id); break; }
      case 'agent.task_failed': get().toast({ kind: 'error', title: `${s.agents[e.agentId ?? '']?.name ?? 'Agent'} failed a task`, body: `${p.title}: ${String(p.error).slice(0, 140)}` }); if (!s.muted) sfx.error(); break;
      case 'recovery.started': if (p.strategy === 'escalate_to_owner') get().toast({ kind: 'warn', title: 'Needs your attention', body: String(p.error).slice(0, 140) }); break;
      case 'system.notice': if (p.notify) get().toast({ kind: 'info', title: 'Notice', body: String(p.message) }); break;
      case 'tool.denied': get().toast({ kind: 'warn', title: 'Action blocked', body: `${s.agents[e.agentId ?? '']?.name ?? 'Agent'} · ${p.tool} (${p.reason})` }); break;
      case 'security.kill_switch': patch.killed = !!p.killed; get().toast({ kind: p.killed ? 'error' : 'success', title: p.killed ? 'KILL SWITCH ENGAGED' : 'Kill switch released', body: p.killed ? 'All work stopped; nothing can start until released.' : 'Work can start again.' }); break;
      case 'security.injection_suspected': get().toast({ kind: 'warn', title: 'Suspicious content flagged', body: `${s.agents[e.agentId ?? '']?.name ?? 'Agent'} read content containing instruction-like text — treated as data.` }); break;
      case 'security.blocked': if (p.severity === 'warn' || p.severity === 'high') get().toast({ kind: 'warn', title: 'Security block', body: `${p.kind}: ${String(p.tool ?? p.capability ?? '')}` }); break;
      case 'research.updated': case 'intel.updated': case 'job.updated': case 'studio.updated': debounce('intel', 350, () => set({ intelRev: get().intelRev + 1 }));
        if (e.type === 'research.updated' && (p.status === 'completed' || p.status === 'needs_input')) get().toast({ kind: p.status === 'completed' ? 'success' : 'warn', title: p.status === 'completed' ? 'Research run complete' : 'Research needs your input', body: p.status === 'needs_input' ? 'Confirm the suggested competitors to continue.' : undefined });
        if (e.type === 'job.updated' && p.status === 'dead') get().toast({ kind: 'error', title: 'Background job failed', body: `${p.kind}: ${String(p.error ?? '').slice(0, 120)}` });
        break;
      case 'xray.updated': case 'localai.updated': case 'localai.pull': debounce('intel', e.type === 'xray.updated' ? 120 : 350, () => set({ intelRev: get().intelRev + 1 }));
        if (e.type === 'xray.updated' && p.status === 'completed') { void get().refreshBrands(); get().toast({ kind: 'success', title: 'Your Brand X-Ray is ready' }); if (!s.muted) sfx.success(); }
        if (e.type === 'xray.updated' && p.status === 'failed') get().toast({ kind: 'error', title: 'The X-Ray could not finish', body: 'Open Brand X-Ray to see why.' });
        if (e.type === 'localai.updated' && p.connected) void get().refreshSnapshot();
        break;
      case 'budget.exceeded': get().toast({ kind: 'error', title: 'Budget limit reached', body: String(p.message) }); break;
    }
    set(patch);
  },
  setTab: (tab) => set({ tab }),
  selectAgent: (id, focus) => { set({ selectedAgent: id }); if (id && focus) get().focus(id); },
  focus: (id) => set({ focusRequest: { agentId: id, n: (get().focusRequest?.n ?? 0) + 1 }, tab: 'office' }),
  zoomRequest: null, zoomBy: (f) => set({ zoomRequest: { f, n: (get().zoomRequest?.n ?? 0) + 1 } }),
  requestCompose: (draft) => set({ composeRequest: get().composeRequest + 1, composeDraft: draft ?? null }),
  resetCamera: () => set({ resetRequest: get().resetRequest + 1, focusRequest: null }),
  setQuality: (quality) => { ls.set('ovelle.quality', quality); set({ quality }); },
  setMuted: (muted) => { ls.set('ovelle.muted', muted ? '1' : '0'); set({ muted }); },
  selectWorkflow: (id) => set({ selectedWorkflow: id }),
  openTrace: (id) => set({ focusTrace: id, tab: 'traces', selectedAgent: null }),
  toast: (t) => { const id = toastId++; set({ toasts: [...get().toasts.slice(-4), { ...t, id, ts: Date.now() }] }); setTimeout(() => get().dismissToast(id), t.kind === 'error' || t.kind === 'warn' ? 9000 : 5000); },
  dismissToast: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

function applySnapshot(set: (p: Partial<State>) => void, s: Snapshot) {
  set({
    agents: Object.fromEntries(s.agents.map((a) => [a.id, a])), order: s.agents.map((a) => a.id), presence: Object.fromEntries(s.presence.map((p) => [p.agentId, p])),
    workflows: Object.fromEntries(s.workflows.map((w) => [w.id, w])), approvals: s.approvals, setupRequired: s.setupRequired, mode: s.mode, health: s.health, lastSeq: s.seq, killed: s.killed,
  });
}
let pollTimer: ReturnType<typeof setInterval> | null = null;
/** If the live stream is cut or held back by something in between (a proxy, a flaky network), catch up by asking for new events every few seconds until it is back. */
function startPolling() {
  if (pollTimer || typeof window === 'undefined') return;
  const tick = async () => {
    try {
      const r = await fetch(`/api/events?after=${useStore.getState().lastSeq}&limit=500`);
      if (!r.ok) return;
      const events = await r.json() as OvelleEvent[];
      if (Array.isArray(events)) for (const e of events) useStore.getState().applyEvent(e);
    } catch { /* offline: try again next time */ }
  };
  void tick(); pollTimer = setInterval(() => void tick(), 4000);
}
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
function connect(after: number) {
  es?.close();
  es = new EventSource(`/api/events/stream?after=${after}`);
  // No first sign of life within 8 s (a buffering proxy sends nothing through): fall back to asking for updates.
  const quiet = setTimeout(() => { if (!useStore.getState().connected) startPolling(); }, 8000);
  es.onopen = () => { clearTimeout(quiet); stopPolling(); useStore.setState({ connected: true }); };
  es.addEventListener('ovelle', (m) => { try { useStore.getState().applyEvent(JSON.parse((m as MessageEvent).data)); } catch { /* ignore malformed */ } });
  es.onerror = () => { useStore.setState({ connected: false }); startPolling(); /* EventSource reconnects and resumes via Last-Event-ID */ };
}
// Keep health fresh and resync after the tab becomes visible again.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) useStore.getState().refreshSnapshot(); });

// Test hook (only with ?debug in the URL): lets screenshots drive the scene with explicit state. Never active in normal use.
if (typeof window !== 'undefined' && /[?&]debug/.test(window.location.search)) (window as unknown as { __store: typeof useStore }).__store = useStore;
