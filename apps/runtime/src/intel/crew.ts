import type { AgentStatus, MessageType } from '@foundry/shared';
import type { PresenceService } from '../services/presence.js';
import type { MessageService } from '../services/messages.js';
import type { AgentStore } from '../agents/agentStore.js';

/**
 * The office reflects real intelligence work: these calls are made only when a stage actually starts, hands off or finishes,
 * so what the 3D office shows is always backed by a persisted event. Starting work always sends the agent back to its desk
 * (running if it was in the lounge or at a game), so nobody is seen playing while their status says they are working.
 */
export class Crew {
  constructor(private presence: PresenceService, private messages: MessageService, private agents: AgentStore) {}
  private ok(id: string) { return !!this.agents.get(id); }
  work(agentId: string, workflowId: string | null, status: AgentStatus, caption: string) { if (this.ok(agentId)) { this.presence.goToDesk(agentId, 'task'); this.presence.set(agentId, { status, caption: caption.slice(0, 90), workflowId, taskId: null }); } }
  idle(agentId: string) { if (this.ok(agentId)) this.presence.set(agentId, { status: 'idle', caption: 'Idle', workflowId: null, taskId: null }); }
  say(workflowId: string, from: string, to: string, type: MessageType, content: string) { if (this.ok(from) && this.ok(to)) { try { this.messages.send({ workflowId, from, to, type, content: content.slice(0, 600) }); } catch { /* message caps are not fatal */ } } }
  celebrate(agentId: string, caption: string) { if (this.ok(agentId)) this.presence.celebrate(agentId, caption); }
}
