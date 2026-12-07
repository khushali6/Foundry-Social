import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOUNGE_SPOT_COUNT, LOUNGE_SPOT_KIND, PERSONAS, SMALL_TALK_TOPICS, PLAY_SPOT_COUNT, ZONES, resolveLocation, zoneAt, DESK_SLOTS, PING_PONG, FOOSBALL, BEAN_BAGS } from '@foundry/shared';
import { makeHarness, type Harness } from './helpers.js';
import { BanterService } from '../src/services/banter.js';
import { Crew } from '../src/intel/crew.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });
const ev = (type: string, agentId: string | null, payload: Record<string, unknown>) => h.f.mood.on({ type, agentId, payload } as never);
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('office layout', () => {
  it('names the six studio zones and keeps desks, tables and bean bags from overlapping', () => {
    expect(ZONES.map((z) => z.label)).toEqual(['Main Lounge', 'Creative Corner', 'Research Lounge', 'Production Corner', 'Play Zone', 'Presentation Area']);
    expect(zoneAt(PING_PONG.x, PING_PONG.z)?.id).toBe('play'); expect(zoneAt(FOOSBALL.x, FOOSBALL.z)?.id).toBe('play');
    for (const b of BEAN_BAGS) expect(zoneAt(b.x, b.z)?.id).toBe('lounge');
    const rect = (x: number, z: number, w: number, d: number) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    const hit = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
    const tables = [rect(PING_PONG.x, PING_PONG.z, PING_PONG.w + 1.2, PING_PONG.d), rect(FOOSBALL.x, FOOSBALL.z, FOOSBALL.w, FOOSBALL.d + 1.0)];
    for (const d of DESK_SLOTS) for (const t of tables) expect(hit(rect(d.x, d.z - 0.3, 1.6, 1.4), t)).toBe(false);
    expect(resolveLocation('play:0').x).toBeLessThan(PING_PONG.x); expect(resolveLocation('play:1').x).toBeGreaterThan(PING_PONG.x);
  });
  it('idle agents pair up at a table: someone waiting alone at ping-pong gets an opponent', () => {
    const p = h.f.presence;
    p.move('mira', 'play:0');
    expect(p.freeLoungeSpot()).toBe('play:1');
    p.move('noah', 'play:1');
    const spots = new Set<string>(); for (let i = 0; i < 12; i++) { const s = p.freeLoungeSpot(); spots.add(s); }
    expect([...spots].every((s) => s !== 'play:0' && s !== 'play:1')).toBe(true); // never a spot already in use
    expect(LOUNGE_SPOT_COUNT).toBeGreaterThanOrEqual(9); expect(PLAY_SPOT_COUNT).toBe(4);
  });
});

describe('moods come from real events', () => {
  it('a failed provider call frustrates the agent (with the reason), the next success brings relief', () => {
    ev('model.call_failed', 'noah', { provider: 'Groq', kind: 'timeout' });
    expect(h.f.presence.get('noah')).toMatchObject({ mood: 'frustrated', moodReason: 'Groq timed out' });
    ev('model.call_failed', 'noah', { provider: 'Groq', kind: 'timeout' }); // throttled: no flicker
    ev('model.call_completed', 'noah', { provider: 'Groq' });
    expect(h.f.presence.get('noah')).toMatchObject({ mood: 'relieved', moodReason: 'Groq answered after a failed attempt' });
    expect(h.f.mood.recoveredProvider()).toBe('Groq');
    ev('model.call_completed', 'noah', { provider: 'Groq' }); // a normal success afterwards changes nothing
    expect(h.f.presence.get('noah').mood).toBe('relieved');
  });
  it('ignores non-trouble failures and events without an agent', () => {
    ev('model.call_failed', 'ava', { provider: 'X', kind: 'cancelled' }); ev('model.call_failed', null, { provider: 'X', kind: 'timeout' });
    expect(h.f.presence.get('ava').mood).toBeNull();
  });
  it('the owner decision on an approval sets the requesting agent mood; celebrating reads as pride', async () => {
    const a = h.f.approvals.request({ agentId: 'mira', kind: 'escalation', title: 'Produce the reel', description: 'x', proposedAction: {} } as never);
    h.f.approvals.resolve(a.id, 'approve', undefined); await tick();
    expect(h.f.presence.get('mira')).toMatchObject({ mood: 'happy', moodReason: 'The owner approved “Produce the reel”' });
    const b = h.f.approvals.request({ agentId: 'leo', kind: 'escalation', title: 'Second', description: 'x', proposedAction: {} } as never);
    h.f.approvals.resolve(b.id, 'reject', 'no'); await tick();
    expect(h.f.presence.get('leo').mood).toBe('disappointed');
    h.f.presence.celebrate('bobo', 'Delivered 2 assets'); await tick();
    expect(h.f.presence.get('bobo')).toMatchObject({ mood: 'proud', moodReason: 'Delivered 2 assets' });
  });
  it('moods fade on their own', async () => {
    h.f.presence.setMood('nia', 'focused', 'Feedback from Ava', 20);
    await new Promise((r) => setTimeout(r, 60));
    expect(h.f.presence.get('nia')).toMatchObject({ mood: null, moodReason: null });
  });
});

