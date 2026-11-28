/** Extract the first balanced top-level JSON object from model output (tolerates code fences and surrounding prose). */
export function extractJsonObject(text: string): unknown | undefined {
  const s = text.replace(/^﻿/, '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [s, fenced?.[1]?.trim()].filter((x): x is string => !!x);
  for (const c of candidates) { try { const v = JSON.parse(c); if (v && typeof v === 'object') return v; } catch { /* continue */ } }
  for (const c of candidates) {
    const start = c.indexOf('{'); if (start < 0) continue;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < c.length; i++) {
      const ch = c[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { try { return JSON.parse(c.slice(start, i + 1)); } catch { break; } } }
    }
  }
  return undefined;
}
