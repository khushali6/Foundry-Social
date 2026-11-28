/**
 * Shared office layout. The runtime emits logical locations ("desk:2", "near:3", "meeting:1", "lounge:0");
 * the 3D scene resolves them to world coordinates with `resolveLocation`. Units are metres. Floor is x∈[-15,15], z∈[-11,11].
 * Characters sit on the −z side of their desk facing +z (towards the default camera).
 */
export interface DeskSlot { slot: number; x: number; z: number; rot: number }
export interface Spot { x: number; z: number; facing: number; sit: boolean }

export const FLOOR = { minX: -15, maxX: 15, minZ: -11, maxZ: 11 } as const;

/**
 * Desk frame: the worker sits on the desk's local +z side facing local −z, monitors sit on the far side facing +z.
 * `rot` turns the whole desk about Y so workers show a 3/4 profile to the default camera (which looks from +x,+z).
 */
export const DESK_SLOTS: DeskSlot[] = [
  { slot: 0, x: -1, z: -6.2, rot: -0.55 },
  { slot: 1, x: -8, z: -1.6, rot: -0.5 },
  { slot: 2, x: -1.2, z: -0.4, rot: -0.6 },
  { slot: 3, x: 6.5, z: -2.2, rot: -0.5 },
  { slot: 4, x: -7.5, z: 5.6, rot: -0.55 },
  { slot: 5, x: 6.5, z: 5.2, rot: -0.6 },
  { slot: 6, x: -1.2, z: 6.2, rot: -0.5 },
  { slot: 7, x: 12.2, z: 1.8, rot: -0.55 },
];

export const MEETING_ROOM = { cx: -11.5, cz: -7.6, w: 6.4, d: 5.4 } as const;
export const MEETING_TABLE = { x: -11.5, z: -7.6 } as const;
export const LOUNGE_AREA = { cx: 11.6, cz: -7.4, w: 6, d: 5 } as const;

const MEETING_SPOTS: Spot[] = [
  { x: -13.1, z: -8.9, facing: Math.PI / 2, sit: true },
  { x: -13.1, z: -6.3, facing: Math.PI / 2, sit: true },
  { x: -9.9, z: -8.9, facing: -Math.PI / 2, sit: true },
  { x: -9.9, z: -6.3, facing: -Math.PI / 2, sit: true },
  { x: -11.5, z: -9.8, facing: 0, sit: true },
  { x: -11.5, z: -5.4, facing: Math.PI, sit: true },
];
const LOUNGE_SPOTS: Spot[] = [
  { x: 10.4, z: -8.6, facing: 0, sit: true },
  { x: 11.8, z: -8.6, facing: 0, sit: true },
  { x: 13.2, z: -8.6, facing: 0, sit: true },
  { x: 11.6, z: -5.8, facing: Math.PI, sit: false },
  { x: 13.4, z: -6.2, facing: Math.PI * 0.8, sit: false },
  { x: 9.8, z: -6.4, facing: Math.PI * 1.2, sit: false },
];

/** Rotate a desk-local offset (lx, lz) into world space for a desk rotated by `rot` about Y. */
export function deskLocal(slot: number, lx: number, lz: number): { x: number; z: number } {
  const d = DESK_SLOTS[slot % DESK_SLOTS.length];
  return { x: d.x + lx * Math.cos(d.rot) + lz * Math.sin(d.rot), z: d.z - lx * Math.sin(d.rot) + lz * Math.cos(d.rot) };
}
export function deskSeat(slot: number): Spot {
  const d = DESK_SLOTS[slot % DESK_SLOTS.length];
  const p = deskLocal(slot, 0, 0.95);
  return { x: p.x, z: p.z, facing: Math.PI + d.rot, sit: true };
}

export type LocationId = string;

export function resolveLocation(loc: LocationId): Spot {
  const [kind, raw] = loc.split(':');
  const n = Number(raw ?? 0) || 0;
  switch (kind) {
    case 'desk':
      return deskSeat(n);
    case 'near': {
      // Standing beside a colleague's desk (to hand over work or give feedback).
      const d = DESK_SLOTS[n % DESK_SLOTS.length];
      const p = deskLocal(n, 1.9, 0.5); // standing beside the colleague's chair, turned towards them
      return { x: p.x, z: p.z, facing: Math.PI / 2 + d.rot + Math.PI * 0.15, sit: false };
    }
    case 'meeting':
      return MEETING_SPOTS[n % MEETING_SPOTS.length];
    case 'lounge':
      return LOUNGE_SPOTS[n % LOUNGE_SPOTS.length];
    default:
      return deskSeat(0);
  }
}
