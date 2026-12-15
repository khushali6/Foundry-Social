import fs from 'node:fs';
import os from 'node:os';

/**
 * One process-wide queue for heavy ffmpeg work (assembly, transcoding, frame grabs, audio extraction).
 * On a shared server every user's renders wait their turn here, so a burst of videos cannot starve the rest of
 * the app. FOUNDRY_MAX_RENDERS overrides the default (CPU cores minus two, at least one).
 */
const LIMIT = Math.max(1, Number(process.env.FOUNDRY_MAX_RENDERS) || os.cpus().length - 2);
let active = 0;
const waiting: (() => void)[] = [];

export function renderQueue() { return { active, waiting: waiting.length, limit: LIMIT }; }

export async function withRender<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= LIMIT) await new Promise<void>((r) => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

/**
 * FFmpeg runs at a lower CPU priority (nice 10) where `nice` exists, so renders give way to web requests and to other
 * users' lighter work. FOUNDRY_RENDER_NICE=0 turns this off.
 */
const NICE = process.env.FOUNDRY_RENDER_NICE !== '0' && process.platform !== 'win32' && ['/usr/bin/nice', '/bin/nice'].some((p) => fs.existsSync(p));
export const FFMPEG: [string, ...string[]] = NICE ? ['nice', '-n', '10', 'ffmpeg'] : ['ffmpeg'];
