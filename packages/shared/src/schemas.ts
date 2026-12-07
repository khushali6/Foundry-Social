import { z } from 'zod';
import { PERMISSION_CATEGORIES, PERMISSION_LEVELS } from './permissions.js';
import { PROVIDER_KINDS } from './types.js';

export const permissionLevelSchema = z.enum(PERMISSION_LEVELS);
export const permissionCategorySchema = z.enum(PERMISSION_CATEGORIES);

export const createWorkflowBody = z.object({
  brandId: z.string().max(64).nullish(),
  objective: z.string().trim().min(8, 'Describe the objective in a bit more detail').max(8000),
  budgetTokens: z.number().int().positive().nullable().optional(),
});
export const chatBody = z.object({ message: z.string().trim().min(1).max(4000), workflowId: z.string().nullable().optional() });
export const approvalDecisionBody = z.object({ decision: z.enum(['approve', 'reject', 'request_changes']), comment: z.string().max(2000).optional() });

export const appearanceSchema = z.object({
  skin: z.string(), hair: z.string(), hairStyle: z.enum(['bun', 'short', 'ponytail', 'cap', 'long', 'spiky']),
  outfit: z.string(), accent: z.string(), glasses: z.boolean(), headphones: z.boolean(),
});
export const agentConfigPatch = z.object({
  modelConfigId: z.string().nullable().optional(), fallbackModelConfigIds: z.array(z.string()).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(), maxTokens: z.number().int().min(64).max(200000).nullable().optional(),
  budgetTokens: z.number().int().positive().nullable().optional(), budgetCostUsd: z.number().positive().nullable().optional(),
  maxRetries: z.number().int().min(0).max(8).optional(), stepLimit: z.number().int().min(1).max(40).optional(),
  allowedTools: z.array(z.string()).nullable().optional(), profileId: z.string().nullable().optional(),
  permissionOverrides: z.partialRecord(permissionCategorySchema, permissionLevelSchema).optional(),
});
export const createAgentBody = z.object({
  name: z.string().trim().min(1).max(30), role: z.string().trim().min(2).max(80), title: z.string().max(80).optional(),
  personality: z.string().max(1000).default(''), instructions: z.string().max(4000).default(''),
  appearance: appearanceSchema.optional(), canPlan: z.boolean().optional(), config: agentConfigPatch.optional(),
});
export const updateAgentBody = createAgentBody.partial().extend({ enabled: z.boolean().optional() });

export const createProviderBody = z.object({
  kind: z.enum(PROVIDER_KINDS), name: z.string().trim().min(1).max(60), baseUrl: z.string().url().optional(),
  apiKey: z.string().min(1).max(500).optional(),
});
export const updateProviderBody = z.object({ name: z.string().trim().min(1).max(60).optional(), baseUrl: z.string().url().optional(), apiKey: z.string().min(1).max(500).optional() });
export const createModelConfigBody = z.object({
  providerId: z.string(), model: z.string().trim().min(1).max(200), label: z.string().max(80).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(), maxTokens: z.number().int().min(64).max(200000).nullable().optional(),
  inputPricePerM: z.number().min(0).nullable().optional(), outputPricePerM: z.number().min(0).nullable().optional(),
  contextWindow: z.number().int().positive().nullable().optional(),
});
export const updateModelConfigBody = createModelConfigBody.omit({ providerId: true }).partial();

export const memoryBody = z.object({
  scope: z.enum(['agent', 'shared']), agentId: z.string().nullable().optional(),
  kind: z.enum(['fact', 'preference', 'decision', 'lesson', 'task_summary', 'note']).default('note'),
  content: z.string().trim().min(1).max(4000), importance: z.number().min(0).max(1).optional(), retentionDays: z.number().int().positive().nullable().optional(),
});
export const memoryPatch = z.object({ trust: z.enum(['trusted', 'unverified']).optional(), content: z.string().trim().min(1).max(4000).optional(), importance: z.number().min(0).max(1).optional(), kind: memoryBody.shape.kind.optional(), retentionDays: z.number().int().positive().nullable().optional() });

/** Job types that can carry their own default model / media provider (Settings → Providers). */
export const JOB_KINDS = ['research', 'ideation', 'scripting', 'critique', 'strategy', 'chat', 'vision', 'image', 'video', 'audio'] as const;
export const jobKindSchema = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof jobKindSchema>;

export const settingsPatch = z.object({
  maxParallelTasks: z.number().int().min(1).max(12).optional(), maxRetries: z.number().int().min(0).max(8).optional(),
  maxHelpRequestsPerTask: z.number().int().min(0).max(6).optional(), maxMessagesPerWorkflow: z.number().int().min(10).max(500).optional(),
  maxTasksPerPlan: z.number().int().min(2).max(40).optional(), maxRevisions: z.number().int().min(0).max(5).optional(),
  taskTimeoutMs: z.number().int().min(5000).max(3_600_000).optional(), workflowBudgetTokens: z.number().int().positive().nullable().optional(), taskBudgetTokens: z.number().int().positive().nullable().optional(),
  defaultModelConfigId: z.string().nullable().optional(), fallbackModelConfigIds: z.array(z.string()).optional(),
  memoryRetentionDays: z.number().int().positive().nullable().optional(), idleToLoungeSec: z.number().int().min(5).max(3600).optional(),
  notifications: z.object({ sound: z.boolean(), desktop: z.boolean() }).optional(),
  permissions: z.partialRecord(permissionCategorySchema, permissionLevelSchema).optional(),
  searchProvider: z.enum(['duckduckgo', 'brave', 'tavily', 'searxng']).optional(), searchBaseUrl: z.string().url().nullable().optional(),
  emailFrom: z.string().email().nullable().optional(),
  providerConcurrency: z.number().int().min(1).max(32).optional(), modelConcurrency: z.number().int().min(1).max(32).optional(),
  retryBudgetPerMinute: z.number().int().min(0).max(500).optional(),
  jobModelDefaults: z.partialRecord(jobKindSchema, z.string().nullable()).optional(),
  monthlyBudgetUsd: z.number().positive().max(100_000).nullable().optional(), defaultProjectBudgetUsd: z.number().positive().max(10_000).nullable().optional(),
  cacheTtlHours: z.number().int().min(0).max(24 * 30).optional(), embeddingModel: z.string().max(200).nullable().optional(),
  visionRegenerations: z.number().int().min(0).max(3).optional(),
});
export type CreateWorkflowBody = z.infer<typeof createWorkflowBody>;
export type CreateAgentBody = z.infer<typeof createAgentBody>;
export type SettingsPatch = z.infer<typeof settingsPatch>;

const shortText = (n: number) => z.string().trim().max(n).nullish();
export const brandBody = z.object({
  name: z.string().trim().min(1).max(120), domain: z.string().trim().max(200).regex(/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i, 'must be a domain like brand.com').nullish().or(z.literal('')),
  description: shortText(4000), industry: shortText(120), category: shortText(120), geography: shortText(120), languages: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  positioning: shortText(2000), audience: shortText(2000), tone: shortText(1000), values: shortText(1000), restrictions: shortText(2000),
  products: z.array(z.string().trim().min(1).max(120)).max(100).optional(), competitors: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});
export const brandPatch = brandBody.partial().extend({ status: z.enum(['active', 'archived']).optional() });
