import { SMALL_TALK_TOPICS, personaOf, type SmallTalkTopic } from '@foundry/shared';
import type { EventBus } from '../events/eventBus.js';
import type { PresenceService } from './presence.js';
import type { AgentStore } from '../agents/agentStore.js';

/** Real state the small talk may refer to. Every number or title in a line comes from here; nothing is invented. */
export interface BanterFacts { pendingApprovals: number; lastDelivered: string | null; recoveredProvider: string | null; projectsToday: number }
export interface BanterLine { from: string; to: string; text: string }
type Schedule = (fn: () => void, ms: number) => void;
const pick = <T,>(xs: T[], r: number): T => xs[Math.min(xs.length - 1, Math.floor(r * xs.length))];

/**
 * Office conversations between idle colleagues, in each person's own voice (see PERSONAS). Two-line exchanges, kept rare:
 * small talk in the lounge, trash talk during a game, an invite from someone waiting alone at a table (who then walks
 * over), or a remark about real work news (`facts()`), never made-up results.
 *
 * Template lines only: no model calls, never stored as work messages (emitted as `agent.banter`, labelled as small talk in
 * the UI). Rate limited: one conversation at a time, `globalGapMs` between conversations, `pairGapMs` per pair. Silent
 * while the emergency stop is engaged or while anyone on the team is working, and real work news is preferred over small talk.
 */
export class BanterService {
  private lastAny = 0; private lastPair = new Map<string, number>(); private lastTopic = new Map<string, SmallTalkTopic>();
  private lonelySince = new Map<string, number>(); private busyUntil = 0; private timer: NodeJS.Timeout | null = null;
  globalGapMs = 120_000; pairGapMs = 10 * 60_000; lineGapMs = 5500; inviteAfterMs = 20_000;
  constructor(private bus: EventBus, private presence: PresenceService, private agents: AgentStore, private facts: () => BanterFacts, private isKilled: () => boolean = () => false,
    private now = () => Date.now(), private rand = Math.random, private schedule: Schedule = (fn, ms) => { setTimeout(fn, ms).unref(); }) {}
  start(everyMs = 5000) { this.timer = setInterval(() => this.tick(), everyMs); this.timer.unref(); }
  stop() { if (this.timer) clearInterval(this.timer); }
  private name(id: string) { return this.agents.get(id)?.name ?? id; }

  /** Starts at most one conversation; returns its first line (the rest follow `lineGapMs` apart). */
  tick(): BanterLine | null {
    if (this.isKilled() || this.presence.teamBusy() || this.now() < this.busyUntil || this.now() - this.lastAny < this.globalGapMs) return null;
    const idle = this.presence.all().filter((p) => p.status === 'idle' && !p.paused && this.agents.get(p.agentId)?.enabled !== false);
    const around = idle.filter((p) => /^(lounge|play):/.test(p.location));
    const at = (loc: string) => around.find((p) => p.location === loc);

    // 1. A game in progress: trash talk between the two players.
    for (const t of [0, 2]) {
      const a = at(`play:${t}`), b = at(`play:${t + 1}`);
      if (a && b && this.coolDown(a.agentId, b.agentId, 'game')) return this.game(a.agentId, b.agentId);
    }
    // 2. Someone waiting alone at a table: invite an idle colleague (rival first, then the most playful), who may walk over.
    for (const t of [0, 2]) {
      const a = at(`play:${t}`), b = at(`play:${t + 1}`); const lone = a && !b ? a : b && !a ? b : null;
      const key = `play:${t}`;
      if (!lone) { this.lonelySince.delete(key); continue; }
      const since = this.lonelySince.get(key) ?? (this.lonelySince.set(key, this.now()), this.now());
      if (this.now() - since < this.inviteAfterMs) continue;
      const free = idle.filter((p) => !p.location.startsWith('play:') && p.agentId !== lone.agentId);
      if (!free.length) continue;
      const me = personaOf(lone.agentId);
      const guest = free.find((p) => p.agentId === me.rival) ?? [...free].sort((x, y) => personaOf(y.agentId).playful - personaOf(x.agentId).playful)[0];
      this.lonelySince.set(key, this.now());
      return this.invite(lone.agentId, lone.location, guest.agentId);
    }
    // 3. Two people in the lounge: small talk, or a word about real work.
    const lounge = around.filter((p) => p.location.startsWith('lounge:'));
    if (lounge.length < 2) return null;
    const order = lounge.map((p) => ({ p, k: this.rand() })).sort((x, y) => x.k - y.k).map((x) => x.p);
    for (const a of order) for (const b of order) if (a !== b && this.coolDown(a.agentId, b.agentId)) return this.chat(a.agentId, b.agentId);
    return null;
  }

