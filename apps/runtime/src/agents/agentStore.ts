import type { AgentConfigDto, AgentDto, Appearance } from '@foundry/shared';
import { DESK_SLOTS, DEFAULT_PERMISSIONS } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { DEFAULT_AGENTS, LEGACY_ROLES, PREVIOUS_DEFAULT_ROLES, RETIRED_AGENTS } from './defaults.js';

const PALETTE_SKIN = ['#f2c9a5', '#e8b88f', '#d9a37a', '#c68d6a', '#a9744f'];
const PALETTE_OUTFIT = ['#0ea5e9', '#f97316', '#10b981', '#e11d48', '#8b5cf6', '#14b8a6'];

export class AgentStore {
  constructor(private db: DB, private workspaceId: string) {}

  seedDefaults() {
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM agents').get() as { n: number }).n;
    if (count > 0) return this.upgradeDefaults();
    const now = nowIso();
    this.db.transaction(() => {
      for (const a of DEFAULT_AGENTS) {
        this.db.prepare('INSERT INTO agents (id,workspace_id,name,role,title,personality,instructions,appearance,desk_slot,enabled,builtin,can_plan,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,1,?,?,?)')
          .run(a.id, this.workspaceId, a.name, a.role, a.title, a.personality, a.instructions, JSON.stringify(a.appearance), a.deskSlot, a.canPlan ? 1 : 0, now, now);
        this.db.prepare('INSERT INTO agent_configs (agent_id, allowed_tools) VALUES (?,?)').run(a.id, a.allowedTools ? JSON.stringify(a.allowedTools) : null);
      }
      this.db.prepare("INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES ('agents_seeded',?,?)").run(JSON.stringify(DEFAULT_AGENTS.map((a) => a.id)), now);
    })();
  }
  /**
   * Existing workspaces: add built-in agents introduced since they were created (once — a deleted agent is not re-added) and move
   * built-ins that still carry an old default role to the studio roles. Anything the owner edited is left alone.
   */
  private upgradeDefaults() {
    const now = nowIso();
    const seeded = new Set<string>(JSON.parse((this.db.prepare("SELECT value FROM settings WHERE key='agents_seeded'").get() as { value: string } | undefined)?.value ?? JSON.stringify(Object.keys(LEGACY_ROLES))));
    this.db.transaction(() => {
      for (const a of DEFAULT_AGENTS) {
        const row = this.db.prepare('SELECT role, builtin FROM agents WHERE id=?').get(a.id) as { role: string; builtin: number } | undefined;
        if (!row && !seeded.has(a.id)) {
          const slotTaken = (this.db.prepare('SELECT COUNT(*) n FROM agents WHERE desk_slot=?').get(a.deskSlot) as { n: number }).n > 0;
          const slot = slotTaken ? ((this.db.prepare('SELECT COALESCE(MAX(desk_slot),-1)+1 n FROM agents').get() as { n: number }).n) : a.deskSlot;
          this.db.prepare('INSERT INTO agents (id,workspace_id,name,role,title,personality,instructions,appearance,desk_slot,enabled,builtin,can_plan,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,1,?,?,?)')
            .run(a.id, this.workspaceId, a.name, a.role, a.title, a.personality, a.instructions, JSON.stringify(a.appearance), slot, a.canPlan ? 1 : 0, now, now);
          this.db.prepare('INSERT INTO agent_configs (agent_id, allowed_tools) VALUES (?,?)').run(a.id, a.allowedTools ? JSON.stringify(a.allowedTools) : null);
        } else if (row && row.builtin && LEGACY_ROLES[a.id] === row.role) {
          this.db.prepare('UPDATE agents SET role=?, title=?, personality=?, updated_at=? WHERE id=?').run(a.role, a.title, a.personality, now, a.id);
        } else if (row && row.builtin && PREVIOUS_DEFAULT_ROLES[a.id] === row.role) {
          this.db.prepare('UPDATE agents SET role=?, title=?, personality=?, instructions=?, updated_at=? WHERE id=?').run(a.role, a.title, a.personality, a.instructions, now, a.id);
        }
        seeded.add(a.id);
      }
      // The team is four people now: built-in teammates whose work moved to Mira or Noah are disabled. Their rows stay so old tasks,
      // messages and approvals still resolve; list() hides them.
      for (const id of RETIRED_AGENTS) this.db.prepare('UPDATE agents SET enabled=0, updated_at=? WHERE id=? AND builtin=1 AND enabled=1').run(now, id);
      this.db.prepare("INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES ('agents_seeded',?,?)").run(JSON.stringify([...seeded]), now);
    })();
  }

