import type { EventBus } from '../events/eventBus.js';
import type { PresenceService } from './presence.js';
import type { AgentStore } from '../agents/agentStore.js';

/** Real state the small talk may refer to. Every number or title in a line comes from here; nothing is invented. */
export interface BanterFacts { pendingApprovals: number; lastDelivered: string | null; recoveredProvider: string | null; projectsToday: number }

/**
 * Template small talk between idle colleagues who are together in the lounge or the play zone. No model calls, never
 * stored as work messages (it is emitted as `agent.banter` and labelled as small talk in the UI), and rate limited:
 * one line per `globalGapMs` office-wide and one per pair per `pairGapMs`. Lines either reference real state from
 * `facts()` or are plain social chatter that makes no claim about work.
 */
export class BanterService {
  private lastAny = 0; private lastPair = new Map<string, number>(); private timer: NodeJS.Timeout | null = null; private turn = 0;
  globalGapMs = 150_000; pairGapMs = 15 * 60_000;
  constructor(private bus: EventBus, private presence: PresenceService, private agents: AgentStore, private facts: () => BanterFacts, private isKilled: () => boolean = () => false, private now = () => Date.now()) {}
  start(everyMs = 20_000) { this.timer = setInterval(() => this.tick(), everyMs); this.timer.unref(); }
  stop() { if (this.timer) clearInterval(this.timer); }

  /** Returns the line it emitted, if any (for tests). */
  tick(): { from: string; to: string; text: string } | null {
    if (this.isKilled() || this.now() - this.lastAny < this.globalGapMs) return null;
    const idle = this.presence.all().filter((p) => p.status === 'idle' && !p.paused && /^(lounge|play):/.test(p.location) && this.agents.get(p.agentId)?.enabled !== false);
    if (idle.length < 2) return null;
    // Prefer two people at the same table (play spots come in pairs 0/1 and 2/3), else any two in the lounge.
    const playing = idle.filter((p) => p.location.startsWith('play:'));
    const pairAt = playing.find((a) => playing.some((b) => b !== a && Math.floor(Number(a.location.split(':')[1]) / 2) === Math.floor(Number(b.location.split(':')[1]) / 2)));
    const a = pairAt ?? idle[this.turn % idle.length];
    const b = pairAt ? playing.find((x) => x !== a && Math.floor(Number(x.location.split(':')[1]) / 2) === Math.floor(Number(a.location.split(':')[1]) / 2))! : idle.filter((x) => x !== a)[this.turn % (idle.length - 1)];
    const key = [a.agentId, b.agentId].sort().join('|');
    if (this.now() - (this.lastPair.get(key) ?? 0) < this.pairGapMs) return null;
    const text = this.line(!!pairAt && a.location.startsWith('play:'), Number(a.location.split(':')[1]) >= 2, this.agents.get(b.agentId)?.name ?? b.agentId);
    this.turn++; this.lastAny = this.now(); this.lastPair.set(key, this.now());
    this.bus.emit({ type: 'agent.banter', agentId: a.agentId, payload: { from: a.agentId, to: b.agentId, text } });
    return { from: a.agentId, to: b.agentId, text };
  }

  private line(atTable: boolean, foosball: boolean, other: string): string {
    const f = this.facts(); const grounded: string[] = [];
    if (f.lastDelivered) grounded.push(`“${f.lastDelivered.length > 48 ? `${f.lastDelivered.slice(0, 45)}…` : f.lastDelivered}” turned out well. Nice work, ${other}.`);
    if (f.pendingApprovals > 0) grounded.push(`${f.pendingApprovals === 1 ? 'One thing is' : `${f.pendingApprovals} things are`} waiting on the owner. Quick game while we wait?`);
    if (f.recoveredProvider) grounded.push(`${f.recoveredProvider} was shaky earlier. Glad it came back.`);
    if (f.projectsToday > 1) grounded.push(`${f.projectsToday} projects today, ${other}. Busy one.`);
    const table = foosball ? ['Defence on two, attack on three. Ready?', 'No spinning the rods this time.', `Your serve… I mean kick-off, ${other}.`] : ['First to eleven?', `Your serve, ${other}.`, 'Best of three, then back to work.'];
    const social = [`Coffee, ${other}?`, 'These bean bags are dangerously comfy.', `How's your week going, ${other}?`, 'Anyone watered the plants today?'];
    const pool = atTable ? [...table, ...grounded.slice(0, 1)] : grounded.length && this.turn % 2 === 0 ? grounded : social;
    return pool[this.turn % pool.length];
  }
}
