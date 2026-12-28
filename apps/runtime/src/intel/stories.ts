import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso } from '../util/ids.js';
import { OvelleError } from '../errors.js';

/**
 * The owner's true stories. Language models drift toward safe, average ideas; what makes a video spread is usually a specific,
 * surprising, true detail only the owner knows. Mira asks for those (the strangest request, the mistake that became a feature)
 * and the answers go into every idea round as the brand's most valuable evidence, quoted as the owner wrote them.
 */
export const STORY_QUESTIONS: { key: string; question: string; hint: string }[] = [
  { key: 'strangest_request', question: 'What is the strangest thing a customer ever asked you for?', hint: 'The odder and more specific, the better.' },
  { key: 'mistake_feature', question: 'What mistake turned into something customers love?', hint: 'A recipe that went wrong, a typo that stuck…' },
  { key: 'unbelievable_number', question: 'What number about your business do people not believe?', hint: 'Hours, batches, miles, how many times you tested it…' },
  { key: 'never_do', question: 'What will you never do, even though others in your field do?', hint: 'A shortcut you refuse, a rule you keep.' },
  { key: 'why_started', question: 'What made you start, in one moment?', hint: 'The day, the place, what happened.' },
  { key: 'changed_mind', question: 'Which customer changed how you do things?', hint: 'What they said, and what you changed.' },
  { key: 'behind_scenes', question: 'What happens behind the scenes that customers never see?', hint: 'The 5 a.m. part, the boring part, the messy part.' },
  { key: 'misconception', question: 'What do people get wrong about your product or field?', hint: 'The myth you hear most often.' },
];
export interface StoryDto { id: string; question: string; answer: string; used: number; createdAt: string; updatedAt: string }

/** A rough check that an answer is specific: a number, a name, a place, a time or a quoted phrase. */
export function specificity(text: string): { specific: boolean; signals: string[] } {
  const s: string[] = [];
  if (/\d/.test(text)) s.push('number');
  if (/(^|[^.!?]\s)[A-Z][a-z]{2,}/.test(text.slice(1))) s.push('name or place');
  if (/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|night|a\.m\.|p\.m\.|\d+ ?(am|pm)|january|february|march|april|may|june|july|august|september|october|november|december|yesterday|last (week|year|month))\b/i.test(text)) s.push('time');
  if (/["“”']/.test(text)) s.push('quote');
  return { specific: s.length > 0, signals: s };
}

export class StoryService {
  constructor(private db: DB, private bus: EventBus) {}
  private dto(r: Record<string, any>): StoryDto { return { id: r.id, question: r.question, answer: r.answer, used: r.used, createdAt: r.created_at, updatedAt: r.updated_at }; }
  list(brandId: string): StoryDto[] { return (this.db.prepare('SELECT * FROM owner_stories WHERE brand_id=? ORDER BY updated_at DESC').all(brandId) as Record<string, any>[]).map((r) => this.dto(r)); }
  /** Questions not answered yet, so Mira can ask them. */
  open(brandId: string) { const asked = new Set(this.list(brandId).map((s) => s.question)); return STORY_QUESTIONS.filter((q) => !asked.has(q.question)); }
  save(brandId: string, i: { question: string; answer: string; id?: string }): StoryDto[] {
    const question = i.question.trim().slice(0, 300); const answer = i.answer.trim().slice(0, 2000);
    if (question.length < 5) throw new OvelleError('bad_request', 'Say which question this answers');
    if (answer.length < 8) throw new OvelleError('bad_request', 'Write at least a sentence: the details are what make it useful');
    if (i.id) { const r = this.db.prepare('UPDATE owner_stories SET question=?, answer=?, updated_at=? WHERE id=? AND brand_id=?').run(question, answer, nowIso(), i.id, brandId); if (!r.changes) throw new OvelleError('missing_input', 'Story not found'); }
    else this.db.prepare('INSERT INTO owner_stories (id,brand_id,question,answer,used,created_at,updated_at) VALUES (?,?,?,?,0,?,?)').run(newId('sty'), brandId, question, answer, nowIso(), nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'stories' } });
    return this.list(brandId);
  }
  remove(brandId: string, id: string): StoryDto[] { this.db.prepare('DELETE FROM owner_stories WHERE id=? AND brand_id=?').run(id, brandId); this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'stories' } }); return this.list(brandId); }
  /** Stories for an idea round, least used first so the same story is not the hook of every video. */
  forIdeas(brandId: string, max = 5): StoryDto[] { return (this.db.prepare('SELECT * FROM owner_stories WHERE brand_id=? ORDER BY used ASC, updated_at DESC LIMIT ?').all(brandId, max) as Record<string, any>[]).map((r) => this.dto(r)); }
  markUsed(ids: string[]) { const u = this.db.prepare('UPDATE owner_stories SET used=used+1 WHERE id=?'); for (const id of ids) u.run(id); }
}
