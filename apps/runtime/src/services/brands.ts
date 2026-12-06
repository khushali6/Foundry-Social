import type { BrandDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AuditLog } from './audit.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';

type BrandInput = Partial<Omit<BrandDto, 'id' | 'createdAt' | 'updatedAt' | 'stats'>> & { name?: string };
const COLS: Record<string, string> = { name: 'name', domain: 'domain', description: 'description', industry: 'industry', category: 'category', geography: 'geography', positioning: 'positioning', audience: 'audience', tone: 'tone', values: 'brand_values', restrictions: 'restrictions', status: 'status' };
const LISTS = ['languages', 'products', 'competitors'] as const;
const normDomain = (d: string | null | undefined) => (d ? d.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase() || null : null);

/**
 * Brand workspaces. Every workflow and memory can belong to exactly one brand; agents only ever retrieve memories from the
 * brand of the workflow they are working on (plus workspace-wide memories with no brand), so research never crosses brands.
 */
export class BrandService {
  /** Set by the intelligence layer: cleans derived indexes/files of a deleted brand. */
  onRemove: ((brandId: string) => void) | null = null;
  /** Set by the intelligence layer: keeps derived views (the knowledge graph) in step with the profile. Failures never block a save. */
  onChange: ((brand: BrandDto) => void) | null = null;
  private changed(b: BrandDto) { try { this.onChange?.(b); } catch { /* derived view only */ } return b; }
  constructor(private db: DB, private bus: EventBus, private audit: AuditLog, private workspaceId: string) {}
  private dto(r: Record<string, any>): BrandDto {
    const wf = (this.db.prepare('SELECT COUNT(*) n FROM workflows WHERE brand_id=?').get(r.id) as { n: number }).n;
    const mem = (this.db.prepare('SELECT COUNT(*) n FROM memory_records WHERE brand_id=?').get(r.id) as { n: number }).n;
    return { id: r.id, name: r.name, domain: r.domain, description: r.description, industry: r.industry, category: r.category, geography: r.geography, languages: safeJson<string[]>(r.languages, []),
      positioning: r.positioning, audience: r.audience, tone: r.tone, values: r.brand_values, restrictions: r.restrictions, products: safeJson<string[]>(r.products, []), competitors: safeJson<string[]>(r.competitors, []),
      status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, stats: { workflows: wf, memories: mem } };
  }
  list(includeArchived = true): BrandDto[] { return (this.db.prepare(`SELECT * FROM brands WHERE workspace_id=? ${includeArchived ? '' : "AND status='active'"} ORDER BY status, lower(name)`).all(this.workspaceId) as Record<string, any>[]).map((r) => this.dto(r)); }
  get(id: string): BrandDto | null { const r = this.db.prepare('SELECT * FROM brands WHERE id=? AND workspace_id=?').get(id, this.workspaceId) as Record<string, any> | undefined; return r ? this.dto(r) : null; }
  require(id: string): BrandDto { const b = this.get(id); if (!b) throw new FoundryError('missing_input', 'Brand not found'); return b; }
  /** A brand id that work may be attached to: it must exist in this workspace and not be archived. */
  requireActive(id: string): BrandDto { const b = this.require(id); if (b.status !== 'active') throw new FoundryError('bad_request', `Brand "${b.name}" is archived — restore it before starting new work`); return b; }

  create(i: BrandInput & { name: string }): BrandDto {
    const id = newId('brand'); const now = nowIso();
    try {
      this.db.prepare(`INSERT INTO brands (id,workspace_id,name,domain,description,industry,category,geography,languages,positioning,audience,tone,brand_values,restrictions,products,competitors,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`).run(id, this.workspaceId, i.name.trim(), normDomain(i.domain), i.description ?? null, i.industry ?? null, i.category ?? null, i.geography ?? null,
        JSON.stringify(i.languages ?? []), i.positioning ?? null, i.audience ?? null, i.tone ?? null, i.values ?? null, i.restrictions ?? null, JSON.stringify(i.products ?? []), JSON.stringify(i.competitors ?? []), now, now);
    } catch (e) { if (/UNIQUE/i.test((e as Error).message)) throw new FoundryError('bad_request', `A brand named "${i.name}" already exists`); throw e; }
    this.audit.log('user', 'brand.create', id, { name: i.name });
    this.bus.emit({ type: 'system.notice', payload: { message: `Brand workspace created: ${i.name}`, brandId: id } });
    return this.changed(this.require(id));
  }
  update(id: string, p: BrandInput): BrandDto {
    this.require(id); const sets: string[] = []; const args: unknown[] = [];
    for (const [k, col] of Object.entries(COLS)) { const v = (p as Record<string, unknown>)[k]; if (v !== undefined) { sets.push(`${col}=?`); args.push(k === 'domain' ? normDomain(v as string) : v === '' ? null : v); } }
    for (const k of LISTS) if (p[k] !== undefined) { sets.push(`${k}=?`); args.push(JSON.stringify(p[k])); }
    if (!sets.length) return this.require(id);
    sets.push('updated_at=?'); args.push(nowIso());
    try { this.db.prepare(`UPDATE brands SET ${sets.join(',')} WHERE id=?`).run(...args, id); }
    catch (e) { if (/UNIQUE/i.test((e as Error).message)) throw new FoundryError('bad_request', `A brand named "${p.name}" already exists`); throw e; }
    this.audit.log('user', p.status ? `brand.${p.status === 'archived' ? 'archive' : 'restore'}` : 'brand.update', id, { fields: Object.keys(p) });
    return this.changed(this.require(id));
  }
  /** Delete a brand and everything scoped to it (memories). Workflows are kept for audit but detached; refuses while work is running. */
  remove(id: string) {
    const b = this.require(id);
    const running = (this.db.prepare("SELECT COUNT(*) n FROM workflows WHERE brand_id=? AND kind='live' AND status IN ('planning','running','paused','needs_attention')").get(id) as { n: number }).n
      + (this.db.prepare("SELECT COUNT(*) n FROM research_runs WHERE brand_id=? AND status IN ('queued','running')").get(id) as { n: number }).n;
    if (running) throw new FoundryError('bad_request', `"${b.name}" has ${running} active workflow(s). Stop them before deleting the brand.`);
    this.onRemove?.(id);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM memory_records WHERE brand_id=?').run(id);
      this.db.prepare('UPDATE workflows SET brand_id=NULL WHERE brand_id=?').run(id);
      this.db.prepare('DELETE FROM brands WHERE id=?').run(id);
    })();
    this.audit.log('user', 'brand.delete', id, { name: b.name });
  }

  /** The brand new work is attached to by default (the owner's current selection). */
  active(): string | null {
    const r = this.db.prepare("SELECT value FROM settings WHERE key='active_brand'").get() as { value: string } | undefined;
    const id = r ? safeJson<string | null>(r.value, null) : null;
    return id && this.get(id)?.status === 'active' ? id : null;
  }
  setActive(id: string | null) {
    if (id) this.requireActive(id);
    this.db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('active_brand',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(JSON.stringify(id), nowIso());
    return { activeBrandId: id };
  }
}
