import type { CommentThemeDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { EvidenceService } from './evidence.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { clusterThemes, detectLanguage, isObjection, isQuestion, normKey, redactPII, sentiment, sha256 } from './text.js';

/** Frustration / problem phrases in audience comments. */
export const PAIN = /\b(struggl\w*|hate (when|that|how)|so hard to|hard to|can'?t (find|get|seem|afford|stand)|annoy\w*|frustrat\w*|tired of|sick of|problem with|issue with|doesn'?t work|didn'?t work|not working|broke out|breakouts?|irritat\w*|too (expensive|pricey|much|long|complicated)|waste of|disappoint\w*|confus\w*|never works|wish (it|they|you)|no time)\b/i;
export interface MinedGroup { topic: string; count: number; examples: string[] }
export interface RawComment { externalId?: string | null; text: string; authorId?: string | null; likeCount?: number; createdTime?: string | null; isOwner?: boolean }

/**
 * Comment intelligence. Aggregate by design: commenter identities are reduced to a per-brand salted hash (used only to de-duplicate),
 * text is PII-redacted before storage, and every output is a count/theme over many comments — never a profile of a person.
 */
export class CommentService {
  constructor(private db: DB, private bus: EventBus, private evidence: EvidenceService) {}

  ingest(brandId: string, contentItemId: string | null, comments: RawComment[]): { added: number; duplicates: number; skippedOwner: number; empty: number } {
    let added = 0; let duplicates = 0; let skippedOwner = 0; let empty = 0;
    const ins = this.db.prepare(`INSERT OR IGNORE INTO comment_records (id,brand_id,content_item_id,external_id,author_hash,text_redacted,lang,sentiment,is_question,is_objection,themes,like_count,created_time,text_hash,ingested_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'[]',?,?,?,?)`);
    this.db.transaction(() => {
      for (const c of comments) {
        if (c.isOwner) { skippedOwner++; continue; }
        const raw = (c.text ?? '').trim(); if (!raw || !normKey(raw)) { empty++; continue; }
        const text = redactPII(raw);
        const r = ins.run(newId('cmt'), brandId, contentItemId, c.externalId ?? null, c.authorId ? sha256(`${brandId}:${c.authorId}`).slice(0, 16) : null, text, detectLanguage(raw), sentiment(raw), isQuestion(raw) ? 1 : 0, isObjection(raw) ? 1 : 0,
          Math.max(0, Math.floor(c.likeCount ?? 0)), c.createdTime ?? null, sha256(normKey(raw)), nowIso());
        if (r.changes) added++; else duplicates++;
      }
    })();
    return { added, duplicates, skippedOwner, empty };
  }

  /** Re-cluster all of a brand's comments into themes, and refresh the comments dataset source that grounds theme facts. */
  recomputeThemes(brandId: string): CommentThemeDto[] {
    const rows = this.db.prepare('SELECT id, text_redacted, sentiment, is_question, is_objection, like_count FROM comment_records WHERE brand_id=?').all(brandId) as { id: string; text_redacted: string; sentiment: number; is_question: number; is_objection: number; like_count: number }[];
    const brand = this.db.prepare('SELECT name FROM brands WHERE id=?').get(brandId) as { name: string } | undefined;
    const themes = clusterThemes(rows.map((r) => ({ id: r.id, text: r.text_redacted })), 10, Math.max(2, Math.round(rows.length * 0.01)), brand ? [brand.name] : []);
    const byId = new Map(rows.map((r) => [r.id, r]));
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM comment_themes WHERE brand_id=?').run(brandId);
      this.db.prepare("UPDATE comment_records SET themes='[]' WHERE brand_id=?").run(brandId);
      for (const t of themes) {
        const m = t.members.map((id) => byId.get(id)!);
        const examples = [...m].sort((a, b) => b.like_count - a.like_count || a.text_redacted.length - b.text_redacted.length).filter((x, i, a) => x.text_redacted.length >= 8 && a.findIndex((y) => y.text_redacted === x.text_redacted) === i).slice(0, 3).map((x) => x.text_redacted.slice(0, 220));
        this.db.prepare('INSERT INTO comment_themes (id,brand_id,theme,terms,count,sentiment,questions,objections,examples,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
          .run(newId('thm'), brandId, t.theme, JSON.stringify(t.terms), m.length, m.reduce((s, x) => s + x.sentiment, 0) / m.length, m.filter((x) => x.is_question).length, m.filter((x) => x.is_objection).length, JSON.stringify(examples), nowIso());
        const upd = this.db.prepare('UPDATE comment_records SET themes=? WHERE id=?'); for (const x of m) upd.run(JSON.stringify([t.theme]), x.id);
      }
    })();
    if (rows.length) this.evidence.addSource({ brandId, url: `foundry://comments/${brandId}`, title: `Comments dataset (${rows.length}, PII-redacted)`, kind: 'social_comments', fetchedVia: 'zernio', status: 'ok', text: rows.map((r) => r.text_redacted).join('\n') });
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'comments' } });
    return this.themes(brandId);
  }
  themes(brandId: string): CommentThemeDto[] {
    return (this.db.prepare('SELECT * FROM comment_themes WHERE brand_id=? ORDER BY count DESC').all(brandId) as Record<string, any>[]).map((r) => ({ id: r.id, theme: r.theme, terms: safeJson(r.terms, []), count: r.count, sentiment: r.sentiment, questions: r.questions, objections: r.objections, examples: safeJson(r.examples, []), updatedAt: r.updated_at }));
  }
  summary(brandId: string) {
    const tot = this.db.prepare('SELECT COUNT(*) n, AVG(sentiment) s, SUM(is_question) q, SUM(is_objection) o, SUM(CASE WHEN sentiment>0.15 THEN 1 ELSE 0 END) pos, SUM(CASE WHEN sentiment<-0.15 THEN 1 ELSE 0 END) neg FROM comment_records WHERE brand_id=?').get(brandId) as Record<string, number>;
    const langs = this.db.prepare('SELECT lang, COUNT(*) n FROM comment_records WHERE brand_id=? GROUP BY lang ORDER BY n DESC').all(brandId) as { lang: string; n: number }[];
    const questions = (this.db.prepare('SELECT text_redacted t, MAX(like_count) l FROM comment_records WHERE brand_id=? AND is_question=1 GROUP BY text_hash ORDER BY l DESC, length(text_redacted) LIMIT 12').all(brandId) as { t: string }[]).map((r) => r.t);
    const objections = (this.db.prepare('SELECT text_redacted t, MAX(like_count) l FROM comment_records WHERE brand_id=? AND is_objection=1 GROUP BY text_hash ORDER BY l DESC LIMIT 12').all(brandId) as { t: string }[]).map((r) => r.t);
    const rng = this.db.prepare('SELECT MIN(created_time) a, MAX(created_time) z, MIN(ingested_at) ia, MAX(ingested_at) iz FROM comment_records WHERE brand_id=?').get(brandId) as { a: string | null; z: string | null; ia: string | null; iz: string | null };
    const DESIRE = /\b(wish|want|bring back|please (make|bring|add)|need (more|a)|when (is|will)|coming back|more of|so good i|can't wait)\b/i; const seen = new Set<string>();
    const sampleDesires = (this.db.prepare('SELECT text_redacted t, like_count l FROM comment_records WHERE brand_id=? ORDER BY like_count DESC LIMIT 3000').all(brandId) as { t: string; l: number }[]).filter((r) => DESIRE.test(r.t) && !seen.has(r.t) && seen.add(r.t)).slice(0, 12).map((r) => r.t);
    return { range: { from: rng.a ?? rng.ia, to: rng.z ?? rng.iz, basis: rng.a ? 'comment date' : 'collection date' }, sampleDesires, total: tot.n ?? 0, avgSentiment: tot.s ?? 0, questions: tot.q ?? 0, objections: tot.o ?? 0, positive: tot.pos ?? 0, negative: tot.neg ?? 0, neutral: (tot.n ?? 0) - (tot.pos ?? 0) - (tot.neg ?? 0), languages: langs, sampleQuestions: questions, sampleObjections: objections, themes: this.themes(brandId), method: 'Local lexicon sentiment, stop-word language detection and term co-occurrence clustering. Approximate; aggregate only.' };
  }
  /**
   * Comment mining: what the audience struggles with (pains), asks (questions) and pushes back on (objections), each grouped into
   * recurring topics with counts and short PII-redacted examples. Rule-based, so every item can be traced to real comments.
   */
  mine(brandId: string, maxPer = 6): { total: number; pains: MinedGroup[]; questions: MinedGroup[]; objections: MinedGroup[]; method: string } {
    const rows = this.db.prepare('SELECT id, text_redacted t, is_question q, is_objection o, like_count l FROM comment_records WHERE brand_id=? ORDER BY like_count DESC LIMIT 5000').all(brandId) as { id: string; t: string; q: number; o: number; l: number }[];
    const brand = this.db.prepare('SELECT name FROM brands WHERE id=?').get(brandId) as { name: string } | undefined;
    const group = (xs: typeof rows): MinedGroup[] => {
      if (!xs.length) return [];
      const byId = new Map(xs.map((x) => [x.id, x]));
      const cl = clusterThemes(xs.map((x) => ({ id: x.id, text: x.t })), maxPer, Math.max(2, Math.round(xs.length * 0.02)), brand ? [brand.name] : []);
      const used = new Set(cl.flatMap((c) => c.members));
      const out = cl.map((c) => ({ topic: c.theme, count: c.members.length, examples: [...new Set(c.members.map((m) => byId.get(m)!).sort((a, b) => b.l - a.l).map((m) => m.t.slice(0, 160)))].slice(0, 3) }));
      const rest = xs.filter((x) => !used.has(x.id)); if (rest.length && out.length < maxPer) out.push({ topic: 'other', count: rest.length, examples: rest.slice(0, 2).map((r) => r.t.slice(0, 160)) });
      return out.sort((a, b) => b.count - a.count);
    };
    return { total: rows.length, pains: group(rows.filter((r) => PAIN.test(r.t) && !r.q)), questions: group(rows.filter((r) => r.q)), objections: group(rows.filter((r) => r.o)),
      method: 'Pains match frustration phrases ("struggle", "hate when", "too expensive", "doesn\'t work"…); questions and objections come from the per-comment classifier. Groups are keyword clusters with counts; examples are PII-redacted.' };
  }
  forItem(brandId: string, itemId: string, limit = 200) {
    return (this.db.prepare('SELECT text_redacted, lang, sentiment, is_question, is_objection, themes, like_count, created_time FROM comment_records WHERE brand_id=? AND content_item_id=? ORDER BY like_count DESC LIMIT ?').all(brandId, itemId, limit) as Record<string, any>[])
      .map((r) => ({ text: r.text_redacted, lang: r.lang, sentiment: r.sentiment, question: !!r.is_question, objection: !!r.is_objection, themes: safeJson(r.themes, []), likes: r.like_count, createdTime: r.created_time }));
  }
}