  private coolDown(a: string, b: string, kind = 'talk') { return this.now() - (this.lastPair.get(`${kind}:${[a, b].sort().join('|')}`) ?? -Infinity) >= this.pairGapMs; }

  private game(a: string, b: string) {
    const A = personaOf(a), B = personaOf(b); const aWins = this.rand() < 0.5;
    // One remark and one reply: a short, plausible exchange rather than a scripted play-by-play.
    const lines: BanterLine[] = aWins
      ? [{ from: b, to: a, text: pick(B.rally, this.rand()) }, { from: a, to: b, text: pick(A.win, this.rand()) }]
      : [{ from: a, to: b, text: pick(A.rally, this.rand()) }, { from: b, to: a, text: pick(B.win, this.rand()) }];
    return this.run(a, b, lines, 'game');
  }

  private invite(host: string, hostSpot: string, guest: string) {
    const H = personaOf(host), G = personaOf(guest); const yes = this.rand() < G.playful + 0.3;
    const lines: BanterLine[] = [{ from: host, to: guest, text: this.fill(pick(H.invite, this.rand()), guest) }, { from: guest, to: host, text: pick(yes ? G.accept : G.decline, this.rand()) }];
    const first = this.run(host, guest, lines, 'invite');
    if (yes) { const n = Number(hostSpot.split(':')[1]); const spot = `play:${n % 2 ? n - 1 : n + 1}`; this.schedule(() => { const p = this.presence.get(guest); if (p.status === 'idle' && !p.paused && !this.isKilled()) this.presence.move(guest, spot, 'walk', 'game'); }, this.lineGapMs); }
    return first;
  }

  private chat(a: string, b: string) {
    const A = personaOf(a), B = personaOf(b); const work = this.workLine(b);
    if (work && this.rand() < 0.7) return this.run(a, b, [{ from: a, to: b, text: work }, { from: b, to: a, text: pick(B.workReply, this.rand()) }]);
    const key = [a, b].sort().join('|'); const last = this.lastTopic.get(key);
    const topics = SMALL_TALK_TOPICS.filter((t) => t !== last); const topic = pick(topics, this.rand()); this.lastTopic.set(key, topic);
    return this.run(a, b, [
      { from: a, to: b, text: this.fill(pick(A.ask[topic], this.rand()), b) },
      { from: b, to: a, text: this.fill(pick(B.answer[topic], this.rand()), a) },
    ]);
  }

  /** A remark about real state, or null if there is nothing real to mention. */
  private workLine(other: string): string | null {
    const f = this.facts(); const o: string[] = []; const n = this.name(other);
    if (f.lastDelivered) o.push(`“${f.lastDelivered.length > 48 ? `${f.lastDelivered.slice(0, 45)}…` : f.lastDelivered}” came out well, ${n}.`);
    if (f.pendingApprovals > 0) o.push(`${f.pendingApprovals === 1 ? 'One plan is' : `${f.pendingApprovals} plans are`} waiting on the owner's approval.`);
    if (f.recoveredProvider) o.push(`${f.recoveredProvider} was shaky earlier. Glad it came back.`);
    if (f.projectsToday > 1) o.push(`${f.projectsToday} projects today, ${n}. Busy one.`);
    return o.length ? pick(o, this.rand()) : null;
  }
  private fill(s: string, other: string) { return s.replace(/\{other\}/g, this.name(other)); }

  private run(a: string, b: string, lines: BanterLine[], kind = 'talk'): BanterLine {
    const t = this.now(); this.lastAny = t; this.lastPair.set(`${kind}:${[a, b].sort().join('|')}`, t); this.busyUntil = t + lines.length * this.lineGapMs;
    const say = (l: BanterLine) => this.bus.emit({ type: 'agent.banter', agentId: l.from, payload: { ...l } });
    say(lines[0]); let stopped = false;
    lines.slice(1).forEach((l, i) => this.schedule(() => {
      // stop mid-conversation if the emergency stop is engaged or either of them was called away to work
      if (stopped || this.isKilled() || [l.from, l.to].some((id) => this.presence.get(id).status !== 'idle')) { stopped = true; this.busyUntil = 0; return; }
      say(l);
    }, (i + 1) * this.lineGapMs));
    return lines[0];
  }
}
