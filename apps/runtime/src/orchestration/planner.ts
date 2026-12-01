import type { TaskKind } from '@foundry/shared';
import type { AgentDto } from '@foundry/shared';
import type { AgentStore } from '../agents/agentStore.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { MemoryService } from '../services/memory.js';
import type { RecoveryService } from '../services/recovery.js';
import type { SettingsService } from '../services/settings.js';
import type { EventBus } from '../events/eventBus.js';
import { FoundryError } from '../errors.js';
import { extractJsonObject } from '../agents/json.js';
import { agentSystemPrompt, teamRoster } from '../agents/prompts.js';
import type { TaskStore, WorkflowStore } from './stores.js';
import { truncate } from '../util/ids.js';
import type { ChatMessage } from '../providers/types.js';

export interface PlanTask { key: string; title: string; description: string; agentId: string; dependsOn: string[]; kind: TaskKind }
export interface Plan { title: string; summary: string; tasks: PlanTask[] }

/** Pure validation so it can be unit-tested without a model. Returns errors that are fed back to the planner for repair. */
export function validatePlan(raw: any, agents: AgentDto[], maxTasks: number, planner: AgentDto): { plan?: Plan; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { errors: ['Reply was not a JSON object'] };
  if (!Array.isArray(raw.tasks) || raw.tasks.length === 0) return { errors: ['"tasks" must be a non-empty array'] };
  if (raw.tasks.length > maxTasks) errors.push(`Too many tasks (${raw.tasks.length}); the maximum is ${maxTasks}. Merge related work.`);
  const enabled = agents.filter((a) => a.enabled);
  const keys = new Set<string>(); const tasks: PlanTask[] = [];
  for (const [i, t] of raw.tasks.entries()) {
    const key = typeof t?.key === 'string' ? t.key.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(key)) { errors.push(`Task #${i + 1}: "key" must be 1-24 chars of letters, digits, _ or -`); continue; }
    if (key === 'plan') errors.push('Task key "plan" is reserved');
    if (keys.has(key)) errors.push(`Duplicate task key "${key}"`);
    keys.add(key);
    const title = typeof t.title === 'string' ? t.title.trim() : ''; const description = typeof t.description === 'string' ? t.description.trim() : '';
    if (title.length < 3) errors.push(`Task ${key}: missing "title"`);
    if (description.length < 15) errors.push(`Task ${key}: "description" must give concrete instructions and the expected output`);
    const agent = enabled.find((a) => a.id === String(t.agent).toLowerCase() || a.name.toLowerCase() === String(t.agent).trim().toLowerCase());
    if (!agent) errors.push(`Task ${key}: unknown agent "${t.agent}". Use one of: ${enabled.map((a) => a.name).join(', ')}`);
    const kind: TaskKind = t.kind === 'review' || t.kind === 'deliver' ? t.kind : 'work';
    tasks.push({ key, title, description, agentId: agent?.id ?? planner.id, dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [], kind });
  }
  for (const t of tasks) for (const d of t.dependsOn) { if (!keys.has(d)) errors.push(`Task ${t.key}: dependsOn references unknown key "${d}"`); if (d === t.key) errors.push(`Task ${t.key} depends on itself`); }
  // cycle detection (Kahn)
  const indeg = new Map(tasks.map((t) => [t.key, t.dependsOn.filter((d) => keys.has(d)).length])); const q = [...indeg].filter(([, n]) => n === 0).map(([k]) => k); let seen = 0;
  while (q.length) { const k = q.shift()!; seen++; for (const t of tasks) if (t.dependsOn.includes(k)) { indeg.set(t.key, indeg.get(t.key)! - 1); if (indeg.get(t.key) === 0) q.push(t.key); } }
  if (seen !== tasks.length && errors.length === 0) errors.push('The dependency graph contains a cycle');
  for (const t of tasks) if (t.kind === 'review' && t.dependsOn.length === 0) errors.push(`Review task ${t.key} must depend on the task(s) it reviews`);
  if (errors.length) return { errors };
  // Auto-fix: a deliver task without dependencies waits for every leaf; ensure a final deliver task exists.
  const leaves = (excl?: string) => tasks.filter((t) => t.key !== excl && t.kind !== 'deliver' && !tasks.some((o) => o.dependsOn.includes(t.key))).map((t) => t.key);
  for (const t of tasks) if (t.kind === 'deliver' && t.dependsOn.length === 0) t.dependsOn = leaves(t.key);
  if (!tasks.some((t) => t.kind === 'deliver')) {
    const deliverer = enabled.find((a) => a.id === 'leo') ?? enabled.find((a) => /deliver|operation/i.test(a.role)) ?? planner;
    let key = 'deliver'; while (keys.has(key)) key += '_';
    tasks.push({ key, title: 'Deliver the final result', description: 'Consolidate all approved results from your teammates into the final deliverable using generate_report, summarise the outcome and list any open issues honestly.', agentId: deliverer.id, dependsOn: leaves(), kind: 'deliver' });
  }
  return { plan: { title: truncate(String(raw.title ?? '').trim() || 'Workflow', 90), summary: String(raw.summary ?? '').trim(), tasks }, errors: [] };
}

