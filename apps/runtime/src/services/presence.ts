import { LOUNGE_SPOT_COUNT, LOUNGE_SPOT_KIND, PLAY_SPOT_COUNT, personaOf, type AgentPresence, type AgentStatus } from '@ovelle/shared';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { SettingsService } from './settings.js';
import { nowIso } from '../util/ids.js';

export interface PresencePatch { status?: AgentStatus; caption?: string; taskId?: string | null; workflowId?: string | null }
type Internal = AgentPresence & { version: number; moodVersion?: number };

/**
 * Live "what is each agent doing" state. Every transition is emitted as an event; captions are generated from real task / tool data only.
 * Transient states (talking, listening, celebrating) are always triggered by a real message/task event and then decay back.
 */
export class PresenceService {
  private states = new Map<string, Internal>();
  private idleSince = new Map<string, number>();
  private loungeCount = 0;
  /** When each agent arrived at its current spot (used to move on after a while, so the floor stays alive). */
  private placeSince = new Map<string, number>();
  rand = Math.random;
  /**
   * Where an idle agent drifts to, by personality. Someone waiting alone at a table gets an opponent if this agent is in the
   * mood (playful people say yes more); playful people also start games at their favourite table; everyone else heads for
   * the kind of seat they like (sofa, bean bag, the shelves). Never a spot someone else is using.
   * Without an agent id (older callers/tests) it keeps the simple rotation: join a lone player, every third walk starts a game.
   */
  freeLoungeSpot(agentId?: string): string {
    const used = new Set([...this.states.values()].filter((x) => x.agentId !== agentId).map((x) => x.location));
    const per = agentId ? personaOf(agentId) : null;
    const tables = per?.game === 'foosball' ? [2, 0] : [0, 2];
    for (const pair of tables) {
      const a = `play:${pair}`, b = `play:${pair + 1}`;
      if (used.has(a) !== used.has(b) && (!per || this.rand() < per.playful + 0.25)) return used.has(a) ? b : a;
    }
    const startGame = per ? this.rand() < per.playful * 0.8 : this.loungeCount++ % 3 === 2;
    if (startGame) for (const pair of tables) if (!used.has(`play:${pair}`) && !used.has(`play:${pair + 1}`)) return `play:${pair}`;
    const free = Array.from({ length: LOUNGE_SPOT_COUNT }, (_, k) => (this.loungeCount + k) % LOUNGE_SPOT_COUNT).filter((k) => !used.has(`lounge:${k}`));
    const liked = per ? free.filter((k) => LOUNGE_SPOT_KIND[k] === per.hangout) : [];
    const pick = liked[0] ?? free[0];
    if (pick === undefined) return `lounge:${this.loungeCount % LOUNGE_SPOT_COUNT}`;
    this.loungeCount = pick + 1; return `lounge:${pick}`;
  }
  /** How long an agent stays at a lounge seat or a game before wandering on (2–4 minutes, varies per person). */
  stayMs(agentId: string, location: string) { const h = [...agentId].reduce((a, c) => a + c.charCodeAt(0), 0); return (location.startsWith('play:') ? 150_000 : 110_000) + (h % 7) * 15_000; }
  private timer: NodeJS.Timeout | null = null;
  constructor(private bus: EventBus, private agents: AgentStore, private settings: SettingsService, public dwellMs = 3500, public celebrateMs = 3000) {}

  init() {
    for (const a of this.agents.list()) this.ensure(a.id);
  }
  start() { this.timer = setInterval(() => this.tickIdle(), 4000); this.timer.unref(); }
  /** Pending fade-outs (moods, celebrations, returns to the desk): cleared on stop, so none fires against a closed database. */
  private pending = new Set<NodeJS.Timeout>();
  private later(fn: () => void, ms: number) { const t = setTimeout(() => { this.pending.delete(t); if (this.stopped) return; try { fn(); } catch { /* the office is cosmetic: never crash on it */ } }, ms); t.unref(); this.pending.add(t); }
  private stopped = false;
  stop() { this.stopped = true; if (this.timer) clearInterval(this.timer); for (const t of this.pending) clearTimeout(t); this.pending.clear(); }
  private ensure(agentId: string): Internal {
    let s = this.states.get(agentId);
    if (!s) {
      const a = this.agents.get(agentId);
      s = { agentId, status: 'idle', caption: 'Idle', taskId: null, workflowId: null, location: `desk:${a?.deskSlot ?? 0}`, pace: 'none', since: nowIso(), speech: null, paused: false, mood: null, moodReason: null, version: 0 };
      this.states.set(agentId, s); this.idleSince.set(agentId, Date.now());
    }
    return s;
  }
  get(agentId: string): AgentPresence { const { version: _v, moodVersion: _m, ...p } = this.ensure(agentId); return p; }
  all(): AgentPresence[] { return this.agents.list().map((a) => this.get(a.id)); }
  version(agentId: string) { return this.ensure(agentId).version; }
  deskOf(agentId: string) { return `desk:${this.agents.get(agentId)?.deskSlot ?? 0}`; }

