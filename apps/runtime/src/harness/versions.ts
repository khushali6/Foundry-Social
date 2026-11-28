import { createHash } from 'node:crypto';
import type { ConfigVersionDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { AuditLog } from '../services/audit.js';
import { FoundryError } from '../errors.js';
import { newId, nowIso, safeJson } from '../util/ids.js';

export type VersionKind = ConfigVersionDto['kind'];
export const hashOf = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

/** Immutable, append-only version history with an "active" pointer per (kind, ref). Rollback = moving the pointer; history is never rewritten. */
export class VersionService {
  constructor(private db: DB, private bus: EventBus, private audit: AuditLog) {}
  private toDto(r: Record<string, any>, activeId: string | null): ConfigVersionDto {
    return { id: r.id, kind: r.kind, refId: r.ref_id, version: r.version, content: safeJson(r.content, null), note: r.note, createdBy: r.created_by, createdAt: r.created_at, parentVersionId: r.parent_version_id, active: r.id === activeId };
  }
  activeId(kind: VersionKind, refId: string): string | null { return (this.db.prepare('SELECT active_version_id a FROM config_pointers WHERE kind=? AND ref_id=?').get(kind, refId) as { a: string } | undefined)?.a ?? null; }
  get(id: string): ConfigVersionDto | null {
    const r = this.db.prepare('SELECT * FROM config_versions WHERE id=?').get(id) as Record<string, any> | undefined;
    return r ? this.toDto(r, this.activeId(r.kind, r.ref_id)) : null;
  }
  require(id: string): ConfigVersionDto { const v = this.get(id); if (!v) throw new FoundryError('missing_input', `Version ${id} not found`); return v; }
  active(kind: VersionKind, refId: string): ConfigVersionDto | null { const a = this.activeId(kind, refId); return a ? this.get(a) : null; }
  list(kind: VersionKind, refId: string): ConfigVersionDto[] {
    const a = this.activeId(kind, refId);
    return (this.db.prepare('SELECT * FROM config_versions WHERE kind=? AND ref_id=? ORDER BY version DESC').all(kind, refId) as Record<string, any>[]).map((r) => this.toDto(r, a));
  }
  create(kind: VersionKind, refId: string, content: unknown, o: { note?: string; createdBy?: string; activate?: boolean } = {}): ConfigVersionDto {
    const prev = this.db.prepare('SELECT id, version FROM config_versions WHERE kind=? AND ref_id=? ORDER BY version DESC LIMIT 1').get(kind, refId) as { id: string; version: number } | undefined;
    const id = newId('ver');
    this.db.prepare('INSERT INTO config_versions (id,kind,ref_id,version,content,note,created_by,created_at,parent_version_id) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, kind, refId, (prev?.version ?? 0) + 1, JSON.stringify(content), o.note ?? null, o.createdBy ?? 'owner', nowIso(), this.activeId(kind, refId) ?? prev?.id ?? null);
    if (o.activate !== false) this.setActive(kind, refId, id);
    return this.require(id);
  }
  setActive(kind: VersionKind, refId: string, versionId: string) {
    this.db.prepare('INSERT INTO config_pointers (kind,ref_id,active_version_id,updated_at) VALUES (?,?,?,?) ON CONFLICT(kind,ref_id) DO UPDATE SET active_version_id=excluded.active_version_id, updated_at=excluded.updated_at').run(kind, refId, versionId, nowIso());
  }
  activate(versionId: string, by = 'owner', why = 'activate'): ConfigVersionDto {
    const v = this.require(versionId); const before = this.activeId(v.kind, v.refId);
    this.setActive(v.kind, v.refId, v.id);
    this.audit.log(by, `harness.${why}`, v.refId, { kind: v.kind, from: before, to: v.id, version: v.version });
    this.bus.emit({ type: 'harness.version_changed', payload: { kind: v.kind, refId: v.refId, versionId: v.id, version: v.version, previous: before, reason: why } });
    return this.require(versionId);
  }
  /** Line-level change summary between two JSON documents (keys changed, pretty-printed values). */
  diff(aId: string, bId: string): { path: string; from: unknown; to: unknown }[] {
    const a = this.require(aId).content, b = this.require(bId).content; const out: { path: string; from: unknown; to: unknown }[] = [];
    const walk = (x: any, y: any, path: string) => {
      if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], path ? `${path}.${k}` : k); }
      else if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path, from: x, to: y });
    };
    walk(a, b, ''); return out;
  }
}
