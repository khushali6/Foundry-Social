/**
 * Shared office layout. The runtime emits logical locations ("desk:2", "near:3", "meeting:1", "lounge:0");
 * the scene resolves them to world coordinates with `resolveLocation`. Units are ~metres.
 *
 * The office is a loft viewed from an isometric camera looking from +x,+z towards the origin:
 * the brick wall (TV, shelves, vending machine) is the plane x = FLOOR.minX, the glass wall with the skyline is z = FLOOR.minZ,
 * and the two open edges (x = maxX, z = maxZ) are glass railings. +x runs down-right on screen, +z down-left.
 *
 * `facing` is the direction a character looks, as atan2(dx, dz): 0 looks along +z (towards the camera's left), π/2 along +x.
 */
export interface DeskSlot { slot: number; x: number; z: number; rot: number }
export interface Spot { x: number; z: number; facing: number; sit: boolean }

export const FLOOR = { minX: -5, maxX: 10, minZ: -4, maxZ: 9 } as const;

/** Desk frame (rot is always 0 in this layout): 3.0 long along x, 1.3 deep along z; the worker sits behind the far (−z) edge, facing +z. */
export const DESK_SLOTS: DeskSlot[] = [
  // back row (by the windows) and front row, staggered so no worker hides another from the default camera
  { slot: 0, x: -1.0, z: 0.7, rot: 0 },
  { slot: 1, x: 0.9, z: 5.3, rot: 0 },
  { slot: 2, x: 2.75, z: 0.7, rot: 0 },
  { slot: 3, x: 6.5, z: 0.7, rot: 0 },
  { slot: 4, x: 4.6, z: 5.3, rot: 0 },
  { slot: 5, x: 8.3, z: 5.3, rot: 0 },
  { slot: 6, x: -1.6, z: -2.6, rot: 0 },
  { slot: 7, x: 7.8, z: -2.6, rot: 0 },
];
export const DESK_SIZE = { w: 3.0, d: 0.85 } as const;
/** Where the worker sits relative to the desk centre. */
export const SEAT_LOCAL = { x: -0.85, z: -0.62 } as const;

export const MEETING_RUG = { cx: 3.4, cz: -2.45, w: 4.6, d: 2.4 } as const;
export const LOUNGE_SOFA = { x: -4.2, z: 5.1, depth: 1.2, length: 3.0 } as const;
export const TV_UNIT = { x: -4.4, z: 0, length: 3.2 } as const;

const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);
const MEETING_SPOTS: Spot[] = [[1.9, -3.4], [3.4, -3.4], [4.9, -3.4], [1.9, -1.5], [3.4, -1.5], [4.9, -1.5]].map(([x, z]) => ({ x, z, facing: face(x, z, MEETING_RUG.cx, MEETING_RUG.cz), sit: false }));
const LOUNGE_SPOTS: Spot[] = [
  { x: -4.0, z: 4.2, facing: Math.PI / 2, sit: true },
  { x: -4.0, z: 5.1, facing: Math.PI / 2, sit: true },
  { x: -4.0, z: 6.0, facing: Math.PI / 2, sit: true },
  { x: -2.8, z: -0.9, facing: -Math.PI / 2, sit: false },
  { x: -2.8, z: 0.2, facing: -Math.PI / 2, sit: false },
  { x: -2.8, z: 1.3, facing: -Math.PI / 2, sit: false },
];

/** Rotate a desk-local offset (lx, lz) into world space for a desk rotated by `rot` about Y. */
export function deskLocal(slot: number, lx: number, lz: number): { x: number; z: number } {
  const d = DESK_SLOTS[slot % DESK_SLOTS.length];
  return { x: d.x + lx * Math.cos(d.rot) + lz * Math.sin(d.rot), z: d.z - lx * Math.sin(d.rot) + lz * Math.cos(d.rot) };
}
export function deskSeat(slot: number): Spot {
  const d = DESK_SLOTS[slot % DESK_SLOTS.length];
  const p = deskLocal(slot, SEAT_LOCAL.x, SEAT_LOCAL.z);
  return { x: p.x, z: p.z, facing: d.rot, sit: true };
}

export type LocationId = string;

export function resolveLocation(loc: LocationId): Spot {
  const [kind, raw] = loc.split(':');
  const n = Number(raw ?? 0) || 0;
  switch (kind) {
    case 'desk':
      return deskSeat(n);
    case 'near': {
      // Standing at the open (left) end of a colleague's desk, turned towards them.
      const d = DESK_SLOTS[n % DESK_SLOTS.length];
      const p = deskLocal(n, -2.1, -0.15);
      return { x: p.x, z: p.z, facing: Math.PI / 2 + d.rot, sit: false };
    }
    case 'meeting':
      return MEETING_SPOTS[n % MEETING_SPOTS.length];
    case 'lounge':
      return LOUNGE_SPOTS[n % LOUNGE_SPOTS.length];
    default:
      return deskSeat(0);
  }
}