  private row(id: string) { return this.db.prepare('SELECT a.*, c.model_config_id, c.fallback_model_config_ids, c.temperature, c.max_tokens, c.budget_tokens, c.budget_cost_usd, c.max_retries, c.step_limit, c.allowed_tools, c.permission_overrides, c.profile_id FROM agents a JOIN agent_configs c ON c.agent_id=a.id WHERE a.id=?').get(id) as Record<string, any> | undefined; }
  private toDto(r: Record<string, any>): AgentDto {
    const config: AgentConfigDto = {
      modelConfigId: r.model_config_id ?? null, fallbackModelConfigIds: safeJson(r.fallback_model_config_ids, []), temperature: r.temperature, maxTokens: r.max_tokens,
      budgetTokens: r.budget_tokens, budgetCostUsd: r.budget_cost_usd, maxRetries: r.max_retries, stepLimit: r.step_limit, allowedTools: r.allowed_tools ? safeJson(r.allowed_tools, null) : null,
      permissionOverrides: safeJson(r.permission_overrides, {}), profileId: r.profile_id ?? null,
    };
    return { id: r.id, name: r.name, role: r.role, title: r.title, personality: r.personality, instructions: r.instructions, appearance: safeJson<Appearance>(r.appearance, DEFAULT_AGENTS[0].appearance), deskSlot: r.desk_slot, enabled: !!r.enabled, builtin: !!r.builtin, canPlan: !!r.can_plan, config };
  }
  list(): AgentDto[] {
    const retired = RETIRED_AGENTS.map(() => '?').join(',');
    return (this.db.prepare(`SELECT id FROM agents WHERE NOT (builtin=1 AND id IN (${retired})) ORDER BY desk_slot, created_at`).all(...RETIRED_AGENTS) as { id: string }[]).map((r) => this.toDto(this.row(r.id)!));
  }
  get(id: string): AgentDto | null { const r = this.row(id); return r ? this.toDto(r) : null; }
  require(id: string): AgentDto { const a = this.get(id); if (!a) throw new FoundryError('missing_input', `Unknown agent "${id}"`); return a; }
  findByNameOrId(x: string): AgentDto | null {
    const k = x.trim().toLowerCase();
    return this.list().find((a) => a.id === k || a.name.toLowerCase() === k) ?? null;
  }
  planner(): AgentDto | null { return this.list().find((a) => a.canPlan && a.enabled) ?? null; }

