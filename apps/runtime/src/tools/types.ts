import { z, type ZodTypeAny } from 'zod';
import type { PermissionCategory, PermissionLevel, AgentDto } from '@foundry/shared';
import type { WorkspaceFs } from '../services/workspaceFs.js';
import type { DeliverableService } from '../services/deliverables.js';
import type { MessageService } from '../services/messages.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { SearchService } from './search.js';
import type { Mailer } from './mailer.js';
import type { RuntimeConfig } from '../config.js';
import type { AgentStatus } from '@foundry/shared';

export interface ToolResult { output: string; data?: unknown }
export interface ToolHooks {
  consult(fromAgentId: string, toAgent: string, question: string, ctx: { taskId: string; workflowId: string }): Promise<string>;
  addTask(workflowId: string, t: { title: string; description: string; agent: string; dependsOn?: string[]; kind?: 'work' | 'review' | 'deliver' }, by: string): { key: string; id: string };
  workflowStatus(workflowId: string): string;
}
export interface ToolContext {
  agent: AgentDto; taskId: string; workflowId: string; signal: AbortSignal;
  workspace: WorkspaceFs; deliverables: DeliverableService; messages: MessageService; agents: AgentStore; search: SearchService; mailer: Mailer; cfg: RuntimeConfig; hooks: ToolHooks;
}
export interface ToolDef<S extends ZodTypeAny = ZodTypeAny> {
  name: string; description: string; category: PermissionCategory; input: S; outputDescription: string; timeoutMs: number;
  execute(args: z.infer<S>, ctx: ToolContext): Promise<ToolResult>;
  /** Short human text for captions + approval requests. */
  describe(args: z.infer<S>): { status: AgentStatus; caption: string; approvalTitle?: string; approvalBody?: string };
  /** Tools that may only run for agents with canPlan. */
  plannerOnly?: boolean;
}

/** Minimal zod → JSON-schema converter, enough to show models and the UI what a tool accepts. */
export function zodToJsonSchema(t: ZodTypeAny): any {
  const def: any = t._def;
  switch (def.typeName) {
    case 'ZodObject': { const shape = def.shape(); const props: Record<string, unknown> = {}; const req: string[] = []; for (const [k, v] of Object.entries<ZodTypeAny>(shape)) { props[k] = zodToJsonSchema(v); if (!v.isOptional()) req.push(k); } return { type: 'object', properties: props, ...(req.length ? { required: req } : {}) }; }
    case 'ZodString': return { type: 'string', ...(def.description ? { description: def.description } : {}) };
    case 'ZodNumber': return { type: 'number', ...(def.description ? { description: def.description } : {}) };
    case 'ZodBoolean': return { type: 'boolean' };
    case 'ZodArray': return { type: 'array', items: zodToJsonSchema(def.type) };
    case 'ZodEnum': return { type: 'string', enum: def.values };
    case 'ZodOptional': case 'ZodNullable': return zodToJsonSchema(def.innerType);
    case 'ZodDefault': return { ...zodToJsonSchema(def.innerType), default: def.defaultValue() };
    case 'ZodRecord': return { type: 'object', additionalProperties: zodToJsonSchema(def.valueType) };
    default: return {};
  }
}
export type { PermissionCategory, PermissionLevel };
