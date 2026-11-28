import type { AgentDto, ContextSource, HarnessConfig, MemoryDto, MessageDto, PermissionLevel, TaskDto } from '@foundry/shared';
import type { ChatMessage } from '../providers/types.js';
import type { ToolDef } from '../tools/types.js';
import { agentSystemPrompt, taskPrompt } from '../agents/prompts.js';
import { approxTokens, truncate } from '../util/ids.js';

export interface BaseInput {
  agent: AgentDto; team: AgentDto[]; tools: { tool: ToolDef; level: PermissionLevel }[]; task: TaskDto; objective: string; upstream: { key: string; title: string; agentName: string; result: string }[];
  reviewTargets: { key: string; title: string; agentName: string }[]; feedback: string | null; previousResult: string | null; inbox: (MessageDto & { fromName: string })[]; memories: MemoryDto[];
  skills: { id: string; name: string; content: { instructions: string; outputContract: string; requiredTools: string[] } }[]; config: HarnessConfig;
}
export interface BaseContext { system: string; user: string; sources: ContextSource[]; tokens: number }
export interface Checkpoint { seq: number; kind: 'assistant' | 'observation' | 'note'; data: Record<string, any> }
export interface StepContext { messages: ChatMessage[]; totalTokens: number; budgetTokens: number; sources: ContextSource[]; compaction: { compactedSteps: number[]; savedTokens: number } | null }

const tok = (s: string) => approxTokens(s);

/**
 * Assembles what the model sees. Every piece is a *source* with a token count and an include/exclude decision, so the Trace Explorer can show
 * exactly why the agent knew (or didn't know) something. Nothing is ever deleted: compaction only changes the *view* sent to the model —
 * the original transcript stays in task_checkpoints and the trace.
 */
export class ContextBuilder {
  buildBase(i: BaseInput): BaseContext {
    const cfg = i.config.context; const budget = cfg.maxPromptTokens - cfg.reserveOutputTokens; const room = budget - Math.floor(budget * 0.35); // leave ≥35% for the transcript
    let upstreamChars = Math.max(1500, Math.floor(14000 / Math.max(1, i.upstream.length)));
    let memories = i.memories.slice(0, cfg.memoryLimit); const droppedMem = i.memories.slice(cfg.memoryLimit);
    let inbox = cfg.includeInbox ? i.inbox : []; let skills = cfg.includeSkills ? i.skills : [];
    const dropped: ContextSource[] = [];
    droppedMem.forEach((m) => dropped.push({ kind: 'memory', id: m.id, label: truncate(m.content, 60), tokens: tok(m.content), included: false, reason: 'memory limit' }));
    if (!cfg.includeInbox) i.inbox.forEach((m) => dropped.push({ kind: 'inbox', id: m.id, label: m.fromName, tokens: tok(m.content), included: false, reason: 'profile excludes inbox' }));
    const render = () => ({
      system: agentSystemPrompt(i.agent, i.team, i.tools, 'task', { addendum: i.config.instructionsAddendum, skills: skills.map((s) => ({ name: s.name, instructions: s.content.instructions, outputContract: s.content.outputContract, requiredTools: s.content.requiredTools })), wrapUntrusted: i.config.safety.wrapUntrusted, lazyTools: i.config.tools.lazy }),
      user: taskPrompt({ task: i.task, objective: i.objective, upstream: i.upstream, reviewTargets: i.reviewTargets, feedback: i.feedback, previousResult: i.previousResult, inbox, memories, maxUpstreamChars: upstreamChars }),
    });
    let r = render();
    for (let guard = 0; guard < 60 && tok(r.system) + tok(r.user) > room; guard++) {
      if (upstreamChars > 600) upstreamChars = Math.max(600, Math.floor(upstreamChars * 0.6));
      else if (memories.length) { const m = memories[memories.length - 1]; memories = memories.slice(0, -1); dropped.push({ kind: 'memory', id: m.id, label: truncate(m.content, 60), tokens: tok(m.content), included: false, reason: 'over token budget' }); }
      else if (inbox.length > 1) { const m = inbox[0]; inbox = inbox.slice(1); dropped.push({ kind: 'inbox', id: m.id, label: m.fromName, tokens: tok(m.content), included: false, reason: 'over token budget' }); }
      else if (skills.length) { const s = skills[skills.length - 1]; skills = skills.slice(0, -1); dropped.push({ kind: 'skill', id: s.id, label: s.name, tokens: tok(s.content.instructions), included: false, reason: 'over token budget' }); }
      else break;
      r = render();
    }
    const sources: ContextSource[] = [
      { kind: 'system', id: 'system', label: 'Agent identity, team, protocol and tools', tokens: tok(r.system), included: true },
      { kind: 'profile', id: 'profile', label: 'Profile guidance', tokens: tok(i.config.instructionsAddendum), included: !!i.config.instructionsAddendum.trim() },
      ...skills.map((s) => ({ kind: 'skill' as const, id: s.id, label: s.name, tokens: tok(s.content.instructions), included: true })),
      { kind: 'task', id: i.task.id, label: `${i.task.key}: ${i.task.title}`, tokens: tok(i.task.description + i.objective), included: true },
      ...i.upstream.map((u) => ({ kind: 'upstream' as const, id: u.key, label: `${u.key} by ${u.agentName}`, tokens: tok(truncate(u.result, upstreamChars)), included: true, reason: u.result.length > upstreamChars ? `truncated to ${upstreamChars} chars` : undefined })),
      ...(i.feedback ? [{ kind: 'feedback' as const, id: 'feedback', label: 'Reviewer / owner feedback', tokens: tok(i.feedback), included: true }] : []),
      ...inbox.map((m) => ({ kind: 'inbox' as const, id: m.id, label: `${m.fromName} (${m.type})`, tokens: tok(m.content), included: true })),
      ...memories.map((m) => ({ kind: 'memory' as const, id: m.id, label: truncate(m.content, 60) + (m.trust === 'unverified' ? ' [unverified]' : ''), tokens: tok(m.content), included: true })),
      ...dropped,
    ];
    return { system: r.system, user: r.user, sources, tokens: tok(r.system) + tok(r.user) };
  }

