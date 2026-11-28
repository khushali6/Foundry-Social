import { DEFAULT_PERMISSIONS, type ToolDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { nowIso } from '../util/ids.js';
import { zodToJsonSchema, type ToolDef } from './types.js';
import { BUILTIN_TOOLS } from './builtin.js';

export class ToolRegistry {
  private tools = new Map<string, ToolDef>();
  constructor() { for (const t of BUILTIN_TOOLS) this.register(t); }
  register(t: ToolDef) { this.tools.set(t.name, t); }
  get(name: string) { return this.tools.get(name); }
  all() { return [...this.tools.values()]; }
  dto(t: ToolDef): ToolDto { return { name: t.name, description: t.description, category: t.category, inputSchema: zodToJsonSchema(t.input), sideEffect: t.sideEffect, idempotent: t.idempotent, untrustedOutput: t.untrustedOutput, capabilities: t.capabilities, outputDescription: t.outputDescription, timeoutMs: t.timeoutMs, defaultLevel: DEFAULT_PERMISSIONS[t.category] }; }
  list(): ToolDto[] { return this.all().map((t) => this.dto(t)); }
  /** Persist definitions so they are inspectable/auditable in the database. */
  syncToDb(db: DB) {
    const up = db.prepare('INSERT INTO tool_definitions (name,description,category,input_schema,output_description,timeout_ms,default_level,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET description=excluded.description, category=excluded.category, input_schema=excluded.input_schema, output_description=excluded.output_description, timeout_ms=excluded.timeout_ms, default_level=excluded.default_level, updated_at=excluded.updated_at');
    db.transaction(() => { for (const t of this.all()) { const d = this.dto(t); up.run(d.name, d.description, d.category, JSON.stringify(d.inputSchema), d.outputDescription, d.timeoutMs, d.defaultLevel, nowIso()); } })();
  }
}
