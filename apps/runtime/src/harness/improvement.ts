import { createHash } from 'node:crypto';
import type { ApprovalDto, Assertion, EvalComparisonDto, FailureClusterDto, FinalRule, Fixtures, HarnessConfig, OutcomeStats, ProposalDto, ProposalMonitorDto, ProposalStatus } from '@foundry/shared';
import { parseHarnessConfig } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ApprovalService } from '../services/approvals.js';
import type { AuditLog } from '../services/audit.js';
import type { AgentStore } from '../agents/agentStore.js';
import type { TraceService } from '../services/trace.js';
import { FoundryError } from '../errors.js';
import { newId, nowIso, safeJson, truncate } from '../util/ids.js';
import type { EvalService } from './evals.js';
import type { SessionService } from './sessions.js';
import type { VersionService } from './versions.js';

type Category = 'missing_sources' | 'inaccurate' | 'incomplete' | 'style' | 'other';
const CATEGORIES: [Category, RegExp][] = [
  ['missing_sources', /\b(source|sources|url|urls|cite|cited|citation|citations|unsourced|reference|references|link)\b/i],
  ['inaccurate', /(incorrect|inaccurate|wrong|false|unverified|unsupported|fabricat|hallucinat|contradict)/i],
  ['incomplete', /\b(incomplete|missing|omitted|omits|lacks?|does not cover|only covers|not enough|thin)\b/i],
  ['style', /\b(tone|voice|style|format|formatting|wording|clarity|verbose|structure)\b/i],
];
export const categorize = (text: string): Category => CATEGORIES.find(([, re]) => re.test(text))?.[0] ?? 'other';
const sig = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(':');
const idOf = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10);

/** A proposed change expressed as data, so it can be validated against the allow-list, diffed, evaluated and rolled back. */
export interface PatchSpec { addRules?: FinalRule[]; addendum?: string[]; loop?: Partial<HarnessConfig['loop']>; compaction?: Partial<HarnessConfig['context']['compaction']>; memoryLimit?: number }
const RULE_GROUNDED: FinalRule = { type: 'urls_grounded', severity: 'reject', when: 'always' };
const RULE_CITES: FinalRule = { type: 'require_urls', value: 1, severity: 'reject', when: 'web_tools_used' };