  /** The messages for ONE model call: base + transcript (compacted when over the threshold). */
  buildStep(base: BaseContext, cps: Checkpoint[], config: HarnessConfig): StepContext {
    const budget = config.context.maxPromptTokens - config.context.reserveOutputTokens; const comp = config.context.compaction;
    const render = (keepRecent: number, clip: boolean): { messages: ChatMessage[]; compacted: number[]; notes: string[] } => {
      const assistantSeqs = cps.filter((c) => c.kind === 'assistant').map((c) => c.seq); const cutoff = assistantSeqs.length > keepRecent ? assistantSeqs[assistantSeqs.length - keepRecent] : 0;
      const msgs: ChatMessage[] = []; const compacted: number[] = []; const notes: string[] = [];
      for (const cp of cps) {
        let text: string = cp.data.text ?? '';
        if (clip && cp.seq < cutoff) {
          const limit = cp.kind === 'assistant' ? 500 : comp.observationClipChars;
          if (text.length > limit) {
            if (cp.kind === 'observation') notes.push(`- step ${cp.seq}: ${cp.data.tool ?? 'tool'} ${cp.data.ok === false ? 'FAILED' : 'ok'} — ${truncate(text.split('\n').find((l: string, n: number) => n > 0 && l.trim()) ?? text, 120)}`);
            compacted.push(cp.seq); text = `${text.slice(0, limit)}\n…[compacted: ${text.length - limit} chars omitted from this view; the full text is preserved in checkpoint #${cp.seq} and the trace]`;
          }
        }
        msgs.push({ role: cp.kind === 'assistant' ? 'assistant' : 'user', content: text });
      }
      return { messages: msgs, compacted, notes };
    };
    const full = (m: ChatMessage[]) => tok(base.system) + tok(base.user) + m.reduce((n, x) => n + tok(x.content), 0);
    let { messages: tr, compacted, notes } = render(Infinity, false); const before = full(tr);
    let saved = 0;
    if (comp.enabled && before > comp.thresholdRatio * budget) {
      for (let keep = comp.keepRecentSteps; keep >= 1; keep--) { ({ messages: tr, compacted, notes } = render(keep, true)); if (full(tr) <= comp.thresholdRatio * budget) break; }
      saved = before - full(tr);
    }
    const sourceNotes = compacted.length ? `Working notes — earlier steps were compacted to save context (full text is preserved elsewhere):\n${notes.slice(-12).join('\n') || '- (assistant messages shortened)'}` : null;
    const messages: ChatMessage[] = [{ role: 'system', content: base.system }, { role: 'user', content: base.user }, ...(sourceNotes ? [{ role: 'user' as const, content: sourceNotes }] : []), ...tr];
    const total = full(tr) + (sourceNotes ? tok(sourceNotes) : 0);
    const transcriptSource: ContextSource = { kind: 'transcript', id: 'transcript', label: `${cps.filter((c) => c.kind === 'assistant').length} step(s) of this task`, tokens: total - base.tokens, included: true };
    return { messages, totalTokens: total, budgetTokens: budget, sources: [...base.sources, transcriptSource, ...(sourceNotes ? [{ kind: 'compaction_note' as const, id: 'notes', label: `${compacted.length} message(s) compacted`, tokens: tok(sourceNotes), included: true }] : [])], compaction: compacted.length ? { compactedSteps: compacted, savedTokens: Math.max(0, saved) } : null };
  }
}
