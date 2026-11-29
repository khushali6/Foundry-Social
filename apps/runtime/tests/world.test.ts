import { describe, expect, it } from 'vitest';
import { DESK_SIZE, DESK_SLOTS, FLOOR, deskLocal, resolveLocation } from '@foundry/shared';

const inside = (p: { x: number; z: number }) => p.x > FLOOR.minX && p.x < FLOOR.maxX && p.z > FLOOR.minZ && p.z < FLOOR.maxZ;

describe('office layout', () => {
  it('keeps every desk, seat and logical location inside the floor', () => {
    for (const d of DESK_SLOTS) {
      expect(inside(deskLocal(d.slot, 0, 0))).toBe(true);
      expect(inside(resolveLocation(`desk:${d.slot}`))).toBe(true);
      expect(inside(resolveLocation(`near:${d.slot}`))).toBe(true);
    }
    for (let i = 0; i < 6; i++) { expect(inside(resolveLocation(`meeting:${i}`))).toBe(true); expect(inside(resolveLocation(`lounge:${i}`))).toBe(true); }
  });
  it('never overlaps two desks', () => {
    for (const a of DESK_SLOTS) for (const b of DESK_SLOTS) {
      if (a.slot >= b.slot) continue;
      const overlapX = Math.abs(a.x - b.x) < DESK_SIZE.w; const overlapZ = Math.abs(a.z - b.z) < DESK_SIZE.d;
      expect(overlapX && overlapZ, `desks ${a.slot} and ${b.slot} overlap`).toBe(false);
    }
  });
  it('seats workers behind their desk, facing it', () => {
    for (const d of DESK_SLOTS) { const s = resolveLocation(`desk:${d.slot}`); expect(s.sit).toBe(true); expect(s.z).toBeLessThan(d.z - DESK_SIZE.d / 2 + 0.01); }
  });
});
