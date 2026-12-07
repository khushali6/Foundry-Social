import type { ModelConfigDto } from '@foundry/shared';

/**
 * "Auto" model routing. Each job is given a tier: cheap work (the wide idea pass, hook drafts, research extraction, vision checks)
 * goes to the cheapest configured model — a local Ollama model counts as free — and quality-critical work (scripts, critique,
 * strategy) to the strongest. Without benchmark data, "strongest" uses list price as the proxy and says so; owners can always pin a
 * model per job instead. Fallbacks follow in the same order.
 */
export type Tier = 'cheap' | 'balanced' | 'best';
export function tierFor(purpose: string | null | undefined): Tier {
  const p = purpose ?? '';
  if (/^(studio\.ideation\.wide|studio\.hooks|studio\.vision|research\.|comments\.|embed)/.test(p)) return 'cheap';
  if (/^(studio\.scripting|studio\.critique|studio\.edit|studio\.plan|research\.opportunities|plan$|campaign\.)/.test(p)) return 'best';
  return 'balanced';
}
type MC = ModelConfigDto & { kind?: string };
/** Estimated price per million tokens (input + 4 × output, a typical generation mix); null when unknown. Local models are free. */
export function priceOf(m: MC): number | null {
  if (m.kind === 'ollama') return 0;
  if (m.inputPricePerM == null && m.outputPricePerM == null) return null;
  return (m.inputPricePerM ?? 0) + 4 * (m.outputPricePerM ?? 0);
}
/** Vision-capable model names (best effort: providers do not report capabilities in a standard way). */
export const VISION_MODEL = /(gpt-4o|gpt-4\.1|gpt-5|o3|o4|claude|gemini|llava|bakllava|vision|qwen2(\.5)?-?vl|pixtral|minicpm-v|moondream|gemma3|llama-?4)/i;

export function autoOrder(models: MC[], tier: Tier, opts: { vision?: boolean } = {}): { ids: string[]; why: string } {
  const pool = opts.vision ? models.filter((m) => VISION_MODEL.test(m.model)) : models;
  if (!pool.length) return { ids: [], why: opts.vision ? 'No configured model looks vision-capable' : 'No models configured' };
  const known = pool.filter((m) => priceOf(m) !== null).sort((a, b) => priceOf(a)! - priceOf(b)!); const unknown = pool.filter((m) => priceOf(m) === null);
  let order: MC[];
  if (tier === 'cheap') order = [...known, ...unknown];
  else if (tier === 'best') { const paid = known.filter((m) => priceOf(m)! > 0).reverse(); const free = known.filter((m) => priceOf(m) === 0); order = [...paid, ...unknown, ...free]; }
  else { const mid = known.length ? known[Math.floor((known.length - 1) / 2)] : null; order = [...(mid ? [mid] : []), ...unknown, ...known.filter((m) => m !== mid)]; }
  const first = order[0];
  const why = tier === 'cheap' ? `cheapest configured model (${first.model}${priceOf(first) === 0 ? ', local and free' : ''})` : tier === 'best' ? `strongest configured model by list price (${first.model}) — price is used as a proxy for capability` : `mid-priced model (${first.model})`;
  return { ids: order.map((m) => m.id), why };
}
