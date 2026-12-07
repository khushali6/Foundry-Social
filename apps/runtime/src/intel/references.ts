import type { ReferenceDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { fence } from '../security/untrusted.js';
import { jaccard, tokens } from './text.js';

/** Overlap with a reference above which a concept counts as a copy rather than inspiration. */
export const COPY_THRESHOLD = 0.45;

/**
 * Creative-reference library: posts, ads or formats the owner admires, with a note on why they work. The studio may cite them for
 * structure, pacing or format ("R2"), never copy wording, characters, music, footage or branding; a concept that overlaps a reference
 * too much is rejected as a copy. Foundry never downloads the referenced media.
 */
export class ReferenceService {
  constructor(private db: DB, private bus: EventBus) {}
  private dto(r: Record<string, any>): ReferenceDto { return { id: r.id, brandId: r.brand_id, title: r.title, url: r.url, note: r.note, why: r.why, tags: safeJson(r.tags, []), createdAt: r.created_at }; }
  list(brandId: string): ReferenceDto[] { return (this.db.prepare('SELECT * FROM creative_references WHERE brand_id=? ORDER BY created_at DESC, rowid DESC').all(brandId) as Record<string, any>[]).map((r) => this.dto(r)); }
  add(brandId: string, i: { title: string; url?: string | null; note: string; why?: string; tags?: string[] }): ReferenceDto {
    const title = i.title.trim().slice(0, 160); const note = i.note.trim().slice(0, 1200);
    if (!title || note.length < 10) throw new FoundryError('bad_request', 'A reference needs a title and a description of at least a sentence (what happens in it)');
    let url: string | null = null;
    if (i.url?.trim()) { try { const u = new URL(i.url.trim()); if (!/^https?:$/.test(u.protocol)) throw new Error('scheme'); url = u.toString().slice(0, 500); } catch { throw new FoundryError('bad_request', 'The link must be an http(s) URL'); } }
    const id = newId('ref');
    this.db.prepare('INSERT INTO creative_references (id,brand_id,title,url,note,why,tags,fingerprint,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, brandId, title, url, note, (i.why ?? '').trim().slice(0, 600), JSON.stringify((i.tags ?? []).map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 8)), JSON.stringify([...new Set(tokens(`${title} ${note}`))]), nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'references' } });
    return this.list(brandId).find((r) => r.id === id)!;
  }
  remove(brandId: string, id: string) { this.db.prepare('DELETE FROM creative_references WHERE id=? AND brand_id=?').run(id, brandId); this.db.prepare("DELETE FROM embeddings WHERE brand_id=? AND ref_kind='reference' AND ref_id=?").run(brandId, id); return this.list(brandId); }
  fingerprints(brandId: string) { return (this.db.prepare('SELECT id, title, fingerprint FROM creative_references WHERE brand_id=?').all(brandId) as { id: string; title: string; fingerprint: string }[]).map((r) => ({ id: r.id, title: r.title, fp: safeJson<string[]>(r.fingerprint, []) })); }
  /** The closest reference to a concept and whether it is close enough to count as a copy. */
  copyCheck(brandId: string, fp: string[]): { title: string; similarity: number; copy: boolean } | null {
    const best = this.fingerprints(brandId).map((r) => ({ title: r.title, similarity: jaccard(fp, r.fp) })).sort((a, b) => b.similarity - a.similarity)[0];
    return best ? { ...best, copy: best.similarity >= COPY_THRESHOLD } : null;
  }
  /** Prompt section: references numbered R1.. (fenced: the notes may quote other brands' copy). */
  promptBlock(brandId: string, max = 6): { text: string; refs: ReferenceDto[] } {
    const refs = this.list(brandId).slice(0, max); if (!refs.length) return { text: '', refs };
    const body = refs.map((r, i) => `[R${i + 1}] ${r.title}: ${r.note}${r.why ? ` — why it works: ${r.why}` : ''}`).join('\n');
    return { refs, text: `CREATIVE REFERENCES the owner collected (cite as "R1"… in "references" when one inspires the STRUCTURE, pacing or format; NEVER copy their wording, characters, music, footage or branding):\n${fence('creative references', body)}` };
  }
}
