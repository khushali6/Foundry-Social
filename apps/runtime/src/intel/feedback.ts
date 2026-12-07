import type { FeedbackDto, FeedbackLesson } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { neutralize } from '../security/untrusted.js';
import { jaccard, tokens } from './text.js';

/** What a note is about, so repeated feedback ("hook too slow", "weak opening") is counted together. First match wins. */
const AREAS: [string, RegExp][] = [
  ['hook', /\b(hook|opening|open with|first (line|second|seconds|frame)|intro|grab)/i],
  ['claims', /\b(claim|promise|guarantee|evidence|proof|not true|exaggerat|overstat)/i],
  ['tone', /\b(tone|voice|too (formal|casual|salesy|corporate|cheesy|stiff)|sounds? like|cringe|playful|serious|on-brand|off-brand)/i],
  ['length', /\b(too long|shorter|longer|too short|length|wordy|trim|cut it)/i],
  ['cta', /\b(cta|call to action|link in bio|buy now|sign up|shop now)/i],
  ['visual', /\b(visual|image|photo|shot|colou?r|look|style|aesthetic|footage|scene|lighting)/i],
  ['humor', /\b(funny|joke|humou?r|meme|silly|witty)/i],
  ['product', /\b(product|feature|price|discount|offer|serum|ingredient)/i],
  ['audience', /\b(audience|who is this for|target|demographic|customers? (are|is))/i],
  ['originality', /\b(generic|boring|clich|same as|seen (this|it)|original|fresh|predictable)/i],
];
export const areaOf = (note: string) => AREAS.find(([, re]) => re.test(note))?.[0] ?? 'general';

/**
 * Feedback memory: every owner decision on studio work (reject, request changes, switch concept, natural-language edit, approve)
 * is stored per brand. Future prompts include the recurring lessons, and concept scoring penalises ideas close to rejected ones.
 * Notes are the owner's own words; they are still neutralised so a pasted snippet cannot break the prompt structure.
 */
export class FeedbackService {
  constructor(private db: DB, private bus: EventBus) {}
  private dto(r: Record<string, any>): FeedbackDto { return { id: r.id, brandId: r.brand_id, projectId: r.project_id, kind: r.kind, area: r.area, note: r.note, active: !!r.active, createdAt: r.created_at }; }

