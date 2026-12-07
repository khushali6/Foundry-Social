import type { SettingsDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { nowIso, safeJson } from '../util/ids.js';

export const DEFAULT_SETTINGS: SettingsDto = {
  maxParallelTasks: 3, maxRetries: 3, maxHelpRequestsPerTask: 2, maxMessagesPerWorkflow: 150, maxTasksPerPlan: 14, maxRevisions: 2,
  taskTimeoutMs: 600_000, workflowBudgetTokens: null, taskBudgetTokens: null, defaultModelConfigId: null, fallbackModelConfigIds: [],
  memoryRetentionDays: null, idleToLoungeSec: 45, notifications: { sound: false, desktop: false }, permissions: {},
  searchProvider: 'duckduckgo', searchBaseUrl: null, emailFrom: null, smtpConfigured: false,
  providerConcurrency: 4, modelConcurrency: 2, retryBudgetPerMinute: 30, jobModelDefaults: {},
  monthlyBudgetUsd: null, defaultProjectBudgetUsd: null, cacheTtlHours: 24, embeddingModel: null, visionRegenerations: 1,
};

export class SettingsService {
  private cache: SettingsDto | null = null;
  constructor(private db: DB, private smtpConfigured: () => boolean = () => false) {}
  get(): SettingsDto {
    if (!this.cache) {
      const row = this.db.prepare("SELECT value FROM settings WHERE key='app'").get() as { value: string } | undefined;
      this.cache = { ...DEFAULT_SETTINGS, ...safeJson<Partial<SettingsDto>>(row?.value, {}) };
    }
    return { ...this.cache, smtpConfigured: this.smtpConfigured() };
  }
  patch(p: Partial<SettingsDto>): SettingsDto {
    const next = { ...this.get(), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as SettingsDto;
    if (p.permissions) next.permissions = { ...p.permissions };
    this.db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('app',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(JSON.stringify(next), nowIso());
    this.cache = next;
    return this.get();
  }
}