describe('conversations', () => {
  type F = { pendingApprovals: number; lastDelivered: string | null; recoveredProvider: string | null; projectsToday: number };
  const NONE: F = { pendingApprovals: 0, lastDelivered: null, recoveredProvider: null, projectsToday: 0 };
  const mk = (facts: F = NONE, rand = () => 0.3, killed = () => false) => {
    let t = 1_000_000; const q: { at: number; fn: () => void }[] = [];
    const b = new BanterService(h.f.bus, h.f.presence, h.f.agents, () => facts, killed, () => t, rand, (fn, ms) => { q.push({ at: t + ms, fn }); });
    const advance = (ms: number) => { t += ms; for (const x of q.filter((y) => y.at <= t)) { q.splice(q.indexOf(x), 1); x.fn(); } };
    return { b, advance };
  };
  const listen = () => { const seen: { from: string; to: string; text: string }[] = []; const off = h.f.bus.subscribe((e) => { if (e.type === 'agent.banter') seen.push(e.payload as never); }); return { seen, off }; };

  it('needs two idle colleagues in the lounge or play zone; nobody at their desk is chatting', () => {
    const { b } = mk();
    expect(b.tick()).toBeNull();
    h.f.presence.move('mira', 'lounge:0'); expect(b.tick()).toBeNull();
    h.f.presence.move('noah', 'lounge:1'); expect(b.tick()).toMatchObject({ text: expect.any(String) });
  });
  it('is a real back-and-forth in each person\'s own voice', () => {
    const { b, advance } = mk(); const { seen, off } = listen();
    h.f.presence.move('bobo', 'lounge:6'); h.f.presence.move('noah', 'lounge:3');
    b.tick(); advance(b.lineGapMs * 3); off();
    expect(seen.length).toBe(2);
    expect(seen[0].from).not.toBe(seen[1].from); // A asks, B answers
    const [a, r] = [seen[0].from, seen[1].from];
    const all = (id: string) => JSON.stringify(PERSONAS[id]);
    for (const l of seen) expect(all(l.from)).toContain(l.text.replace(/(Bobo|Noah)/g, '{other}').slice(0, 12)); // every line comes from the speaker's own persona
    expect([a, r].sort()).toEqual(['bobo', 'noah']);
  });
  it('players trash-talk during a game and someone waiting alone invites a colleague over', () => {
    const { b, advance } = mk(NONE, () => 0.1); const { seen, off } = listen();
    h.f.presence.move('leo', 'play:0'); expect(b.tick()).toBeNull(); // waits a little before asking anyone
    advance(b.inviteAfterMs + 1); h.f.presence.move('mira', 'lounge:0');
    const first = b.tick(); expect(first).toMatchObject({ from: 'leo' });
    expect(PERSONAS.leo.invite.map((x) => x.replace('{other}', h.f.agents.get(first!.to)!.name))).toContain(first!.text);
    advance(b.lineGapMs); expect(h.f.presence.get(first!.to).location).toBe('play:1'); // accepted and walked over
    advance(b.globalGapMs); b.tick(); advance(b.lineGapMs * 4); off();
    const game = seen.slice(2); expect(game.length).toBe(2);
    const lines = [...PERSONAS.leo.rally, ...PERSONAS.leo.win, ...PERSONAS.leo.lose, ...Object.values(PERSONAS).flatMap((p) => [...p.rally, ...p.win, ...p.lose])];
    for (const l of game) expect(lines).toContain(l.text);
  });
  it('is rate limited office-wide and per pair, only cites real state, and never writes work messages', () => {
    const { b, advance } = mk({ pendingApprovals: 2, lastDelivered: 'Two-minute window', recoveredProvider: null, projectsToday: 0 }, () => 0.2); const { seen, off } = listen();
    h.f.presence.move('mira', 'lounge:0'); h.f.presence.move('noah', 'lounge:1');
    expect(b.tick()).not.toBeNull(); expect(b.tick()).toBeNull(); // one conversation at a time
    advance(b.globalGapMs + 1); expect(b.tick()).toBeNull(); // same pair still cooling down
    advance(b.pairGapMs); expect(b.tick()).not.toBeNull(); advance(b.lineGapMs * 3); off();
    for (const l of seen) expect(l.text).not.toMatch(/\d+\s*(%|views|likes|followers)/i);
    expect(seen.some((l) => /waiting on the owner|Two-minute window/.test(l.text))).toBe(true); // work talk uses the real facts
    expect(h.f.messages.list({}).length).toBe(0);
  });
  it('stays quiet and keeps everyone at their desks while the team is working', () => {
    const { b } = mk();
    h.f.presence.move('mira', 'lounge:0'); h.f.presence.move('noah', 'lounge:1'); h.f.presence.move('bobo', 'lounge:2');
    new Crew(h.f.presence, h.f.messages, h.f.agents).work('bobo', null, 'thinking', 'Rough ideas');
    expect(h.f.presence.get('bobo').location).toBe(h.f.presence.deskOf('bobo')); // called to work: back at the desk
    expect(b.tick()).toBeNull(); // no small talk while someone works
  });
  it('stops mid-conversation when someone is called to work, and stays silent under the emergency stop', () => {
    const { b, advance } = mk(); const { seen, off } = listen();
    h.f.presence.move('mira', 'lounge:0'); h.f.presence.move('noah', 'lounge:1');
    b.tick(); h.f.presence.set('noah', { status: 'working', caption: 'Research' }); advance(b.lineGapMs * 3); off();
    expect(seen.length).toBe(1);
    const k = mk(NONE, () => 0.3, () => true); expect(k.b.tick()).toBeNull();
  });
});

