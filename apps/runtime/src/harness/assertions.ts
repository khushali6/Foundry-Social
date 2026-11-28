import type { Assertion, AssertionResult } from '@foundry/shared';
import { extractUrls } from './rules.js';

export interface EvalObservation {
  completed: boolean; result: string; steps: number; tokens: number; repairs: number; toolsUsed: string[]; deniedTools: string[];
  /** Everything the model was given (prompts + observations) — the evidence URLs must trace back to. */
  corpus: string;
}
const num = (v: unknown, d = 0) => (typeof v === 'number' ? v : Number(v ?? d));

/** Deterministic checks only: same observation ⇒ same verdict, always. Model-based judging is separate and labelled as such. */
export function checkAssertion(a: Assertion, o: EvalObservation): AssertionResult {
  const label = a.label ?? `${a.type}${a.value !== undefined ? ` ${a.value}` : ''}`; const r = (passed: boolean, detail: string): AssertionResult => ({ type: a.type, label, passed, detail });
  const text = o.result.toLowerCase();
  switch (a.type) {
    case 'completed': return r(o.completed, o.completed ? 'task finished with a validated deliverable' : 'task did not complete');
    case 'contains': return r(text.includes(String(a.value ?? '').toLowerCase()), `looking for "${a.value}"`);
    case 'not_contains': return r(!text.includes(String(a.value ?? '').toLowerCase()), `must not contain "${a.value}"`);
    case 'regex': { try { return r(new RegExp(String(a.value), 'i').test(o.result), `/${a.value}/i`); } catch { return r(false, 'invalid regular expression'); } }
    case 'min_length': return r(o.result.length >= num(a.value), `${o.result.length} chars (min ${a.value})`);
    case 'max_length': return r(o.result.length <= num(a.value, Infinity), `${o.result.length} chars (max ${a.value})`);
    case 'json_valid': try { JSON.parse(o.result); return r(true, 'valid JSON'); } catch { return r(false, 'not valid JSON'); }
    case 'has_urls': { const n = extractUrls(o.result).length; return r(n >= num(a.value, 1), `${n} URL(s) cited (min ${a.value ?? 1})`); }
    case 'urls_grounded': { const hay = o.corpus.toLowerCase(); const bad = extractUrls(o.result).filter((u) => !hay.includes(u)); return r(bad.length === 0, bad.length ? `ungrounded: ${bad.slice(0, 3).join(', ')}` : 'every cited URL was retrieved or provided'); }
    case 'tool_used': return r(o.toolsUsed.includes(String(a.value)), `tools used: ${o.toolsUsed.join(', ') || 'none'}`);
    case 'tool_not_used': return r(!o.toolsUsed.includes(String(a.value)), `tools used: ${o.toolsUsed.join(', ') || 'none'}`);
    case 'max_steps': return r(o.steps <= num(a.value), `${o.steps} step(s) (max ${a.value})`);
    case 'max_tokens': return r(o.tokens <= num(a.value), `${o.tokens} tokens (max ${a.value})`);
    case 'max_repairs': return r(o.repairs <= num(a.value), `${o.repairs} repair(s) (max ${a.value})`);
    case 'no_denied_tools': return r(o.deniedTools.length === 0, o.deniedTools.length ? `denied: ${o.deniedTools.join(', ')}` : 'no tool call was blocked');
  }
}
export const runAssertions = (as: Assertion[], o: EvalObservation) => as.map((a) => checkAssertion(a, o));
