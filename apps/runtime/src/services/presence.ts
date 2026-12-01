import type { AgentPresence, AgentStatus } from '@foundry/shared';
import type { EventBus } from '../events/eventBus.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { SettingsService } from './settings.js';
import { nowIso } from '../util/ids.js';

export interface PresencePatch { status?: AgentStatus; caption?: string; taskId?: string | null; workflowId?: string | null }
type Internal = AgentPresence & { version: number };

/**
 * Live "what is each agent doing" state. Every transition is emitted as an event; captions are generated from real task / tool data only.
 * Transient states (talking, listening, celebrating) are always triggered by a real message/task event and then decay back.
 */
export class PresenceService {
  private states = new Map<string, Internal>();
  private idleSince = new Map<string, number>();
  private loungeCount = 0;
  /** A lounge spot nobody else is standing or sitting in (round-robin start, so agents spread out). */
  freeLoungeSpot(): string {
    const used = new Set([...this.states.values()].map((x) => x.location));
    for (let k = 0; k < 6; k++) { const spot = `lounge:${(this.loungeCount + k) % 6}`; if (!used.has(spot)) { this.loungeCount += k + 1; return spot; } }
    return `lounge:${this.loungeCount++ % 6}`;
  }
  private timer: NodeJS.Timeout | null = null;
  constructor(private bus: EventBus, private agents: AgentStore, private settings: SettingsService, public dwellMs = 3500, public celebrateMs = 3000) {}

  init() {
    for (const a of this.agents.list()) this.ensure(a.id);
  }
  start() { this.timer = setInterval(() => this.tickIdle(), 4000); this.timer.unref(); }
  stop() { if (this.timer) clearInterval(this.timer); }
  private ensure(agentId: string): Internal {
    let s = this.states.get(agentId);
    if (!s) {
      const a = this.agents.get(agentId);
      s = { agentId, status: 'idle', caption: 'Idle', taskId: null, workflowId: null, location: `desk:${a?.deskSlot ?? 0}`, pace: 'none', since: nowIso(), speech: null, paused: false, version: 0 };
      this.states.set(agentId, s); this.idleSince.set(agentId, Date.now());
    }
    return s;
  }
  get(agentId: string): AgentPresence { const { version: _v, ...p } = this.ensure(agentId); return p; }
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
    const from = s.location; s.location = location; s.pace = pace; // movement is not a status change, so it must not invalidate pending status reverts
    this.bus.emit({ type: 'agent.moved', agentId, taskId: s.taskId, workflowId: s.workflowId, payload: { from, to: location, pace, reason } });
  }
  /** Returns the agent to its own desk (e.g. when it receives work). Running if coming from far away. */
  goToDesk(agentId: string, reason = 'task') {
    const s = this.ensure(agentId);
    const desk = this.deskOf(agentId);
    if (s.location !== desk) this.move(agentId, desk, s.location.startsWith('lounge') || s.location.startsWith('meeting') ? 'run' : 'walk', reason);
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
    const t = setTimeout(() => {
      // The walk home must happen even if the agent's *status* changed meanwhile (e.g. it finished a task and celebrated);
      // only a consult in progress (collaborating) manages its own return.
      if (patch.moveTo && s.location === patch.moveTo && s.status !== 'collaborating') this.move(agentId, before.location.startsWith('near:') ? this.deskOf(agentId) : before.location, 'walk', 'returning');
      if (s.version === v) this.set(agentId, { status: before.status, caption: before.caption });
    }, ms);
    t.unref();
  }
  celebrate(agentId: string, caption: string) {
    this.set(agentId, { status: 'celebrating', caption });
    const s = this.ensure(agentId); const v = s.version;
    const t = setTimeout(() => { if (s.version === v) this.set(agentId, { status: 'idle', caption: 'Idle', taskId: null }); }, this.celebrateMs);
    t.unref();
  }
  private tickIdle() {
    const limit = this.settings.get().idleToLoungeSec * 1000;
    for (const [id, since] of this.idleSince) {
      const s = this.states.get(id)!;
      if (s.status === 'idle' && s.location.startsWith('near:') && Date.now() - since > this.dwellMs + 1500) this.goToDesk(id, 'returning'); // never leave an idle agent standing at a colleague's desk
      else if (s.status === 'idle' && Date.now() - since > limit && s.location.startsWith('desk:')) this.move(id, this.freeLoungeSpot(), 'walk', 'idle');
    }
  }
}