  create(i: { name: string; role: string; title?: string; personality?: string; instructions?: string; appearance?: Appearance; canPlan?: boolean; config?: Partial<AgentConfigDto> }): AgentDto {
    if (this.findByNameOrId(i.name)) throw new FoundryError('bad_request', `An agent named "${i.name}" already exists`);
    const used = new Set(this.list().map((a) => a.deskSlot));
    const slot = DESK_SLOTS.map((d) => d.slot).find((s) => !used.has(s));
    if (slot === undefined) throw new FoundryError('bad_request', `The office has ${DESK_SLOTS.length} workstations and all are occupied`);
    const id = i.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || newId('agent');
    const idFinal = this.get(id) ? newId('agent') : id;
    const n = this.list().length;
    const appearance = i.appearance ?? { skin: PALETTE_SKIN[n % PALETTE_SKIN.length], hair: '#2b2118', hairStyle: (['short', 'long', 'spiky', 'bun', 'ponytail'] as const)[n % 5], outfit: PALETTE_OUTFIT[n % PALETTE_OUTFIT.length], accent: '#c084fc', glasses: n % 2 === 0, headphones: n % 3 === 0 };
    const now = nowIso();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO agents (id,workspace_id,name,role,title,personality,instructions,appearance,desk_slot,enabled,builtin,can_plan,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,0,?,?,?)')
        .run(idFinal, this.workspaceId, i.name.trim(), i.role, i.title ?? '', i.personality ?? '', i.instructions ?? '', JSON.stringify(appearance), slot, i.canPlan ? 1 : 0, now, now);
      this.db.prepare('INSERT INTO agent_configs (agent_id) VALUES (?)').run(idFinal);
    })();
    if (i.config) this.updateConfig(idFinal, i.config);
    return this.get(idFinal)!;
  }
  update(id: string, p: Partial<{ name: string; role: string; title: string; personality: string; instructions: string; appearance: Appearance; canPlan: boolean; enabled: boolean; config: Partial<AgentConfigDto> }>): AgentDto {
    this.require(id);
    const sets: [string, unknown][] = [];
    if (p.name !== undefined) { const other = this.findByNameOrId(p.name); if (other && other.id !== id) throw new FoundryError('bad_request', `An agent named "${p.name}" already exists`); sets.push(['name', p.name.trim()]); }
    if (p.role !== undefined) sets.push(['role', p.role]);
    if (p.title !== undefined) sets.push(['title', p.title]);
    if (p.personality !== undefined) sets.push(['personality', p.personality]);
    if (p.instructions !== undefined) sets.push(['instructions', p.instructions]);
    if (p.appearance !== undefined) sets.push(['appearance', JSON.stringify(p.appearance)]);
    if (p.canPlan !== undefined) sets.push(['can_plan', p.canPlan ? 1 : 0]);
    if (p.enabled !== undefined) sets.push(['enabled', p.enabled ? 1 : 0]);
    for (const [k, v] of sets) this.db.prepare(`UPDATE agents SET ${k}=?, updated_at=? WHERE id=?`).run(v, nowIso(), id);
    if (p.config) this.updateConfig(id, p.config);
    return this.get(id)!;
  }
  updateConfig(id: string, c: Partial<AgentConfigDto>) {
    const map: Record<string, [string, (v: any) => unknown]> = {
      modelConfigId: ['model_config_id', (v) => v], fallbackModelConfigIds: ['fallback_model_config_ids', (v) => JSON.stringify(v)], temperature: ['temperature', (v) => v], maxTokens: ['max_tokens', (v) => v],
      budgetTokens: ['budget_tokens', (v) => v], budgetCostUsd: ['budget_cost_usd', (v) => v], maxRetries: ['max_retries', (v) => v], stepLimit: ['step_limit', (v) => v],
      allowedTools: ['allowed_tools', (v) => (v == null ? null : JSON.stringify(v))], permissionOverrides: ['permission_overrides', (v) => JSON.stringify(v)], profileId: ['profile_id', (v) => v],
    };
    for (const [k, v] of Object.entries(c)) if (v !== undefined && map[k]) this.db.prepare(`UPDATE agent_configs SET ${map[k][0]}=? WHERE agent_id=?`).run(map[k][1](v), id);
  }
  remove(id: string) {
    const a = this.require(id);
    if (a.builtin) throw new FoundryError('bad_request', 'Built-in agents cannot be deleted — disable them instead');
    const active = this.db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE agent_id=? AND status IN ('pending','queued','running','waiting_approval')").get(id) as { n: number };
    if (active.n) throw new FoundryError('bad_request', 'Agent has active tasks; stop or reassign them first');
    const history = this.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE agent_id=? OR original_agent_id=?').get(id, id) as { n: number };
    if (history.n) throw new FoundryError('bad_request', `${a.name} has work history (${history.n} task(s)) — disable the agent instead of deleting it`);
    this.db.prepare('DELETE FROM agents WHERE id=?').run(id);
  }
}
export { DEFAULT_PERMISSIONS };