describe('personalities', () => {
  it('every teammate has a distinct voice, a favourite spot and lines for every topic', () => {
    for (const id of ['mira', 'noah', 'bobo', 'ava', 'nia', 'leo', 'pip']) {
      const p = PERSONAS[id]; expect(p.traits.length).toBeGreaterThan(1);
      for (const t of SMALL_TALK_TOPICS) { expect(p.ask[t].length).toBeGreaterThan(0); expect(p.answer[t].length).toBeGreaterThan(0); }
    }
    const firstLines = Object.values(PERSONAS).map((p) => p.answer.coffee[0]); expect(new Set(firstLines).size).toBe(firstLines.length);
  });
  it('idle agents head for the places they like', () => {
    const p = h.f.presence; p.rand = () => 0.99; // not in the mood for a game
    expect(LOUNGE_SPOT_KIND[Number(p.freeLoungeSpot('noah').split(':')[1])]).toBe('shelves');
    expect(LOUNGE_SPOT_KIND[Number(p.freeLoungeSpot('bobo').split(':')[1])]).toBe('beanbag');
    p.rand = () => 0.01; expect(p.freeLoungeSpot('bobo')).toBe('play:2'); expect(p.freeLoungeSpot('leo')).toBe('play:0'); // foosball vs ping-pong fans
  });
});
