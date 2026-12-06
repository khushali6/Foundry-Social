import { PING_PONG } from '@foundry/shared';

/**
 * Shared timing for the games, so the ball, the table props and the players' swings all agree. Everything is driven by the
 * same three.js clock; nothing here is a real score (the office shows no numbers for games).
 */

/** Where each agent is standing *after arriving* (written by Character every frame; absent while walking). */
export const arrived = new Map<string, string>();
export const playerAt = (loc: string) => { for (const [id, l] of arrived) if (l === loc) return id; return null; };
export const tableLive = (first: 0 | 2) => !!playerAt(`play:${first}`) && !!playerAt(`play:${first + 1}`);

const STROKE = 0.85; // seconds for the ball to cross the table
const RALLY = 9; // seconds of play, then a short pause after the point
const PAUSE = 2.6;
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export interface Rally { live: boolean; /** 0..1 along the current stroke */ s: number; /** 0 = ball travelling from play:0 to play:1 */ dir: 0 | 1; stroke: number; /** who won the last point (during the pause) */ winner: 0 | 1; }
export function rally(t: number): Rally {
  const cycle = RALLY + PAUSE; const n = Math.floor(t / cycle); const u = t - n * cycle;
  if (u > RALLY) return { live: false, s: 0, dir: 0, stroke: 0, winner: hash(n) < 0.5 ? 0 : 1 };
  const stroke = Math.floor(u / STROKE); const s = (u - stroke * STROKE) / STROKE;
  return { live: true, s, dir: (stroke % 2) as 0 | 1, stroke: n * 100 + stroke, winner: 0 };
}
const H = 0.76;
const xA = PING_PONG.x - PING_PONG.w / 2 - 0.15, xB = PING_PONG.x + PING_PONG.w / 2 + 0.15;
/** Ball position for a ping-pong rally: an arc that bounces once on the far half. */
export function pingPongBall(r: Rally): [number, number, number] {
  const from = r.dir === 0 ? xA : xB, to = r.dir === 0 ? xB : xA; const x = from + (to - from) * r.s;
  const zFrom = PING_PONG.z + (hash(r.stroke) - 0.5) * 0.9, zTo = PING_PONG.z + (hash(r.stroke + 1) - 0.5) * 0.9;
  const z = zFrom + (zTo - zFrom) * r.s;
  const b = 0.68; // bounce point
  const y = r.s < b ? lerpArc(1.0, H + 0.02, 1.22, r.s / b) : lerpArc(H + 0.02, 1.02, 1.12, (r.s - b) / (1 - b));
  return [x, y, z];
}
function lerpArc(y0: number, y1: number, apex: number, u: number) { const lin = y0 + (y1 - y0) * u; return lin + (apex - Math.max(y0, y1)) * 4 * u * (1 - u); }
/** 0..1 swing intensity for the player at ping-pong end `end`: peaks when the ball reaches them. */
export function swingFor(end: 0 | 1, r: Rally): number {
  if (!r.live) return 0;
  const arriving = r.dir !== end; // ball travelling towards this player
  const d = arriving ? 1 - r.s : r.s; // distance in stroke-time from the hit
  return Math.exp(-((d / 0.16) ** 2));
}
/** Sideways step a player makes to meet the ball. */
export function reachZ(end: 0 | 1, r: Rally) {
  if (!r.live) return 0;
  const arriving = r.dir !== end; const target = pingPongBall({ ...r, s: arriving ? 1 : 0 })[2] - PING_PONG.z;
  return target * (arriving ? Math.min(1, r.s * 1.3) : 1 - r.s) * 0.8;
}
