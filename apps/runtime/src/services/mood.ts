import type { AgentMood, ApprovalDto, FoundryEvent } from '@foundry/shared';
import type { EventBus } from '../events/eventBus.js';
import type { PresenceService } from './presence.js';

const TROUBLE = new Set(['timeout', 'server_error', 'network', 'rate_limit', 'quota', 'auth', 'invalid_response', 'circuit_open']);
const KIND_TEXT: Record<string, string> = { timeout: 'timed out', server_error: 'returned a server error', network: 'was unreachable', rate_limit: 'rate-limited us', quota: 'is out of quota', auth: 'rejected the key', invalid_response: 'sent back something unusable', circuit_open: 'is paused after repeated failures' };

/**
 * Emotions come only from real events: a failed or recovered provider call, a failed task, the owner's decision on an
 * approval, a delivery. Nothing here is random or scheduled. A mood carries the event that caused it (`moodReason`),
 * so the office can show *why* someone looks frustrated.
 */
export class MoodEngine {
  /** agent → provider that last failed for them (cleared by the next success, which reads as relief). */
  private troubled = new Map<string, string>();
  private lastFrustration = new Map<string, number>();
  /** Last provider that recovered, for small talk (cleared after 30 min). */
  lastRecovery: { provider: string; at: number } | null = null;
  private off: (() => void) | null = null;
  constructor(private bus: EventBus, private presence: PresenceService, private nameOf: (id: string) => string = (id) => id, private now = () => Date.now()) {}

  /**
   * Reactions run after the current event has reached every subscriber: emitting from inside a fan-out would deliver
   * the mood event (higher seq) before the event that caused it, and cursor-based streams would then drop the cause.
   */
  start() { this.off = this.bus.subscribe((e) => queueMicrotask(() => { try { this.on(e); } catch { /* a mood must never break the bus */ } })); }
  stop() { this.off?.(); this.off = null; }
  recoveredProvider(): string | null { return this.lastRecovery && this.now() - this.lastRecovery.at < 30 * 60_000 ? this.lastRecovery.provider : null; }

  private set(agentId: string | null | undefined, mood: AgentMood, reason: string) { if (agentId) this.presence.setMood(agentId, mood, reason); }
  /** At most one frustration per agent per 60 s: a retry storm should not make a character flicker. */
  private frustrated(agentId: string, reason: string) {
    const t = this.lastFrustration.get(agentId) ?? 0; if (this.now() - t < 60_000) return;
    this.lastFrustration.set(agentId, this.now()); this.set(agentId, 'frustrated', reason);
  }

  on(e: FoundryEvent) {
    const p = e.payload as Record<string, any>;
    switch (e.type) {
      case 'model.call_failed': case 'model.call_skipped': {
        if (!e.agentId || !TROUBLE.has(String(p.kind))) return;
        const provider = String(p.provider ?? 'The provider');
        this.troubled.set(e.agentId, provider);
        this.frustrated(e.agentId, `${provider} ${KIND_TEXT[String(p.kind)] ?? 'failed'}`);
        return;
      }
      case 'model.call_completed': {
        if (!e.agentId) return; const was = this.troubled.get(e.agentId); if (!was) return;
        this.troubled.delete(e.agentId); this.lastRecovery = { provider: String(p.provider ?? was), at: this.now() }; this.set(e.agentId, 'relieved', `${p.provider ?? was} answered after a failed attempt`);
        return;
      }
      case 'agent.task_failed': if (e.agentId) this.frustrated(e.agentId, `Task failed: ${String(p.title ?? '').slice(0, 80)}`); return;
      case 'approval.resolved': {
        const a = p.approval as ApprovalDto | undefined; if (!a?.agentId) return;
        const title = a.title.length > 60 ? `${a.title.slice(0, 57)}…` : a.title;
        if (a.status === 'approved') this.set(a.agentId, 'happy', `The owner approved “${title}”`);
        else if (a.status === 'rejected') this.set(a.agentId, 'disappointed', `The owner rejected “${title}”`);
        else if (a.status === 'changes_requested') this.set(a.agentId, 'focused', `The owner asked for changes to “${title}”`);
        return;
      }
      case 'agent.status_changed': if (e.agentId && p.status === 'celebrating') this.set(e.agentId, 'proud', String(p.caption ?? 'Delivered')); return;
      case 'agent.message_created': {
        const m = p.message as { from?: string; to?: string; type?: string; content?: string } | undefined;
        if (m?.type === 'feedback' && m.to && m.from && m.from !== m.to) this.set(m.to, 'focused', `Feedback from ${this.nameOf(m.from)}`);
        return;
      }
      default:
    }
  }
}
