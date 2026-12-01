import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';

/** Weights of the 100-point opportunity score (spec §9). Must sum to 100. */
export const DEFAULT_WEIGHTS = { brandFit: 20, audienceResonance: 20, evidenceStrength: 20, culturalRelevance: 15, distinctiveness: 10, feasibility: 10, brandSafety: 5 } as const;
export type ScoreWeights = Record<keyof typeof DEFAULT_WEIGHTS, number>;

export interface IntelSettings {
  /** Hard monthly cap on Firecrawl credits Foundry may spend (Firecrawl's free plan includes a monthly allowance; we stay under it by default). */
  firecrawlMonthlyCredits: number;
  zernioMonthlyRequests: number;
  webFetchesPerRun: number;
  searchQueriesPerRun: number;
  maxPostsPerSync: number;
  maxCommentsPerPost: number;
  /** Uploaded/private media is never sent to a cloud model unless this is on. Local models (Ollama) are always allowed. */
  allowCloudModelsForPrivateContent: boolean;
  transcription: 'auto' | 'off';
  weights: ScoreWeights;
}
export const DEFAULT_INTEL: IntelSettings = {
  firecrawlMonthlyCredits: 500, zernioMonthlyRequests: 1500, webFetchesPerRun: 24, searchQueriesPerRun: 8, maxPostsPerSync: 200, maxCommentsPerPost: 100,
  allowCloudModelsForPrivateContent: false, transcription: 'auto', weights: { ...DEFAULT_WEIGHTS },
};

export type Resource = 'firecrawl_credits' | 'zernio_requests' | 'web_fetches' | 'search_queries';
const LIMIT_OF: Record<Resource, (s: IntelSettings) => number | null> = {
  firecrawl_credits: (s) => s.firecrawlMonthlyCredits, zernio_requests: (s) => s.zernioMonthlyRequests, web_fetches: () => null, search_queries: () => null,
};
const period = () => new Date().toISOString().slice(0, 7);

/** Intel settings + metered usage. A reservation that would cross a hard monthly limit is refused before the call is made. */
export class BudgetService {
  constructor(private db: DB, private bus: EventBus) {}
  settings(): IntelSettings {
    const r = this.db.prepare("SELECT value FROM settings WHERE key='intel'").get() as { value: string } | undefined;
    const s = safeJson<Partial<IntelSettings>>(r?.value, {});
    return { ...DEFAULT_INTEL, ...s, weights: { ...DEFAULT_WEIGHTS, ...(s.weights ?? {}) } };
  }
  patch(p: Partial<IntelSettings>): IntelSettings {
    const next = { ...this.settings(), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as IntelSettings;
    if (p.weights) { next.weights = { ...DEFAULT_WEIGHTS, ...p.weights }; const sum = Object.values(next.weights).reduce((a, b) => a + b, 0); if (Math.round(sum) !== 100) throw new FoundryError('bad_request', `Score weights must sum to 100 (got ${sum})`); }
    this.db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('intel',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(JSON.stringify(next), nowIso());
    return this.settings();
  }
  used(resource: Resource, brandId = ''): number {
    return (this.db.prepare('SELECT COALESCE(SUM(amount),0) n FROM usage_counters WHERE resource=? AND period=? AND (?=\'\' OR brand_id=?)').get(resource, period(), brandId, brandId) as { n: number }).n;
  }
  /** Atomically check the monthly limit and record usage. Throws FoundryError('budget') when it would be exceeded. */
  reserve(resource: Resource, amount: number, brandId: string | null) {
    const limit = LIMIT_OF[resource](this.settings());
    this.db.transaction(() => {
      const used = this.used(resource);
      if (limit !== null && used + amount > limit) {
        this.bus.emit({ type: 'budget.exceeded', payload: { resource, used, limit, brandId, message: `Monthly ${resource.replace('_', ' ')} limit reached (${used}/${limit})` } });
        throw new FoundryError('budget', `Monthly limit for ${resource.replace('_', ' ')} reached (${used}/${limit}). Raise it in Settings → Usage & limits.`);
      }
      this.db.prepare('INSERT INTO usage_counters (resource,period,brand_id,amount,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(resource,period,brand_id) DO UPDATE SET amount=amount+excluded.amount, updated_at=excluded.updated_at')
        .run(resource, period(), brandId ?? '', amount, nowIso());
    })();
  }
  /** Give back a reservation for a call that was never made (e.g. a network error before the request reached the provider). */
  refund(resource: Resource, amount: number, brandId: string | null) {
    this.db.prepare('UPDATE usage_counters SET amount=MAX(0,amount-?), updated_at=? WHERE resource=? AND period=? AND brand_id=?').run(amount, nowIso(), resource, period(), brandId ?? '');
  }
  summary() {
    const s = this.settings();
    return (Object.keys(LIMIT_OF) as Resource[]).map((r) => ({ resource: r, period: period(), used: this.used(r), limit: LIMIT_OF[r](s) }));
  }
}
