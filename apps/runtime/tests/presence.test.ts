import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, waitFor, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); h.f.presence.dwellMs = 30; h.f.presence.celebrateMs = 30; });
afterEach(async () => { await h.cleanup(); });

describe('presence & movement (driven by real events only)', () => {
  it('a handoff walks the sender to the colleague and always back to their own desk, even if their status changes meanwhile', async () => {
    h.f.messages.send({ from: 'noah', to: 'mira', type: 'task_completed', content: 'Finished the research.' });
    expect(h.f.presence.get('noah').location).toBe('near:0'); expect(h.f.presence.get('noah').status).toBe('presenting');
    expect(h.f.presence.get('mira').status).toBe('listening');
    h.f.presence.celebrate('noah', 'Done!'); // status change races the walk-home timer
    await waitFor(() => h.f.presence.get('noah').location === 'desk:1', 3000, 'noah back at desk');
    await waitFor(() => h.f.presence.get('noah').status === 'idle', 3000, 'noah idle'); await waitFor(() => h.f.presence.get('mira').status === 'idle', 3000, 'mira idle');
    const moves = h.events.filter((e) => e.type === 'agent.moved' && e.agentId === 'noah').map((e) => e.payload.to);
    expect(moves).toEqual(['near:0', 'desk:1']);
  });
  it('idle agents drift to the lounge, and are shown as idle (never as working)', async () => {
    h.f.settings.patch({ idleToLoungeSec: 5 });
    (h.f.presence as any).idleSince.set('bobo', Date.now() - 6000); (h.f.presence as any).tickIdle();
    expect(h.f.presence.get('bobo').location).toMatch(/^(lounge|play):/); expect(h.f.presence.get('bobo').status).toBe('idle');
    h.f.presence.goToDesk('bobo', 'task'); const mv = h.events.filter((e) => e.type === 'agent.moved' && e.agentId === 'bobo').at(-1)!; expect(mv.payload).toMatchObject({ to: 'desk:2', pace: 'run' });
  });
  it('status only changes when something real happens: no model/tool/task event means no activity', async () => {
    await new Promise((r) => setTimeout(r, 150));
    expect(h.events.filter((e) => e.type === 'agent.status_changed')).toHaveLength(0);
    expect(h.f.presence.all().every((p) => p.status === 'idle' && p.taskId === null)).toBe(true);
  });
});
