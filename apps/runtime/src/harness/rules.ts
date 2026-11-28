import type { FinalRule } from '@foundry/shared';

const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g;
const norm = (u: string) => u.replace(/[.,;:!?]+$/, '').replace(/\/+$/, '').toLowerCase();
export const extractUrls = (t: string) => [...new Set((t.match(URL_RE) ?? []).map(norm))];

export interface RuleContext { result: string; webToolsUsed: boolean; /** Everything the model has seen so far (prompts + tool observations). */ corpus: string }
export interface RuleOutcome { rejects: string[]; warns: string[] }

/** Deterministic checks on the *actual deliverable* — not on what the agent claims about it. */
export function evaluateRules(rules: FinalRule[], c: RuleContext): RuleOutcome {
  const out: RuleOutcome = { rejects: [], warns: [] };
  const hay = c.corpus.toLowerCase();
  for (const r of rules) {
    if (r.when === 'web_tools_used' && !c.webToolsUsed) continue;
    let fail: string | null = null;
    switch (r.type) {
      case 'min_length': if (c.result.trim().length < (r.value ?? 0)) fail = `result is shorter than ${r.value} characters`; break;
      case 'max_length': if (c.result.length > (r.value ?? Infinity)) fail = `result is longer than ${r.value} characters`; break;
      case 'require_urls': { const n = extractUrls(c.result).length; if (n < (r.value ?? 1)) fail = `result cites ${n} source URL(s); at least ${r.value ?? 1} required`; break; }
      case 'urls_grounded': {
        const ungrounded = extractUrls(c.result).filter((u) => !hay.includes(u));
        if (ungrounded.length) fail = `these URLs were never retrieved or provided, so they cannot be cited: ${ungrounded.slice(0, 5).join(', ')}`;
        break;
      }
      case 'require_headings': { const missing = (r.names ?? []).filter((n) => !new RegExp(`^#{1,6}\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'im').test(c.result)); if (missing.length) fail = `missing required heading(s): ${missing.join(', ')}`; break; }
      case 'no_placeholder': if (/(\blorem ipsum\b|\[insert[^\]]*\]|\bTODO\b|\bTBD\b|<placeholder>)/i.test(c.result)) fail = 'result contains placeholder text'; break;
      case 'json_valid': try { JSON.parse(c.result); } catch { fail = 'result is not valid JSON'; } break;
    }
    if (fail) (r.severity === 'warn' ? out.warns : out.rejects).push(fail);
  }
  return out;
}
