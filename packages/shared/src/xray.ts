import { z } from 'zod';

/** Brand X-Ray: a free, shareable read of a brand's public website → opportunities, hooks, concepts and a 7-day plan. */
export const xrayInputSchema = z.object({
  url: z.string().trim().min(4).max(500),
  sells: z.string().trim().min(3, 'Say in a few words what you sell').max(300),
  platform: z.enum(['instagram', 'tiktok', 'linkedin', 'youtube']).default('instagram'),
  brandName: z.string().trim().max(120).optional(),
  competitors: z.array(z.string().trim().min(4).max(500)).max(3).optional(),
  brandId: z.string().max(64).optional(),
});
export type XrayInput = z.infer<typeof xrayInputSchema>;

/** A verbatim sentence from a public page, so every claim in the report can be checked. */
export interface XrayEvidence { quote: string; url: string }
export interface XraySignal { key: string; label: string; found: boolean; detail: string; evidence?: XrayEvidence | null }
/** basis: 'site' = grounded in a quote from the site · 'gap' = something the site is missing · 'suggestion' = a reasoned idea, not a fact */
export interface XrayOpportunity { title: string; why: string; idea: string; format: string; basis: 'site' | 'gap' | 'suggestion'; evidence: XrayEvidence[] }
export interface XrayConcept { title: string; angle: string; hook: string; beats: string[]; cta: string }
export interface XrayDay { day: string; format: string; idea: string; hook: string }
export interface XrayCompetitor { url: string; domain: string; ok: boolean; error?: string | null; title?: string | null; keyTerms: string[]; signals: Record<string, boolean>; theyDo: string[]; youDo: string[] }
export interface XrayReport {
  brand: { name: string; domain: string; tagline: string | null; description: string | null; sells: string; platform: string };
  positioning: { summary: string; keyTerms: string[]; promises: XrayEvidence[] };
  signals: XraySignal[];
  gaps: { title: string; detail: string; fix: string }[];
  opportunities: XrayOpportunity[];
  hooks: { text: string; why: string }[];
  concepts: XrayConcept[];
  audienceAngles: { segment: string; angle: string; why: string }[];
  plan: XrayDay[];
  competitors: XrayCompetitor[];
  pages: { url: string; title: string | null; ok: boolean; error?: string | null }[];
  /** rules = built-in analysis only (no AI) · model = an AI model wrote the ideas from the same evidence */
  method: 'rules' | 'model'; model: string | null;
  caveats: string[];
  generatedAt: string;
}
export type XrayStatus = 'queued' | 'running' | 'completed' | 'failed';
export interface XrayDto { id: string; brandId: string; url: string; input: XrayInput; status: XrayStatus; stage: string | null; progress: number; report: XrayReport | null; error: string | null; createdAt: string; updatedAt: string }