  set(agentId: string, patch: PresencePatch) {
    const s = this.ensure(agentId);
    const status = patch.status ?? s.status; const caption = patch.caption ?? s.caption;
    const changed = status !== s.status || caption !== s.caption || (patch.taskId !== undefined && patch.taskId !== s.taskId) || (patch.workflowId !== undefined && patch.workflowId !== s.workflowId);
    if (!changed) return;
    const prev = s.status;
    s.status = status; s.caption = caption; s.version++; s.since = nowIso();
    if (patch.taskId !== undefined) s.taskId = patch.taskId;
    if (patch.workflowId !== undefined) s.workflowId = patch.workflowId;
    if (status === 'idle') this.idleSince.set(agentId, Date.now()); else this.idleSince.delete(agentId);
    this.bus.emit({ type: 'agent.status_changed', agentId, taskId: s.taskId, workflowId: s.workflowId, payload: { status, previous: prev, caption, location: s.location } });
  }
  move(agentId: string, location: string, pace: 'walk' | 'run' = 'walk', reason = '') {
    const s = this.ensure(agentId);
    if (s.location === location) return;
    const from = s.location; s.location = location; s.pace = pace; this.placeSince.set(agentId, Date.now()); // movement is not a status change, so it must not invalidate pending status reverts
    this.bus.emit({ type: 'agent.moved', agentId, taskId: s.taskId, workflowId: s.workflowId, payload: { from, to: location, pace, reason } });
  }
  /** Returns the agent to its own desk (e.g. when it receives work). Running if coming from far away. */
  goToDesk(agentId: string, reason = 'task') {
    const s = this.ensure(agentId);
    const desk = this.deskOf(agentId);
    if (s.location !== desk) this.move(agentId, desk, /^(lounge|meeting|play)/.test(s.location) ? 'run' : 'walk', reason);
  }
  setPaused(agentId: string, paused: boolean) {
    const s = this.ensure(agentId); s.paused = paused;
    this.bus.emit({ type: 'agent.updated', agentId, payload: { paused } });
    if (paused && s.status === 'idle') this.set(agentId, { status: 'paused', caption: 'Paused by owner' });
    if (!paused && s.status === 'paused') this.set(agentId, { status: 'idle', caption: 'Idle' });
  }
  /** Apply a patch for `ms`, then restore the previous state — but only if nothing else touched the agent in the meantime. */
  transient(agentId: string, patch: PresencePatch & { moveTo?: string }, ms: number) {
    const s = this.ensure(agentId);
    const before = { status: s.status, caption: s.caption, location: s.location, taskId: s.taskId };
    if (patch.moveTo) this.move(agentId, patch.moveTo, 'walk', 'conversation');
    this.set(agentId, patch);
    const v = s.version;
    this.later(() => {
      // The walk home must happen even if the agent's *status* changed meanwhile (e.g. it finished a task and celebrated);
      // only a consult in progress (collaborating) manages its own return.
      if (patch.moveTo && s.location === patch.moveTo && s.status !== 'collaborating') this.move(agentId, before.location.startsWith('near:') ? this.deskOf(agentId) : before.location, 'walk', 'returning');
      if (s.version === v) this.set(agentId, { status: before.status, caption: before.caption });
    }, ms);
  }
  /** Show an emotion for `ms`, caused by `reason` (a real event). It fades on its own unless a newer mood replaced it. */
  setMood(agentId: string, mood: AgentPresence['mood'], reason: string | null, ms = 25_000) {
    if (!this.agents.get(agentId)) return;
    const s = this.ensure(agentId); s.mood = mood; s.moodReason = mood ? reason : null; const v = (s.moodVersion = (s.moodVersion ?? 0) + 1);
    this.bus.emit({ type: 'agent.mood_changed', agentId, payload: { mood, reason: s.moodReason } });
    if (mood) this.later(() => { if (s.moodVersion === v) this.setMood(agentId, null, null); }, ms);
  }
  celebrate(agentId: string, caption: string) {
    this.set(agentId, { status: 'celebrating', caption });
    const s = this.ensure(agentId); const v = s.version;
    this.later(() => { if (s.version === v) this.set(agentId, { status: 'idle', caption: 'Idle', taskId: null }); }, this.celebrateMs);
  }
  /** True while any teammate is doing real work: the rest of the team stays at their desks instead of wandering off. */
  teamBusy() { return [...this.states.values()].some((x) => !['idle', 'paused', 'error'].includes(x.status)); }
  private tickIdle() {
    const busy = this.teamBusy();
    const limit = this.settings.get().idleToLoungeSec * 1000;
    for (const [id, since] of this.idleSince) {
      const s = this.states.get(id)!;
      if (s.status === 'idle' && s.location.startsWith('near:') && Date.now() - since > this.dwellMs + 1500) this.goToDesk(id, 'returning'); // never leave an idle agent standing at a colleague's desk
      else if (!busy && s.status === 'idle' && !s.paused && Date.now() - since > limit && s.location.startsWith('desk:')) this.move(id, this.freeLoungeSpot(id), 'walk', 'idle');
      else if (s.status === 'idle' && !s.paused && /^(lounge|play):/.test(s.location) && busy) this.goToDesk(id, 'team busy');
      else if (s.status === 'idle' && !s.paused && /^(lounge|play):/.test(s.location) && Date.now() - (this.placeSince.get(id) ?? since) > this.stayMs(id, s.location)) this.move(id, this.freeLoungeSpot(id), 'walk', 'wander');
    }
  }
}
