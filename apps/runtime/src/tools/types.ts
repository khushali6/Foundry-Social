import { z, type ZodTypeAny } from 'zod';
import type { PermissionCategory, PermissionLevel, AgentDto } from '@foundry/shared';
import type { WorkspaceFs } from '../services/workspaceFs.js';
import type { DeliverableService } from '../services/deliverables.js';
import type { MessageService } from '../services/messages.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { SearchResult } from './search.js';
import type { SafeFetchResult } from './safeFetch.js';
import type { AgentStatus, Fixtures, SideEffect } from '@foundry/shared';

export interface ToolResult { output: string; data?: unknown }
/** Per-run overrides for isolated execution (evaluations / replay): fixture-backed network, a scratch workspace, a domain allow-list. */
export interface ToolEnv { fixtures?: Fixtures; workspace?: WorkspaceFs; allowedDomains?: string[] | null }
export interface ToolHooks {
  consult(fromAgentId: string, toAgent: string, question: string, ctx: { taskId: string; workflowId: string }): Promise<string>;
  addTask(workflowId: string, t: { title: string; description: string; agent: string; dependsOn?: string[]; kind?: 'work' | 'review' | 'deliver' }, by: string): { key: string; id: string };
  workflowStatus(workflowId: string): string;
}
export interface ToolAuth { sessionId: string | null; taskId: string; agentId: string; tool: string }
/** Network access as a capability: allow-list enforced, private ranges blocked, fixture-backed in evaluations. Tools never call fetch directly. */
export interface NetPort { fetch(url: string, o?: { signal?: AbortSignal }): Promise<SafeFetchResult> }
/** Secret-backed operations. The credential itself is never visible to tool code. */
export interface ProxyPort { web(auth: ToolAuth, query: string, max: number, signal?: AbortSignal): Promise<SearchResult[]>; sendMail(auth: ToolAuth, msg: { to: string; subject: string; text: string }): Promise<{ messageId: string }> }
export interface ToolContext {
  agent: AgentDto; taskId: string; workflowId: string; signal: AbortSignal; auth: ToolAuth;
  workspace: WorkspaceFs; deliverables: DeliverableService; messages: MessageService; agents: AgentStore; proxy: ProxyPort; net: NetPort; hooks: ToolHooks;
}
export interface ToolDef<S extends ZodTypeAny = ZodTypeAny> {
  name: string; description: string; category: PermissionCategory; input: S; outputDescription: string; timeoutMs: number;
  execute(args: z.infer<S>, ctx: ToolContext): Promise<ToolResult>;
  /** Short human text for captions + approval requests. */
  describe(args: z.infer<S>): { status: AgentStatus; caption: string; approvalTitle?: string; approvalBody?: string };
  /** Tools that may only run for agents with canPlan. */
  plannerOnly?: boolean;
  /** What running this tool can change outside the agent. Replay/eval modes refuse 'external_effect'; the executor records it on every span. */
  sideEffect: SideEffect;
  /** True if executing twice with the same arguments is harmless (reads, overwrites). False tools are never re-run on restart replay. */
  idempotent: boolean;
  /** Output originates outside Foundry's control (web pages, files, other models) and is wrapped + scanned as untrusted data. */
  untrustedOutput: boolean;
  /** Secret-backed capabilities this tool needs; obtained only through the credential proxy under a task grant. */
  capabilities: string[];
  /** Hard cap on characters returned to the model. */
  maxOutputChars: number;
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