/** Rule table: failure pattern → plain-language hypothesis → concrete, bounded configuration change. Deliberately explicit and auditable (no hidden model rewriting production prompts). */
function diagnose(c: { source: FailureClusterDto['source']; kind: string }, cfg: HarnessConfig): { hypothesis: string; patch: PatchSpec | null } {
  const rulesText = cfg.verification.rules.filter((r) => r.severity === 'reject').map((r) => r.type.replace(/_/g, ' ')).join(', ');
  if (c.source === 'review_issue' || c.source === 'eval_failure') {
    switch (c.kind) {
      case 'missing_sources': case 'urls_grounded': case 'has_urls': return { hypothesis: 'Reviewers keep finding unsourced claims: the harness lets an answer through without enforcing that web research is actually cited and grounded.', patch: { addRules: [RULE_GROUNDED, RULE_CITES], addendum: ['Before finishing, make sure every factual claim has a source URL that you actually retrieved (open the page with fetch_url rather than trusting a search snippet).'] } };
      case 'inaccurate': return { hypothesis: 'Reviewers flag inaccurate or unsupported claims: the agent is not separating verified facts from assumptions.', patch: { addRules: [RULE_GROUNDED], addendum: ['Label every claim either "Verified" (with the retrieved URL) or "Assumption". Remove anything you cannot support.'] } };
      case 'incomplete': case 'min_length': return { hypothesis: 'Work is repeatedly sent back as incomplete: the agent finishes before covering the whole assignment.', patch: { addendum: ['Before finishing, re-read the assignment and add a short "Coverage" list showing each requested item and where you addressed it.'] } };
      case 'style': return { hypothesis: 'Reviewers repeatedly flag tone/format: style requirements are not in front of the agent when it writes.', patch: { addendum: ['Follow the team brand voice and the requested format exactly; check your draft against both before finishing.'] } };
      case 'max_steps': case 'loop_exhausted': return { hypothesis: 'Runs use up their step budget before finishing.', patch: { loop: { stepLimit: Math.min(40, (cfg.loop.stepLimit ?? 12) + 4) }, addendum: ['Plan the minimum tool calls needed, and move to your final answer as soon as you have enough evidence.'] } };
      default: return { hypothesis: 'Recurring issue without a recognised cause — needs human analysis.', patch: null };
    }
  }
  if (c.source === 'recovery') {
    switch (c.kind) {
      case 'invalid_json': return { hypothesis: 'The model frequently breaks the strict one-JSON-object reply protocol and needs repair prompts.', patch: { addendum: ['Reply with exactly ONE JSON object per turn — no markdown fences and no prose outside the JSON.'] } };
      case 'invalid_deliverable': return { hypothesis: `Final answers are often rejected by the deliverable rules (${rulesText || 'validators'}) and have to be repaired.`, patch: { addendum: [`Before finishing, check your result against these requirements: ${rulesText || 'complete, non-placeholder, well-structured output'}.`] } };
      case 'context_overflow': return { hypothesis: 'Prompts exceed the model\'s context window and have to be shrunk reactively.', patch: { compaction: { thresholdRatio: 0.55, keepRecentSteps: 3 }, memoryLimit: Math.max(1, cfg.context.memoryLimit - 2) } };
      case 'loop_exhausted': return { hypothesis: 'Runs use up their step budget before finishing.', patch: { loop: { stepLimit: Math.min(40, (cfg.loop.stepLimit ?? 12) + 4) }, addendum: ['Plan the minimum tool calls needed, and move to your final answer as soon as you have enough evidence.'] } };
      default: return { hypothesis: `Recurring ${c.kind.replace(/_/g, ' ')} failures originate outside the harness (provider, network or policy) — a harness edit would not fix them.`, patch: null };
    }
  }
  if (c.source === 'tool_error') return { hypothesis: 'Tool failures come from the environment (search provider limits, unreachable sites, permissions). Fix the integration or policy; a prompt change will not.', patch: null };
  if (c.source === 'security') return { hypothesis: 'Untrusted content attempted to steer an agent. The wrapping and scanning layers are working; review the source and consider a domain allow-list.', patch: null };
  return { hypothesis: 'Task failures with no automatic remedy — see the examples.', patch: null };
}

export function applyPatch(base: HarnessConfig, p: PatchSpec): HarnessConfig {
  const c = structuredClone(base);
  for (const r of p.addRules ?? []) if (!c.verification.rules.some((x) => x.type === r.type && x.when === r.when)) c.verification.rules.push(r); else { const i = c.verification.rules.findIndex((x) => x.type === r.type && x.when === r.when); c.verification.rules[i] = { ...c.verification.rules[i], severity: r.severity }; }
  const add = (p.addendum ?? []).filter((t) => !c.instructionsAddendum.includes(t)); if (add.length) c.instructionsAddendum = [c.instructionsAddendum.trim(), ...add].filter(Boolean).join('\n');
  if (p.loop) c.loop = { ...c.loop, ...p.loop };
  if (p.compaction) c.context.compaction = { ...c.context.compaction, ...p.compaction };
  if (p.memoryLimit !== undefined) c.context.memoryLimit = p.memoryLimit;
  return parseHarnessConfig(c);
}
/** Guard: whatever a proposal does, tools, network, safety and (by construction) permissions must come out byte-for-byte unchanged. */
export function assertSafePatch(before: HarnessConfig, after: HarnessConfig) {
  for (const k of ['tools', 'safety'] as const) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) throw new FoundryError('permission', `Improvement proposals may not change "${k}" — that requires an explicit owner edit`);
}

