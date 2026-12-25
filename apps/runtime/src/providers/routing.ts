import type { ModelConfigDto } from '@ovelle/shared';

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

/** Models that cannot write scripts (safety classifiers, speech, embeddings, image/video, tool-only agents): never used as a writer. */
export const NOT_A_WRITER = /guard|whisper|tts|playai|orpheus|embed|moderation|dall-e|gpt-image|imagen|veo|compound|allam|rerank|clip\b/i;
/** Rough writing strength for ordering discovered models (lower is better). A list of known names, not a benchmark; unknown names go last. */
const WRITER_ORDER = [/gpt-oss-120b/i, /llama-3\.3-70b/i, /kimi-k2/i, /qwen3-32b|qwen-?3[:-]?32b/i, /llama-4-maverick/i, /deepseek-r1|deepseek-v3/i, /llama-4-scout/i, /qwen2\.5[:-]?(72|32)b|qwen2\.5-coder[:-]?32b/i, /gpt-oss-20b/i, /gemma2?-?9b|gemma3[:-]?(12|27)b/i, /qwen2\.5[:-]?(14|7)b|qwen3[:-]?(14|8)b/i, /llama-3\.1-8b|llama3\.[12]/i, /mistral|phi/i];
export function writerRank(model: string): number { const i = WRITER_ORDER.findIndex((re) => re.test(model)); return i < 0 ? WRITER_ORDER.length : i; }
