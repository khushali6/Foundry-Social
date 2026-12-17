/**
 * A whole number from a query string or body field, kept within [min, max]. Anything missing, non-numeric or
 * non-finite falls back to `def`. Request values reach SQL LIMITs and date maths, where NaN crashes the query and a
 * negative LIMIT means "no limit" in SQLite.
 */
export function int(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : def;
}
