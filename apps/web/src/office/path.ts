import { DESK_SIZE, DESK_SLOTS, deskLocal, FLOOR, LOUNGE_SOFA, TV_UNIT } from '@foundry/shared';

interface Pt { x: number; z: number }
const CELL = 0.5;
const W = Math.ceil((FLOOR.maxX - FLOOR.minX) / CELL); const H = Math.ceil((FLOOR.maxZ - FLOOR.minZ) / CELL);

/** Static obstacles (oriented boxes) the characters must walk around. */
const boxes: { cx: number; cz: number; hx: number; hz: number; rot: number }[] = [];
for (const d of DESK_SLOTS) { const c = deskLocal(d.slot, 0, 0); boxes.push({ cx: c.x, cz: c.z, hx: DESK_SIZE.w / 2, hz: DESK_SIZE.d / 2, rot: d.rot }); }
boxes.push({ cx: LOUNGE_SOFA.x, cz: LOUNGE_SOFA.z, hx: LOUNGE_SOFA.depth / 2, hz: LOUNGE_SOFA.length / 2, rot: 0 }); // sofa
boxes.push({ cx: -4.4, cz: TV_UNIT.z, hx: 0.5, hz: TV_UNIT.length / 2, rot: 0 }); // media unit
boxes.push({ cx: -4.5, cz: -3.1, hx: 0.5, hz: 0.55, rot: 0 }); // vending machine
boxes.push({ cx: -4.5, cz: 2.55, hx: 0.4, hz: 0.8, rot: 0 }); // bookshelf
boxes.push({ cx: 9.2, cz: 6.3, hx: 0.9, hz: 1.7, rot: 0 }); // crates
boxes.push({ cx: -4.2, cz: 8.3, hx: 0.5, hz: 0.5, rot: 0 }); // lantern

const blockedAt = (x: number, z: number) => boxes.some((b) => {
  const dx = x - b.cx; const dz = z - b.cz; const c = Math.cos(b.rot); const s = Math.sin(b.rot);
  return Math.abs(dx * c - dz * s) < b.hx + 0.3 && Math.abs(dx * s + dz * c) < b.hz + 0.3;
});
const grid = new Uint8Array(W * H);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) grid[j * W + i] = blockedAt(FLOOR.minX + (i + 0.5) * CELL, FLOOR.minZ + (j + 0.5) * CELL) ? 1 : 0;
const toCell = (p: Pt) => ({ i: Math.min(W - 1, Math.max(0, Math.floor((p.x - FLOOR.minX) / CELL))), j: Math.min(H - 1, Math.max(0, Math.floor((p.z - FLOOR.minZ) / CELL))) });
const toWorld = (i: number, j: number): Pt => ({ x: FLOOR.minX + (i + 0.5) * CELL, z: FLOOR.minZ + (j + 0.5) * CELL });
const losClear = (a: Pt, b: Pt) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25); for (let k = 1; k < n; k++) { const t = k / n; if (blockedAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false; } return true; };

/** A* over a 0.5 m grid, then line-of-sight smoothing. Start/goal areas are always walkable (chairs sit inside desk footprints). */
export function findPath(from: Pt, to: Pt): Pt[] {
  if (losClear(from, to)) return [to];
  const s = toCell(from); const g = toCell(to);
  const free = (i: number, j: number) => (Math.abs(i - s.i) <= 3 && Math.abs(j - s.j) <= 3) || (Math.abs(i - g.i) <= 3 && Math.abs(j - g.j) <= 3) || grid[j * W + i] === 0;
  const key = (i: number, j: number) => j * W + i;
  const open: { i: number; j: number; f: number }[] = [{ ...s, f: 0 }]; const came = new Map<number, number>(); const cost = new Map<number, number>([[key(s.i, s.j), 0]]); const closed = new Set<number>();
  while (open.length) {
    open.sort((a, b) => a.f - b.f); const cur = open.shift()!; const ck = key(cur.i, cur.j);
    if (cur.i === g.i && cur.j === g.j) {
      const cells: Pt[] = [to]; let k = ck; while (came.has(k)) { k = came.get(k)!; cells.push(toWorld(k % W, Math.floor(k / W))); }
      cells.reverse(); const out: Pt[] = []; let anchor = from; // smoothing
      for (let n = 1; n < cells.length; n++) if (!losClear(anchor, cells[n])) { out.push(cells[n - 1]); anchor = cells[n - 1]; }
      out.push(to); return out;
    }
    closed.add(ck);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue; const ni = cur.i + di; const nj = cur.j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H || !free(ni, nj)) continue;
      if (di && dj && (!free(cur.i + di, cur.j) || !free(cur.i, cur.j + dj))) continue;
      const nk = key(ni, nj); if (closed.has(nk)) continue;
      const nc = cost.get(ck)! + (di && dj ? 1.414 : 1);
      if (nc < (cost.get(nk) ?? Infinity)) { cost.set(nk, nc); came.set(nk, ck); open.push({ i: ni, j: nj, f: nc + Math.hypot(ni - g.i, nj - g.j) }); }
    }
  }
  return [to];
}
export { blockedAt };
