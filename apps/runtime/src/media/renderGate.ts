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
