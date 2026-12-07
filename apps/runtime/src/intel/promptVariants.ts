import type { ApprovalDto, PromptStage, PromptVariantDto } from '@foundry/shared';
import { PROMPT_STAGES } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ApprovalService } from '../services/approvals.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { screen } from '../security/untrusted.js';

/**
 * Studio prompt variants: an extra instruction block appended to one stage's system prompt (ideation, judge, hooks, scripting,
 * critique). A variant is written by the owner (or proposed), A/B-tested on the fixed test briefs, and only becomes active after the
 * owner approves the promotion. At most one variant per stage is active; retiring it restores the built-in prompt.
 */
export class PromptVariantService {
  constructor(private db: DB, private bus: EventBus, private approvals: ApprovalService) {
    approvals.onResolved((a) => this.onApproval(a));
  }
  private dto(r: Record<string, any>): PromptVariantDto { return { id: r.id, stage: r.stage, name: r.name, addendum: r.addendum, status: r.status, approvalId: r.approval_id, createdAt: r.created_at, promotedAt: r.promoted_at }; }
  list(): PromptVariantDto[] { return (this.db.prepare('SELECT * FROM prompt_variants ORDER BY created_at DESC, rowid DESC').all() as Record<string, any>[]).map((r) => this.dto(r)); }
  get(id: string): PromptVariantDto { const r = this.db.prepare('SELECT * FROM prompt_variants WHERE id=?').get(id) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Prompt variant not found'); return this.dto(r); }
  /** Active addendum for a stage ('' when the built-in prompt is used). */
  addendum(stage: PromptStage): string { return (this.db.prepare("SELECT addendum FROM prompt_variants WHERE stage=? AND status='active' ORDER BY promoted_at DESC LIMIT 1").get(stage) as { addendum: string } | undefined)?.addendum ?? ''; }
  create(i: { stage: string; name: string; addendum: string }): PromptVariantDto {
    if (!(PROMPT_STAGES as readonly string[]).includes(i.stage)) throw new FoundryError('bad_request', `Stage must be one of ${PROMPT_STAGES.join(', ')}`);
    const addendum = i.addendum.trim().slice(0, 3000); if (addendum.length < 10) throw new FoundryError('bad_request', 'Write the extra instructions (at least a sentence)');
    const hits = screen(addendum); if (hits.length) throw new FoundryError('bad_request', `The instructions look like a prompt-injection pattern (${hits.join(', ')}). Rephrase them as plain creative guidance.`);
    const id = newId('pv'); this.db.prepare('INSERT INTO prompt_variants (id,stage,name,addendum,status,created_at) VALUES (?,?,?,?,?,?)').run(id, i.stage, i.name.trim().slice(0, 80) || `${i.stage} variant`, addendum, 'draft', nowIso());
    return this.get(id);
  }
  setStatus(id: string, status: PromptVariantDto['status']) { this.db.prepare('UPDATE prompt_variants SET status=? WHERE id=?').run(status, id); this.bus.emit({ type: 'system.notice', payload: { area: 'prompt_variants', id, status } }); return this.get(id); }
  /** Ask the owner to promote a tested variant. Nothing changes until approved. */
  requestPromotion(id: string, evidence: string): PromptVariantDto {
    const v = this.get(id); if (v.status === 'active') return v;
    const a = this.approvals.request({ agentId: 'ava', kind: 'escalation', dedupeKey: `prompt-variant:${id}`, title: `Use prompt variant “${v.name}” for ${v.stage}`, description: `${evidence}\n\nInstructions added to the ${v.stage} prompt:\n${v.addendum}`, proposedAction: { type: 'studio.promptVariant', variantId: id } });
    this.db.prepare("UPDATE prompt_variants SET status='pending_approval', approval_id=? WHERE id=?").run(a.id, id);
    return this.get(id);
  }
  retire(id: string) { return this.setStatus(id, 'retired'); }
  private onApproval(a: ApprovalDto) {
    const pa = a.proposedAction as { type?: string; variantId?: string }; if (pa.type !== 'studio.promptVariant' || !pa.variantId) return;
    const v = this.db.prepare('SELECT * FROM prompt_variants WHERE id=?').get(pa.variantId) as Record<string, any> | undefined; if (!v || v.approval_id !== a.id) return;
    if (a.status === 'approved') {
      this.db.transaction(() => { this.db.prepare("UPDATE prompt_variants SET status='retired' WHERE stage=? AND status='active'").run(v.stage); this.db.prepare("UPDATE prompt_variants SET status='active', promoted_at=? WHERE id=?").run(nowIso(), v.id); })();
    } else this.db.prepare("UPDATE prompt_variants SET status='rejected' WHERE id=?").run(v.id);
    this.bus.emit({ type: 'system.notice', payload: { area: 'prompt_variants', id: v.id } });
  }
}
