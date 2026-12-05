import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOUNGE_SPOT_COUNT, PLAY_SPOT_COUNT, ZONES, resolveLocation, zoneAt, DESK_SLOTS, PING_PONG, FOOSBALL, BEAN_BAGS } from '@foundry/shared';
import { makeHarness, type Harness } from './helpers.js';
import { BanterService } from '../src/services/banter.js';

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

describe('banter', () => {
  const mk = (facts = { pendingApprovals: 0, lastDelivered: null as string | null, recoveredProvider: null as string | null, projectsToday: 0 }) => {
    let t = 1_000_000; const b = new BanterService(h.f.bus, h.f.presence, h.f.agents, () => facts, () => false, () => t);
    return { b, advance: (ms: number) => { t += ms; } };
  };
  it('needs two idle colleagues in the lounge or play zone; nobody at their desk is chatting', () => {
    const { b } = mk();
    expect(b.tick()).toBeNull(); // everyone at their desk
    h.f.presence.move('mira', 'lounge:0'); expect(b.tick()).toBeNull();
    h.f.presence.move('noah', 'lounge:1'); expect(b.tick()).toMatchObject({ text: expect.any(String) });
  });
  it('is rate limited office-wide and per pair, and only cites real state', () => {
    const { b, advance } = mk({ pendingApprovals: 2, lastDelivered: 'Two-minute window', recoveredProvider: null, projectsToday: 0 });
    h.f.presence.move('mira', 'play:0'); h.f.presence.move('noah', 'play:1');
    const seen: string[] = []; const off = h.f.bus.subscribe((e) => { if (e.type === 'agent.banter') seen.push(String((e.payload as { text: string }).text)); });
    expect(b.tick()).not.toBeNull(); expect(b.tick()).toBeNull(); // global gap
    advance(b.globalGapMs + 1); expect(b.tick()).toBeNull(); // same pair still cooling down
    advance(b.pairGapMs); expect(b.tick()).not.toBeNull();
    off(); expect(seen).toHaveLength(2);
    for (const line of seen) expect(line).not.toMatch(/\d+\s*(%|views|likes|followers)/i); // never invents metrics
    // nothing is written to the work message log
    expect(h.f.messages.list({}).length).toBe(0);
  });
  it('stays silent while the emergency stop is engaged', () => {
    const b = new BanterService(h.f.bus, h.f.presence, h.f.agents, () => ({ pendingApprovals: 0, lastDelivered: null, recoveredProvider: null, projectsToday: 0 }), () => true);
    h.f.presence.move('mira', 'lounge:0'); h.f.presence.move('noah', 'lounge:1');
    expect(b.tick()).toBeNull();
  });
});
