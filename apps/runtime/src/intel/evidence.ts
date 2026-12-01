import type { ClaimType, EvidenceDto, FactDto, SourceDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { groundExcerpt, normKey, sha256 } from './text.js';

export interface FactInput {
  brandId: string; runId?: string | null; stage?: string | null; subject: string; predicate: string; object: string; statement: string;
  claimType: ClaimType; confidence: number; method: string; evidence: { sourceId: string; excerpt: string }[];
}

/**
 * Sources → evidence → facts. A fact is "grounded" only when at least one of its excerpts literally appears in the stored text of its
 * source; ungrounded facts are kept for audit but excluded from the knowledge graph, recommendations and reports. Observed facts
 * must be grounded; interpretations, hypotheses and predictions are labelled as such wherever they are shown.
 */
export class EvidenceService {
  constructor(private db: DB) {}

  addSource(i: { brandId: string; runId?: string | null; url: string; title?: string | null; kind: string; fetchedVia: string; status: 'ok' | 'failed' | 'skipped'; httpStatus?: number | null; text?: string | null; error?: string | null }): SourceDto {
    const text = i.text ? i.text.slice(0, 300_000) : null;
    const ex = this.db.prepare('SELECT id FROM sources WHERE brand_id=? AND url=?').get(i.brandId, i.url) as { id: string } | undefined;
    if (ex) {
      // Keep the last good text if a refetch fails, so existing evidence stays verifiable.
      if (i.status === 'ok') this.db.prepare('UPDATE sources SET run_id=?, title=?, kind=?, fetched_via=?, status=?, http_status=?, content_hash=?, text=?, chars=?, error=NULL, fetched_at=? WHERE id=?').run(i.runId ?? null, i.title ?? null, i.kind, i.fetchedVia, 'ok', i.httpStatus ?? null, text ? sha256(text) : null, text, text?.length ?? 0, nowIso(), ex.id);
      else this.db.prepare('UPDATE sources SET error=?, fetched_at=? WHERE id=?').run(i.error ?? null, nowIso(), ex.id);
      return this.source(ex.id)!;
    }
    const id = newId('src');
    this.db.prepare('INSERT INTO sources (id,brand_id,run_id,url,title,kind,fetched_via,status,http_status,content_hash,text,chars,error,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.brandId, i.runId ?? null, i.url, i.title ?? null, i.kind, i.fetchedVia, i.status, i.httpStatus ?? null, text ? sha256(text) : null, text, text?.length ?? 0, i.error ?? null, nowIso());
    return this.source(id)!;
  }
  private sdto(r: Record<string, any>): SourceDto { return { id: r.id, brandId: r.brand_id, runId: r.run_id, url: r.url, title: r.title, kind: r.kind, fetchedVia: r.fetched_via, status: r.status, httpStatus: r.http_status, chars: r.chars, error: r.error, fetchedAt: r.fetched_at, facts: r.facts ?? undefined }; }
  source(id: string): SourceDto | null { const r = this.db.prepare('SELECT * FROM sources WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.sdto(r) : null; }
  sourceText(brandId: string, id: string): { source: SourceDto; text: string } {
    const r = this.db.prepare('SELECT * FROM sources WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Source not found');
    return { source: this.sdto(r), text: r.text ?? '' };
  }
  sources(brandId: string, f: { runId?: string; kind?: string } = {}): SourceDto[] {
    const w = ['s.brand_id=?']; const a: unknown[] = [brandId];
    if (f.runId) { w.push('s.run_id=?'); a.push(f.runId); }
    if (f.kind) { w.push('s.kind=?'); a.push(f.kind); }
    return (this.db.prepare(`SELECT s.id,s.brand_id,s.run_id,s.url,s.title,s.kind,s.fetched_via,s.status,s.http_status,s.chars,s.error,s.fetched_at,
      (SELECT COUNT(DISTINCT e.fact_id) FROM evidence e JOIN facts f ON f.id=e.fact_id WHERE e.source_id=s.id AND f.status='grounded') facts FROM sources s WHERE ${w.join(' AND ')} ORDER BY s.fetched_at DESC`).all(...a) as Record<string, any>[]).map((r) => this.sdto(r));
  }

  addFact(i: FactInput): FactDto {
    const key = normKey(i.statement);
    if (!key) throw new FoundryError('bad_request', 'Empty fact');
    const ev = i.evidence.map((e) => {
      const src = this.db.prepare('SELECT text, brand_id FROM sources WHERE id=?').get(e.sourceId) as { text: string | null; brand_id: string } | undefined;
      if (!src || src.brand_id !== i.brandId) return { ...e, grounded: false, location: null }; // a source from another brand can never ground a fact
      return { ...e, ...groundExcerpt(e.excerpt, src.text ?? '') };
    });
    const grounded = ev.some((e) => e.grounded);
    // Observed/stated facts need grounding. Interpretations etc. may stand on grounded evidence or none (they are labelled), but never on fabricated quotes.
    const status: FactDto['status'] = ev.length && !grounded ? 'ungrounded' : (i.claimType === 'observed' || i.claimType === 'stated') && !grounded ? 'ungrounded' : 'grounded';
    const existing = (this.db.prepare('SELECT id, statement FROM facts WHERE brand_id=? AND status!=\'rejected\'').all(i.brandId) as { id: string; statement: string }[]).find((f) => normKey(f.statement) === key);
    const id = existing?.id ?? newId('fact');
    this.db.transaction(() => {
      if (!existing) {
        this.db.prepare('INSERT INTO facts (id,brand_id,run_id,stage,subject,predicate,object,statement,claim_type,confidence,status,method,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id, i.brandId, i.runId ?? null, i.stage ?? null, i.subject.slice(0, 200), i.predicate.slice(0, 80), i.object.slice(0, 400), i.statement.slice(0, 1000), i.claimType, Math.max(0, Math.min(1, i.confidence)), status, i.method, nowIso());
        if (status === 'grounded') this.db.prepare('INSERT INTO facts_fts (fact_id,brand_id,statement) VALUES (?,?,?)').run(id, i.brandId, i.statement);
      } else if (status === 'grounded') {
        const cur = this.db.prepare('SELECT status FROM facts WHERE id=?').get(id) as { status: string };
        if (cur.status === 'ungrounded') { this.db.prepare("UPDATE facts SET status='grounded' WHERE id=?").run(id); this.db.prepare('INSERT INTO facts_fts (fact_id,brand_id,statement) VALUES (?,?,?)').run(id, i.brandId, i.statement); }
      }
      for (const e of ev) {
        const dup = this.db.prepare('SELECT 1 FROM evidence WHERE fact_id=? AND source_id=? AND excerpt=?').get(id, e.sourceId, e.excerpt);
        if (!dup && this.db.prepare('SELECT 1 FROM sources WHERE id=?').get(e.sourceId)) this.db.prepare('INSERT INTO evidence (id,brand_id,fact_id,source_id,excerpt,location,grounded,created_at) VALUES (?,?,?,?,?,?,?,?)').run(newId('ev'), i.brandId, id, e.sourceId, e.excerpt.slice(0, 1200), e.location, e.grounded ? 1 : 0, nowIso());
      }
    })();
    return this.fact(id)!;
  }

  private evidenceFor(factId: string): EvidenceDto[] {
    return (this.db.prepare('SELECT e.*, s.url, s.title FROM evidence e JOIN sources s ON s.id=e.source_id WHERE e.fact_id=? ORDER BY e.grounded DESC, e.created_at').all(factId) as Record<string, any>[])
      .map((r) => ({ id: r.id, sourceId: r.source_id, sourceUrl: r.url, sourceTitle: r.title, excerpt: r.excerpt, location: r.location, grounded: !!r.grounded }));
  }
  private fdto(r: Record<string, any>): FactDto { return { id: r.id, brandId: r.brand_id, runId: r.run_id, stage: r.stage, subject: r.subject, predicate: r.predicate, object: r.object, statement: r.statement, claimType: r.claim_type, confidence: r.confidence, status: r.status, method: r.method, createdAt: r.created_at, evidence: this.evidenceFor(r.id) }; }
  fact(id: string): FactDto | null { const r = this.db.prepare('SELECT * FROM facts WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.fdto(r) : null; }
  facts(brandId: string, f: { status?: string; stage?: string; claimType?: string; runId?: string; q?: string; subject?: string; limit?: number } = {}): FactDto[] {
    const w = ['f.brand_id=?']; const a: unknown[] = [brandId];
    if (f.status) { w.push('f.status=?'); a.push(f.status); }
    if (f.stage) { w.push('f.stage=?'); a.push(f.stage); }
    if (f.claimType) { w.push('f.claim_type=?'); a.push(f.claimType); }
    if (f.runId) { w.push('f.run_id=?'); a.push(f.runId); }
    if (f.subject) { w.push('lower(f.subject)=lower(?)'); a.push(f.subject); }
    if (f.q) {
      const q = f.q.replace(/["*^():]/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => `"${t}"*`).join(' ');
      if (q) { w.push('f.id IN (SELECT fact_id FROM facts_fts WHERE facts_fts MATCH ? AND brand_id=?)'); a.push(q, brandId); }
    }
    return (this.db.prepare(`SELECT f.* FROM facts f WHERE ${w.join(' AND ')} ORDER BY f.created_at DESC LIMIT ?`).all(...a, f.limit ?? 500) as Record<string, any>[]).map((r) => this.fdto(r));
  }
  /** A human correction: the fact is excluded from everything downstream, and graph edges citing it are marked corrected. */
  reject(brandId: string, id: string, reason: string, onReject?: (factId: string, reason: string) => void): FactDto {
    const f = this.fact(id); if (!f || f.brandId !== brandId) throw new FoundryError('missing_input', 'Fact not found');
    this.db.prepare("UPDATE facts SET status='rejected' WHERE id=?").run(id);
    this.db.prepare('DELETE FROM facts_fts WHERE fact_id=?').run(id);
    onReject?.(id, reason);
    return this.fact(id)!;
  }
  counts(brandId: string, runId?: string) {
    const rows = this.db.prepare(`SELECT status, claim_type, COUNT(*) n FROM facts WHERE brand_id=? ${runId ? 'AND run_id=?' : ''} GROUP BY status, claim_type`).all(...(runId ? [brandId, runId] : [brandId])) as { status: string; claim_type: string; n: number }[];
    const byType: Record<string, number> = {}; let grounded = 0; let ungrounded = 0;
    for (const r of rows) { if (r.status === 'grounded') { grounded += r.n; byType[r.claim_type] = (byType[r.claim_type] ?? 0) + r.n; } else if (r.status === 'ungrounded') ungrounded += r.n; }
    return { grounded, ungrounded, byType };
  }
}