  record(brandId: string, i: { projectId?: string | null; conceptId?: string | null; kind: FeedbackDto['kind']; note: string; context?: Record<string, unknown> }): FeedbackDto {
    const note = i.note.trim().slice(0, 600) || '(no comment)';
    const id = newId('fb');
    this.db.prepare('INSERT INTO creative_feedback (id,brand_id,project_id,concept_id,kind,area,note,context,active,created_at) VALUES (?,?,?,?,?,?,?,?,1,?)')
      .run(id, brandId, i.projectId ?? null, i.conceptId ?? null, i.kind, i.kind === 'approved' ? 'approved' : areaOf(note), note, JSON.stringify(i.context ?? {}), nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'feedback' } });
    return this.dto(this.db.prepare('SELECT * FROM creative_feedback WHERE id=?').get(id) as Record<string, any>);
  }
  list(brandId: string, limit = 100): FeedbackDto[] {
    return (this.db.prepare('SELECT * FROM creative_feedback WHERE brand_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(brandId, limit) as Record<string, any>[]).map((r) => this.dto(r));
  }
  /** The owner can retire a lesson that no longer applies; it stays in the history but leaves the prompts. */
  setActive(brandId: string, id: string, active: boolean) { this.db.prepare('UPDATE creative_feedback SET active=? WHERE id=? AND brand_id=?').run(active ? 1 : 0, id, brandId); return this.list(brandId); }

  /** Recurring lessons, most frequent first (approvals are counted separately as positive signals). */
  lessons(brandId: string): FeedbackLesson[] {
    const rows = this.db.prepare("SELECT area, note, created_at FROM creative_feedback WHERE brand_id=? AND active=1 AND kind!='approved' ORDER BY created_at DESC, rowid DESC LIMIT 200").all(brandId) as { area: string; note: string; created_at: string }[];
    const g = new Map<string, FeedbackLesson>();
    for (const r of rows) {
      const l = g.get(r.area) ?? { area: r.area, count: 0, latest: r.created_at, notes: [] };
      l.count++; if (l.notes.length < 3 && !l.notes.includes(r.note)) l.notes.push(r.note); g.set(r.area, l);
    }
    return [...g.values()].sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest));
  }
  /** Concepts the owner turned down (titles, hooks, archetypes) — used to avoid serving them again. */
  rejected(brandId: string) {
    return (this.db.prepare("SELECT context FROM creative_feedback WHERE brand_id=? AND active=1 AND kind IN ('rejected','switched') ORDER BY created_at DESC LIMIT 60").all(brandId) as { context: string }[])
      .map((r) => safeJson<{ conceptTitle?: string; hook?: string; archetype?: string }>(r.context, {})).filter((c) => c.conceptTitle || c.hook)
      .map((c) => ({ title: c.conceptTitle ?? '', hook: c.hook ?? '', archetype: c.archetype ?? null, fp: [...new Set(tokens(`${c.conceptTitle ?? ''} ${c.hook ?? ''}`))] }));
  }
  approvedArchetypes(brandId: string): Map<string, number> {
    const m = new Map<string, number>();
    for (const r of this.db.prepare("SELECT context FROM creative_feedback WHERE brand_id=? AND kind='approved'").all(brandId) as { context: string }[]) { const a = safeJson<{ archetype?: string }>(r.context, {}).archetype; if (a) m.set(a, (m.get(a) ?? 0) + 1); }
    return m;
  }
  /** Prompt section with the owner's recurring feedback. Empty string when there is none. */
  promptBlock(brandId: string, max = 8): string {
    const lessons = this.lessons(brandId).slice(0, max); const rej = this.rejected(brandId).slice(0, 6);
    if (!lessons.length && !rej.length) return '';
    return ['OWNER FEEDBACK FROM EARLIER PROJECTS (the owner wrote these; follow them):',
      ...lessons.map((l) => `- ${l.area}${l.count > 1 ? ` (said ${l.count}×)` : ''}: ${l.notes.map((n) => `“${neutralize(n).slice(0, 180)}”`).join(' / ')}`),
      ...(rej.length ? [`- Ideas the owner turned down (do not propose them or close variants): ${rej.map((r) => `“${neutralize(r.title || r.hook).slice(0, 80)}”`).join('; ')}`] : [])].join('\n');
  }
  /** Score line for a concept: penalise closeness to rejected ideas, reward archetypes the owner approved before. */
  scoreLine(brandId: string, c: { fp: string[]; archetype: string }): { value: number; why: string } {
    const rej = this.rejected(brandId); const closest = rej.map((r) => ({ r, s: jaccard(c.fp, r.fp) })).sort((a, b) => b.s - a.s)[0];
    const rejectedArch = rej.filter((r) => r.archetype === c.archetype).length; const approved = this.approvedArchetypes(brandId).get(c.archetype) ?? 0;
    if (closest && closest.s >= 0.35) return { value: 0.1, why: `Close to an idea you turned down: “${closest.r.title || closest.r.hook}” (${Math.round(closest.s * 100)}% overlap)` };
    if (rejectedArch >= 2 && approved === 0) return { value: 0.3, why: `You turned down ${rejectedArch} ${c.archetype.replace(/_/g, ' ')} ideas before` };
    if (approved) return { value: Math.min(1, 0.7 + approved * 0.1), why: `You approved ${approved} ${c.archetype.replace(/_/g, ' ')} idea${approved === 1 ? '' : 's'} before` };
    return { value: 0.6, why: rej.length ? 'Not close to anything you turned down' : 'No feedback from you yet' };
  }
}