export class Planner {
  constructor(private agents: AgentStore, private gateway: ModelGateway, private memory: MemoryService, private recovery: RecoveryService, private settings: SettingsService, private bus: EventBus, private tasks: TaskStore, private workflows: WorkflowStore) {}

  async createPlan(workflowId: string, signal: AbortSignal): Promise<Plan> {
    const wf = this.workflows.require(workflowId);
    const planner = this.agents.planner();
    if (!planner) throw new FoundryError('missing_input', 'No enabled agent is allowed to plan (enable Mira or mark an agent as coordinator).');
    const team = this.agents.list(); const max = this.settings.get().maxTasksPerPlan;
    const mem = this.memory.retrieve({ agentId: planner.id, query: wf.objective, limit: 5, brandId: wf.brand_id ?? null });
    const planTask = this.tasks.byKey(workflowId, 'plan');
    const system = `${agentSystemPrompt(planner, team, [], 'chat')}

You are now PLANNING a workflow. Break the owner's objective into concrete tasks, each assigned to the best-suited colleague, with explicit dependencies. Reply with exactly ONE JSON object and nothing else:
{"title":"<short title>","summary":"<approach in 1-3 sentences>","tasks":[{"key":"t1","title":"<short>","description":"<specific instructions incl. the exact output expected>","agent":"<colleague name>","dependsOn":["<keys>"],"kind":"work|review|deliver"}]}
Rules:
- Use only these colleagues (never yourself for specialist work):
${teamRoster(team)}
- Run independent work in parallel (no dependency between them). Chain work that needs earlier results via dependsOn.
- Research must preserve source URLs. Creative/ideation tasks must not invent facts.
- Add a "review" task (assigned to the quality reviewer) that dependsOn the work it checks whenever correctness matters.
- Finish with ONE "deliver" task (assigned to the delivery owner) that dependsOn the final reviewed work.
- Anything that sends email or publishes content must be DRAFTED only; sending is a separate step that needs the owner's approval — say so in the task description.
- At most ${max} tasks. Keys: letters/digits/_/-.`;
    const user = `Owner's objective:\n${wf.objective}${mem.length ? `\n\nRelevant memory:\n${mem.map((m) => `- ${truncate(m.content, 300)}`).join('\n')}` : ''}`;
    const messages: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
    let openRepair: string | null = null;
    for (let round = 0; round <= 2; round++) {
      const res = await this.gateway.call({ agentId: planner.id, workflowId, taskId: planTask?.id, messages, purpose: 'plan', json: true, signal });
      const raw = extractJsonObject(res.text);
      const v = validatePlan(raw, team, max, planner);
      if (v.plan) { if (openRepair) this.recovery.finish(openRepair, 'succeeded', 'Valid plan produced'); return v.plan; }
      if (openRepair) this.recovery.finish(openRepair, 'failed', 'Plan still invalid');
      if (round === 2) throw new FoundryError('invalid_deliverable', `Could not produce a valid plan: ${v.errors.join('; ')}`);
      openRepair = this.recovery.begin({ workflowId, taskId: planTask?.id, agentId: planner.id, failureKind: raw ? 'invalid_deliverable' : 'invalid_json', error: v.errors.join('; '), strategy: 'repair_plan', detail: `Asked ${planner.name} to fix the plan (${round + 1}/2)` });
      messages.push({ role: 'assistant', content: res.text }, { role: 'user', content: `Your plan was rejected:\n- ${v.errors.join('\n- ')}\nReply with the corrected JSON object only.` });
    }
    throw new FoundryError('invalid_deliverable', 'Planning failed');
  }
}
