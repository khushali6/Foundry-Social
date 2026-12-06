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
/** Real-scale workstations (metres): 1.6 × 0.8 m desks, two staggered rows so no worker hides another from the default camera. */
export const DESK_SLOTS: DeskSlot[] = [
  { slot: 0, x: -1.2, z: 1.0, rot: 0 },
  { slot: 1, x: 0.8, z: 4.6, rot: 0 },
  { slot: 2, x: 2.8, z: 1.0, rot: 0 },
  { slot: 3, x: 6.8, z: 1.0, rot: 0 },
  { slot: 4, x: 4.8, z: 4.6, rot: 0 },
  { slot: 5, x: 8.4, z: 4.6, rot: 0 },
  { slot: 6, x: -1.6, z: -2.4, rot: 0 },
  { slot: 7, x: 8.2, z: -2.4, rot: 0 },
  { slot: 8, x: 0.6, z: 7.8, rot: 0 },
  { slot: 9, x: 0.2, z: -2.6, rot: 0 },
];
export const DESK_SIZE = { w: 1.6, d: 0.8 } as const;
/** Where the worker sits relative to the desk centre: just behind the near edge, so seated hands rest on the desktop. */
export const SEAT_LOCAL = { x: 0, z: -0.44 } as const;

export const MEETING_RUG = { cx: 3.4, cz: -2.3, w: 4.2, d: 2.6 } as const;
export const LOUNGE_SOFA = { x: -4.0, z: 5.0, depth: 1.0, length: 2.3 } as const;
export const TV_UNIT = { x: -4.4, z: 0.6, length: 2.0 } as const;

const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);
const MEETING_SPOTS: Spot[] = [[2.5, -3.15], [4.3, -3.15], [2.5, -1.45], [4.3, -1.45], [1.6, -2.3], [5.2, -2.3]].map(([x, z]) => ({ x, z, facing: face(x, z, MEETING_RUG.cx, MEETING_RUG.cz), sit: false }));
/** Bean bags in the Main Lounge, in front of the sofa. */
export const BEAN_BAGS: { x: number; z: number; color: string }[] = [{ x: -3.1, z: 7.9, color: '#e0784f' }, { x: -1.8, z: 8.15, color: '#5f8fb8' }, { x: -0.7, z: 7.55, color: '#9aa86a' }];
/** Play Zone: a ping-pong table (long axis along x) and a foosball table. */
export const PING_PONG = { x: 4.4, z: 7.95, w: 2.74, d: 1.525 } as const;
export const FOOSBALL = { x: 8.0, z: 7.9, w: 1.2, d: 0.72 } as const;
const LOUNGE_SPOTS: Spot[] = [
  { x: -3.75, z: 4.45, facing: Math.PI / 2, sit: true },
  { x: -3.75, z: 5.55, facing: Math.PI / 2, sit: true },
  { x: -2.1, z: 6.6, facing: Math.PI, sit: false },
  { x: -2.9, z: -0.4, facing: -Math.PI / 2, sit: false },
  { x: -2.9, z: 0.6, facing: -Math.PI / 2, sit: false },
  { x: -2.9, z: 1.6, facing: -Math.PI / 2, sit: false },
  ...BEAN_BAGS.map((b) => ({ x: b.x, z: b.z - 0.05, facing: Math.atan2(-3.0 - b.x, 5.0 - b.z), sit: true })),
];
export const LOUNGE_SPOT_COUNT = LOUNGE_SPOTS.length;
/** What kind of seat each lounge spot is, so a teammate can head for the one they like. */
export const LOUNGE_SPOT_KIND: ('sofa' | 'shelves' | 'beanbag')[] = ['sofa', 'sofa', 'sofa', 'shelves', 'shelves', 'shelves', ...BEAN_BAGS.map(() => 'beanbag' as const)];
/** Pairs of opposing positions: ping-pong ends (0, 1) and the two sides of the foosball table (2, 3). */
const PLAY_SPOTS: Spot[] = [
  { x: PING_PONG.x - PING_PONG.w / 2 - 0.45, z: PING_PONG.z, facing: Math.PI / 2, sit: false },
  { x: PING_PONG.x + PING_PONG.w / 2 + 0.45, z: PING_PONG.z, facing: -Math.PI / 2, sit: false },
  { x: FOOSBALL.x, z: FOOSBALL.z - FOOSBALL.d / 2 - 0.4, facing: 0, sit: false },
  { x: FOOSBALL.x, z: FOOSBALL.z + FOOSBALL.d / 2 + 0.4, facing: Math.PI, sit: false },
];
export const PLAY_SPOT_COUNT = PLAY_SPOTS.length;

/** Named areas of the studio. Purely spatial: they tell people where things happen, they do not drive behaviour. */
export interface Zone { id: string; label: string; x0: number; z0: number; x1: number; z1: number; labelAt: { x: number; z: number }; color: string }
export const ZONES: Zone[] = [
  { id: 'lounge', label: 'Main Lounge', x0: -5, z0: 3.4, x1: -0.2, z1: 9, labelAt: { x: -2.4, z: 6.95 }, color: '#e0a36b' },
  { id: 'creative', label: 'Creative Corner', x0: -2.2, z0: 0, x1: 3.8, z1: 2.2, labelAt: { x: 0.8, z: 2.55 }, color: '#c49bff' },
  { id: 'research', label: 'Research Lounge', x0: -5, z0: -4, x1: -0.6, z1: 3.4, labelAt: { x: -3.55, z: -3.2 }, color: '#7cc6e8' },
  { id: 'production', label: 'Production Corner', x0: 6, z0: 0, x1: 10, z1: 5.6, labelAt: { x: 8.3, z: 2.95 }, color: '#6fd3a8' },
  { id: 'play', label: 'Play Zone', x0: 2.6, z0: 6.6, x1: 10, z1: 9, labelAt: { x: 6.4, z: 6.75 }, color: '#ffb36b' },
  { id: 'presentation', label: 'Presentation Area', x0: 1.3, z0: -4, x1: 5.5, z1: -0.8, labelAt: { x: 3.4, z: -0.62 }, color: '#f2d27a' },
];
export function zoneAt(x: number, z: number): Zone | null { return ZONES.find((zn) => x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) ?? null; }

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

/** Standing spot beside colleague n's chair; side 0 = their left, 1 = their right (so two visitors never overlap). */
export function nearSpot(n: number, side: 0 | 1): Spot {
  const d = DESK_SLOTS[n % DESK_SLOTS.length]; const k = side ? 1 : -1;
  const p = deskLocal(n, k * 0.62, -0.62);
  return { x: p.x, z: p.z, facing: d.rot - k * (Math.PI / 2 + 0.35), sit: false };
}

export function resolveLocation(loc: LocationId): Spot {
  const [kind, raw] = loc.split(':');
  const n = Number(raw ?? 0) || 0;
  switch (kind) {
    case 'desk':
      return deskSeat(n);
    case 'near': {
      // Standing beside a colleague's chair, turned towards them.
      return nearSpot(n, 0);
    }
    case 'meeting':
      return MEETING_SPOTS[n % MEETING_SPOTS.length];
    case 'lounge':
      return LOUNGE_SPOTS[n % LOUNGE_SPOTS.length];
    case 'play':
      return PLAY_SPOTS[n % PLAY_SPOTS.length];
    default:
      return deskSeat(0);
  }
}