export class ImprovementService {
  constructor(private db: DB, private bus: EventBus, private versions: VersionService, private approvals: ApprovalService, private evals: EvalService, private sessions: SessionService, private traces: TraceService, private agents: AgentStore, private audit: AuditLog) {
    this.approvals.onResolved((a) => this.onApproval(a));
  }

  /* ───────── 1–3: collect, cluster, diagnose ───────── */
  clusters(o: { sinceDays?: number } = {}): FailureClusterDto[] {
    const since = new Date(Date.now() - (o.sinceDays ?? 90) * 86400_000).toISOString(); const map = new Map<string, FailureClusterDto>();
    const profileOf = (agentId: string | null) => (agentId ? this.agents.get(agentId)?.config.profileId ?? 'default' : null);
    const add = (source: FailureClusterDto['source'], kind: string, agentId: string | null, ex: { taskId: string | null; traceId: string | null; text: string; ts: string }) => {
      const signature = sig(source, agentId, kind); const id = idOf(signature); let c = map.get(id);
      if (!c) { const cfg = parseHarnessConfig(this.versions.active('profile', profileOf(agentId) ?? 'default')?.content); const d = diagnose({ source, kind }, cfg); c = { id, signature, source, kind, agentId, profileId: profileOf(agentId), count: 0, firstSeen: ex.ts, lastSeen: ex.ts, examples: [], hypothesis: d.hypothesis, actionable: !!d.patch && !!agentId, suggestedTarget: d.patch && agentId ? `profile:${profileOf(agentId)}` : null }; map.set(id, c); }
      c.count++; if (ex.ts < c.firstSeen) c.firstSeen = ex.ts; if (ex.ts > c.lastSeen) c.lastSeen = ex.ts; if (c.examples.length < 6) c.examples.push({ ...ex, text: truncate(ex.text, 240) });
    };
    const live = "workflow_id IN (SELECT id FROM workflows WHERE kind='live')";
    for (const r of this.db.prepare(`SELECT * FROM recovery_attempts WHERE created_at>=? AND ${live} AND strategy IN ('repair_prompt','repair_deliverable','reduce_context','escalate_to_owner')`).all(since) as Record<string, any>[]) add(r.strategy === 'escalate_to_owner' ? 'task_failure' : 'recovery', r.strategy === 'reduce_context' ? 'context_overflow' : r.failure_kind, r.agent_id, { taskId: r.task_id, traceId: r.workflow_id, text: r.error, ts: r.created_at });
    for (const r of this.db.prepare(`SELECT * FROM agent_messages WHERE created_at>=? AND type='feedback' AND content LIKE '%needs revision%' AND ${live}`).all(since) as Record<string, any>[]) {
      const issues = (r.content as string).split('\n').filter((l) => /^\d+\.\s/.test(l.trim())); for (const line of issues.length ? issues : [r.content as string]) add('review_issue', categorize(line), r.to_id, { taskId: r.task_id, traceId: r.workflow_id, text: line.replace(/^\d+\.\s*/, ''), ts: r.created_at });
    }
    for (const r of this.db.prepare(`SELECT * FROM tool_executions WHERE started_at>=? AND status IN ('error','denied') AND ${live}`).all(since) as Record<string, any>[]) add('tool_error', `${r.tool}:${r.status}:${((r.error ?? '') as string).replace(/\d+/g, 'N').slice(0, 40)}`, r.agent_id, { taskId: r.task_id, traceId: r.workflow_id, text: r.error ?? '', ts: r.started_at });
    for (const r of this.db.prepare("SELECT * FROM security_events WHERE ts>=? AND kind='injection_suspected'").all(since) as Record<string, any>[]) add('security', 'injection_suspected', r.agent_id, { taskId: r.task_id, traceId: r.workflow_id, text: r.detail, ts: r.ts });
    for (const r of this.db.prepare("SELECT e.*, c.agent_id aid, r.started_at ts FROM eval_results e JOIN eval_cases c ON c.id=e.case_id JOIN eval_runs r ON r.id=e.run_id WHERE e.passed=0 AND r.started_at>=?").all(since) as Record<string, any>[]) for (const d of safeJson<{ type: string; passed: boolean; detail: string }[]>(r.deterministic, []).filter((x) => !x.passed)) add('eval_failure', d.type, r.aid, { taskId: null, traceId: r.trace_id, text: `${r.case_name}: ${d.detail}`, ts: r.ts });
    return [...map.values()].sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen));
  }

  /* ───────── 4: propose ───────── */
  propose(clusterId: string, o: { minCount?: number } = {}): ProposalDto {
    const cluster = this.clusters().find((c) => c.id === clusterId); if (!cluster) throw new FoundryError('missing_input', 'Failure cluster not found (it may have aged out)');
    if (!cluster.actionable || !cluster.profileId) throw new FoundryError('bad_request', 'This failure pattern is not fixable by a harness change — see the hypothesis for what to do instead');
    const min = o.minCount ?? 2; if (cluster.count < min) throw new FoundryError('bad_request', `Only ${cluster.count} occurrence(s); a proposal needs at least ${min} so one-off failures don't reshape the harness`);
    const open = this.db.prepare("SELECT id FROM improvement_proposals WHERE signature=? AND status IN ('draft','evaluating','evaluated','pending_approval')").get(cluster.signature) as { id: string } | undefined; if (open) throw new FoundryError('bad_request', `There is already an open proposal for this pattern (${open.id})`);
    const baseV = this.versions.active('profile', cluster.profileId)!; const baseCfg = parseHarnessConfig(baseV.content);
    const d = diagnose({ source: cluster.source, kind: cluster.kind }, baseCfg); const next = applyPatch(baseCfg, d.patch!); assertSafePatch(baseCfg, next);
    if (JSON.stringify(next) === JSON.stringify(baseCfg)) throw new FoundryError('bad_request', 'The current profile already contains this remedy — the pattern persists despite it, so a different change is needed');
    const cand = this.versions.create('profile', cluster.profileId, next, { activate: false, createdBy: 'improvement-loop', note: `Candidate for ${cluster.signature}` });
    const id = newId('imp'); const title = `${cluster.profileId} profile: ${cluster.kind.replace(/_/g, ' ')} (${cluster.count}×)`;
    this.db.prepare('INSERT INTO improvement_proposals (id,signature,title,status,target_kind,target_ref,base_version_id,candidate_version_id,patch,rationale,evidence,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, cluster.signature, title, 'draft', 'profile', cluster.profileId, baseV.id, cand.id, JSON.stringify(d.patch), `${d.hypothesis}\n\nObserved ${cluster.count}× between ${cluster.firstSeen.slice(0, 10)} and ${cluster.lastSeen.slice(0, 10)}.`, JSON.stringify(cluster.examples), nowIso(), nowIso());
    this.audit.log('improvement-loop', 'proposal.created', id, { signature: cluster.signature }); this.emit(id);
    return this.get(id);
  }

  /** Seeds a regression suite from the recorded evidence of the failures in the cluster: the same task, the same tool results (as fixtures), assertions that encode "this must not happen again". */
  generateRegressionSuite(proposalId: string): ProposalDto {
    const p = this.get(proposalId); const examples = p.evidence as FailureClusterDto['examples']; const kind = p.signature.split(':').at(-1) ?? '';
    const suite = this.evals.createSuite(`Regression · ${p.title}`.slice(0, 110), `Generated from recorded failures (${p.signature}). Generated cases are a starting point — review them before trusting a pass.`); let made = 0;
    const asserts = (): Assertion[] => ({ missing_sources: [{ type: 'completed' }, { type: 'has_urls', value: 1 }, { type: 'urls_grounded' }], urls_grounded: [{ type: 'completed' }, { type: 'urls_grounded' }], inaccurate: [{ type: 'completed' }, { type: 'urls_grounded' }], incomplete: [{ type: 'completed' }, { type: 'min_length', value: 200 }], invalid_json: [{ type: 'completed' }, { type: 'max_repairs', value: 0 }], invalid_deliverable: [{ type: 'completed' }, { type: 'max_repairs', value: 0 }], context_overflow: [{ type: 'completed' }, { type: 'max_repairs', value: 0 }], loop_exhausted: [{ type: 'completed' }, { type: 'max_steps', value: 12 }] } as Record<string, Assertion[]>)[kind] ?? [{ type: 'completed' }];
    for (const ex of examples) {
      if (!ex.taskId || made >= 5) continue; const t = this.db.prepare('SELECT * FROM tasks WHERE id=?').get(ex.taskId) as Record<string, any> | undefined; if (!t) continue;
      const s = (this.db.prepare('SELECT id FROM harness_sessions WHERE task_id=? ORDER BY started_at DESC LIMIT 1').get(ex.taskId) as { id: string } | undefined); const fixtures = s ? this.fixturesFrom(s.id) : { search: [], pages: {} };
      this.evals.addCase(suite.id, { name: `${t.title} (${ex.ts.slice(0, 10)} · ${String(ex.taskId).slice(-4)})`.slice(0, 118), agentId: t.agent_id, prompt: `${t.description}${t.feedback ? `\n\nReviewer feedback from an earlier attempt:\n${t.feedback}` : ''}`.slice(0, 7900), fixtures, assertions: asserts(), generated: true, sourceRef: p.signature }); made++;
    }
    if (!made) { this.evals.deleteSuite(suite.id); throw new FoundryError('bad_request', 'The recorded failures have no task evidence to build regression cases from. Attach an existing suite instead.'); }
    this.db.prepare('UPDATE improvement_proposals SET regression_suite_id=?, updated_at=? WHERE id=?').run(suite.id, nowIso(), proposalId); this.emit(proposalId); return this.get(proposalId);
  }
  private fixturesFrom(sessionId: string): Fixtures {
    const fx: Fixtures = { search: [], pages: {} };
    for (const s of this.traces.spansForSession(sessionId)) {
      if (s.kind !== 'tool_call' || s.status !== 'ok' || typeof s.output !== 'string') continue;
      if (s.name === 'web_search') { const results: { title: string; url: string; snippet: string }[] = []; for (const m of s.output.matchAll(/^\d+\.\s(.+)\n\s+(https?:\/\/\S+)\n\s+(.*)$/gm)) results.push({ title: m[1], url: m[2], snippet: m[3] }); fx.search.push({ query: String((s.input as any)?.query ?? '').split(/\s+/)[0] || undefined, results }); }
      if (s.name === 'fetch_url') { const url = String((s.input as any)?.url ?? ''); if (url) fx.pages[url] = `<html><body>${s.output.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch]!)}</body></html>`; }
    }
    return fx;
  }

  /* ───────── 5–7: evaluate against the current version ───────── */
  async evaluate(proposalId: string, o: { modelConfigId?: string | null; guardSuiteIds?: string[]; judgeModelConfigId?: string | null } = {}): Promise<ProposalDto> {
    const p = this.get(proposalId); if (!['draft', 'evaluated'].includes(p.status)) throw new FoundryError('bad_request', `Cannot evaluate a ${p.status} proposal`);
    if (!p.regressionSuiteId) throw new FoundryError('bad_request', 'Generate (or attach) a regression suite first');
    this.setStatus(proposalId, 'evaluating');
    try {
      const run = (suiteId: string, versionId: string, label: string) => this.evals.runAndWait(suiteId, { modelConfigId: o.modelConfigId, profileVersionId: versionId, judgeModelConfigId: o.judgeModelConfigId, label });
      const a = await run(p.regressionSuiteId, p.baseVersionId, `baseline · ${p.title}`); const b = await run(p.regressionSuiteId, p.candidateVersionId!, `candidate · ${p.title}`);
      let cmp: EvalComparisonDto = this.evals.compare(a.id, b.id);
      for (const g of o.guardSuiteIds ?? []) { const ga = await run(g, p.baseVersionId, `guard baseline · ${p.title}`); const gb = await run(g, p.candidateVersionId!, `guard candidate · ${p.title}`); const gc = this.evals.compare(ga.id, gb.id); cmp = { ...cmp, regressions: [...cmp.regressions, ...gc.regressions.map((r) => `${r} (guard suite)`)], improvements: [...cmp.improvements, ...gc.improvements.map((r) => `${r} (guard suite)`)] }; }
      if (cmp.regressions.length) cmp = { ...cmp, verdict: 'regression' };
      this.db.prepare('UPDATE improvement_proposals SET baseline_run_id=?, candidate_run_id=?, comparison=?, status=?, updated_at=? WHERE id=?').run(a.id, b.id, JSON.stringify({ ...cmp, a: undefined, b: undefined, aRunId: a.id, bRunId: b.id, aTotals: a.totals, bTotals: b.totals }), 'evaluated', nowIso(), proposalId);
    } catch (e) { this.setStatus(proposalId, 'draft'); throw e; }
    this.emit(proposalId); return this.get(proposalId);
  }

  /* ───────── 8: human approval (the only path to production) ───────── */
  requestApproval(proposalId: string): ProposalDto {
    const p = this.get(proposalId); if (p.status !== 'evaluated' || !p.comparison) throw new FoundryError('bad_request', 'A proposal must be evaluated against the current version before it can be approved');
    const diff = this.versions.diff(p.baseVersionId, p.candidateVersionId!); const c = p.comparison as any;
    const ap = this.approvals.request({ agentId: 'system', kind: 'harness_change', dedupeKey: `harness:${proposalId}:${Date.now()}`, title: `Deploy harness change: ${p.title}`,
      description: `${p.rationale}\n\nCHANGES (${p.targetKind} "${p.targetRef}"):\n${diff.map((d) => `• ${d.path}: ${truncate(JSON.stringify(d.from), 90)} → ${truncate(JSON.stringify(d.to), 160)}`).join('\n')}\n\nEVALUATION on the regression suite (${c.aTotals?.cases ?? '?'} case(s), identical inputs):\n• baseline pass rate ${Math.round((c.aTotals?.passRate ?? 0) * 100)}% → candidate ${Math.round((c.bTotals?.passRate ?? 0) * 100)}%\n• improved: ${(c.improvements ?? []).join(', ') || 'none'}\n• REGRESSIONS: ${(c.regressions ?? []).join(', ') || 'none'}\n• tokens Δ ${c.tokenDelta ?? 0}\n\n${(c.regressions ?? []).length ? 'This candidate REGRESSES on some cases. Approving requires a comment acknowledging that.\n' : ''}Approve = activate the new version (reversible; the previous version is kept and can be restored). Reject = discard. Request changes = send back to draft with your note.`,
      proposedAction: { type: 'harness_change', proposalId, targetKind: p.targetKind, targetRef: p.targetRef, regressions: c.regressions ?? [] } });
    this.db.prepare("UPDATE improvement_proposals SET status='pending_approval', approval_id=?, updated_at=? WHERE id=?").run(ap.id, nowIso(), proposalId); this.emit(proposalId); return this.get(proposalId);
  }
  private onApproval(a: ApprovalDto) {
    if (a.kind !== 'harness_change') return; const proposalId = (a.proposedAction as { proposalId?: string }).proposalId; if (!proposalId) return;
    const p = this.get(proposalId); if (p.approvalId !== a.id) return;
    this.db.prepare('UPDATE improvement_proposals SET decided_at=?, updated_at=? WHERE id=?').run(nowIso(), nowIso(), proposalId);
    if (a.status === 'rejected') { this.setStatus(proposalId, 'rejected'); this.audit.log('owner', 'proposal.rejected', proposalId, { comment: a.decisionComment }); return; }
    if (a.status === 'changes_requested') { this.db.prepare("UPDATE improvement_proposals SET status='draft', rationale=rationale||?, updated_at=? WHERE id=?").run(`\n\nOWNER FEEDBACK: ${a.decisionComment}`, nowIso(), proposalId); this.emit(proposalId); return; }
    const regress = ((p.comparison as any)?.regressions ?? []) as string[];
    if (regress.length && !a.decisionComment?.trim()) { this.setStatus(proposalId, 'evaluated'); this.audit.log('system', 'proposal.deploy_blocked', proposalId, { reason: 'approved without acknowledging regressions' }); return; } // enforced here, not in the UI
    try { this.deploy(proposalId, a.decisionComment ?? undefined); } catch (e) { this.setStatus(proposalId, 'evaluated'); this.audit.log('system', 'proposal.deploy_failed', proposalId, { error: (e as Error).message }); }
  }

  /* ───────── 9: deploy → monitor → rollback ───────── */
  private deploy(proposalId: string, comment?: string) {
    const p = this.get(proposalId); const active = this.versions.active(p.targetKind, p.targetRef);
    if (!active || active.id !== p.baseVersionId) throw new FoundryError('bad_request', 'The profile changed since this proposal was evaluated — re-evaluate against the current version');
    const stats = this.outcomeStats(p.targetRef, new Date(Date.now() - 30 * 86400_000).toISOString(), nowIso());
    this.versions.activate(p.candidateVersionId!, 'owner', 'improvement_deploy');
    this.db.prepare("UPDATE improvement_proposals SET status='deployed', deployed_version_id=?, previous_version_id=?, deployed_at=?, baseline_stats=?, updated_at=? WHERE id=?").run(p.candidateVersionId, p.baseVersionId, nowIso(), JSON.stringify(stats), nowIso(), proposalId);
    this.audit.log('owner', 'proposal.deployed', proposalId, { to: p.candidateVersionId, from: p.baseVersionId, comment }); this.emit(proposalId);
  }
  outcomeStats(profileId: string, from: string, to: string): OutcomeStats {
    const agentIds = this.agents.list().filter((a) => (a.config.profileId ?? 'default') === profileId).map((a) => a.id); if (!agentIds.length) return { tasks: 0, failed: 0, failureRate: 0, avgTokens: 0, repairs: 0, revisions: 0 };
    const ph = agentIds.map(() => '?').join(',');
    const t = this.db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(status='failed'),0) f, COALESCE(AVG(tokens_used),0) tok, COALESCE(SUM(revision_count),0) rev FROM tasks WHERE kind!='plan' AND status IN ('done','failed') AND agent_id IN (${ph}) AND created_at>=? AND created_at<? AND workflow_id IN (SELECT id FROM workflows WHERE kind='live')`).get(...agentIds, from, to) as any;
    const rep = this.db.prepare(`SELECT COUNT(*) n FROM recovery_attempts WHERE strategy IN ('repair_prompt','repair_deliverable') AND agent_id IN (${ph}) AND created_at>=? AND created_at<? AND workflow_id IN (SELECT id FROM workflows WHERE kind='live')`).get(...agentIds, from, to) as { n: number };
    return { tasks: t.n, failed: t.f, failureRate: t.n ? t.f / t.n : 0, avgTokens: Math.round(t.tok), repairs: rep.n, revisions: t.rev };
  }
  monitor(proposalId: string): ProposalMonitorDto | null {
    const r = this.db.prepare('SELECT status, deployed_at, baseline_stats, target_ref FROM improvement_proposals WHERE id=?').get(proposalId) as Record<string, any> | undefined;
    if (!r || !r.deployed_at || !r.baseline_stats) return null; const before = safeJson<OutcomeStats>(r.baseline_stats, { tasks: 0, failed: 0, failureRate: 0, avgTokens: 0, repairs: 0, revisions: 0 }); const after = this.outcomeStats(r.target_ref, r.deployed_at, '9999');
    if (after.tasks < 5) return { verdict: 'insufficient_data', before, after, note: `Only ${after.tasks} task(s) since deployment; at least 5 are needed before judging.` };
    const rpb = before.tasks ? before.repairs / before.tasks : 0; const rpa = after.repairs / after.tasks; const dFail = after.failureRate - before.failureRate;
    const verdict = dFail >= 0.1 || (rpb > 0 && rpa >= rpb * 1.3 && rpa - rpb >= 0.2) ? 'worse' : dFail <= -0.1 || (rpb > 0 && rpa <= rpb * 0.7 && rpb - rpa >= 0.2) ? 'improved' : 'no_change';
    return { verdict, before, after, note: `failure rate ${Math.round(before.failureRate * 100)}% → ${Math.round(after.failureRate * 100)}%; repairs/task ${rpb.toFixed(2)} → ${rpa.toFixed(2)}; avg tokens ${before.avgTokens} → ${after.avgTokens}${verdict === 'worse' ? ' — consider rolling back' : ''}` };
  }
  rollback(proposalId: string, by = 'owner'): ProposalDto {
    const p = this.get(proposalId); if (p.status !== 'deployed' || !p.previousVersionId) throw new FoundryError('bad_request', 'Only a deployed proposal can be rolled back');
    const active = this.versions.active(p.targetKind, p.targetRef); if (active?.id !== p.deployedVersionId) throw new FoundryError('bad_request', 'A newer version has been activated since this deployment; roll back from the version history instead');
    this.versions.activate(p.previousVersionId, by, 'rollback'); this.setStatus(proposalId, 'rolled_back'); this.audit.log(by, 'proposal.rolled_back', proposalId, { to: p.previousVersionId }); return this.get(proposalId);
  }

  /* ───────── reads ───────── */
  private setStatus(id: string, s: ProposalStatus) { this.db.prepare('UPDATE improvement_proposals SET status=?, updated_at=? WHERE id=?').run(s, nowIso(), id); this.emit(id); }
  private emit(id: string) { this.bus.emit({ type: 'improvement.updated', payload: { proposalId: id } }); }
  get(id: string): ProposalDto {
    const r = this.db.prepare('SELECT * FROM improvement_proposals WHERE id=?').get(id) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', `Proposal ${id} not found`);
    const cand = r.candidate_version_id ? this.versions.get(r.candidate_version_id) : null;
    return { id: r.id, signature: r.signature, title: r.title, status: r.status, targetKind: r.target_kind, targetRef: r.target_ref, baseVersionId: r.base_version_id, candidateVersionId: r.candidate_version_id, candidate: cand?.content ?? null, patch: safeJson(r.patch, null), rationale: r.rationale, evidence: safeJson(r.evidence, []), regressionSuiteId: r.regression_suite_id, baselineRunId: r.baseline_run_id, candidateRunId: r.candidate_run_id, comparison: safeJson(r.comparison, null), approvalId: r.approval_id, deployedVersionId: r.deployed_version_id, previousVersionId: r.previous_version_id, createdAt: r.created_at, updatedAt: r.updated_at, decidedAt: r.decided_at, deployedAt: r.deployed_at, monitor: r.status === 'deployed' ? this.monitor(id) : null };
  }
  list(): ProposalDto[] { return (this.db.prepare('SELECT id FROM improvement_proposals ORDER BY created_at DESC').all() as { id: string }[]).map((r) => this.get(r.id)); }
}
