import type { AgentStore } from '../agents/agentStore.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { MemoryService } from '../services/memory.js';
import type { MessageService } from '../services/messages.js';
import type { PresenceService } from '../services/presence.js';
import type { WorkflowStore, TaskStore } from './stores.js';
import type { Engine } from './engine.js';
import { agentSystemPrompt } from '../agents/prompts.js';
import { extractJsonObject } from '../agents/json.js';
import { FoundryError, classifyUnknown } from '../errors.js';
import { truncate } from '../util/ids.js';

export interface ChatResult { reply: string; actions: { type: string; ok: boolean; detail: string }[]; workflowId: string | null }

/** The owner talks to an agent directly. The instruction goes through the real agent system: persisted, model-interpreted, and any action the agent chooses is executed by the backend with validation. */
export class ChatService {
  constructor(private agents: AgentStore, private gateway: ModelGateway, private memory: MemoryService, private messages: MessageService, private presence: PresenceService, private workflows: WorkflowStore, private tasks: TaskStore, private engine: Engine) {}

  async chat(agentId: string, text: string, workflowId?: string | null): Promise<ChatResult> {
    const agent = this.agents.require(agentId);
    const active = this.workflows.active();
    const wfId = workflowId ?? this.presence.get(agent.id).workflowId ?? active.at(-1)?.id ?? null;
    const wf = wfId ? this.workflows.row(wfId) : undefined;
    const instruction = this.messages.send({ workflowId: wf?.id ?? null, from: 'user', to: agent.id, type: 'user_instruction', content: text, animate: false });
    const before = this.presence.get(agent.id);
    this.presence.set(agent.id, { status: 'listening', caption: 'Listening to the owner…' });
    try {
      const team = this.agents.list();
      const taskTable = wf ? this.engine.workflowStatus(wf.id) : '';
      const recent = wf ? this.messages.list({ workflowId: wf.id, limit: 8 }).map((m) => `${m.from === 'user' ? 'Owner' : this.agents.get(m.from)?.name ?? m.from} → ${m.to === 'user' ? 'Owner' : this.agents.get(m.to)?.name ?? m.to}: ${truncate(m.content, 200)}`).join('\n') : '';
      const mem = this.memory.retrieve({ agentId: agent.id, query: text, limit: 4, brandId: wf?.brand_id ?? null });
      const actions = [
        '{"type":"message","to":"<colleague>","message":"<text>"}  — send a colleague a message',
        '{"type":"remember","content":"<durable fact/preference>","kind":"preference|fact|decision","scope":"agent|shared"}',
        ...(agent.canPlan ? [
          '{"type":"create_task","title":"..","description":"..(specific, with expected output)","agent":"<colleague>","dependsOn":["<existing task keys>"],"kind":"work|review"}  — add work to the CURRENT workflow',
          '{"type":"start_workflow","objective":"<full objective>"}  — begin a brand-new workflow',
          '{"type":"retry_task","key":"<failed task key>","guidance":"<optional>"}',
        ] : []),
      ];
      const system = `${agentSystemPrompt(agent, team, [], 'chat')}

The owner is speaking to you directly. Reply with ONE JSON object: {"reply":"<what you say to the owner, first person, concise>","actions":[<zero or more actions>]}
Only claim to have done something if you include the matching action. Available actions:
${actions.map((a) => `- ${a}`).join('\n')}
If the instruction is unclear, ask a question in "reply" and use no actions.`;
      const user = `${wf ? `Current workflow: "${wf.title}" — status ${wf.status}\nObjective: ${wf.objective}\nTasks:\n${taskTable}\n\nRecent messages:\n${recent || '(none)'}\n` : 'There is no active workflow.\n'}${mem.length ? `\nRelevant memory:\n${mem.map((m) => `- ${truncate(m.content, 250)}`).join('\n')}\n` : ''}\nOwner says: ${text}`;
      this.presence.set(agent.id, { status: 'thinking', caption: `Considering: "${truncate(text, 50)}"` });
      const res = await this.gateway.call({ agentId: agent.id, workflowId: wf?.id ?? null, purpose: 'chat', messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
      const obj = extractJsonObject(res.text) as { reply?: string; actions?: any[] } | undefined;
      let reply = typeof obj?.reply === 'string' && obj.reply.trim() ? obj.reply.trim() : obj ? '' : res.text.trim();
      const results: ChatResult['actions'] = [];
      for (const a of (Array.isArray(obj?.actions) ? obj!.actions! : []).slice(0, 4)) results.push(await this.apply(agent.id, agent.canPlan, a, wf?.id ?? null));
      const failed = results.filter((r) => !r.ok);
      if (failed.length) reply += `${reply ? '\n\n' : ''}(I couldn't do: ${failed.map((f) => `${f.type} — ${f.detail}`).join('; ')})`;
      if (!reply) reply = results.length ? 'Done.' : 'Understood.';
      this.messages.send({ workflowId: wf?.id ?? null, from: agent.id, to: 'user', type: 'user_reply', content: reply, inReplyTo: instruction.id, animate: false });
      this.presence.set(agent.id, { status: 'talking', caption: truncate(reply, 80) });
      const v = this.presence.version(agent.id);
      setTimeout(() => { if (this.presence.version(agent.id) === v) this.presence.set(agent.id, { status: before.status === 'listening' ? 'idle' : before.status, caption: before.status === 'listening' ? 'Idle' : before.caption }); }, this.presence.dwellMs + 1500).unref();
      return { reply, actions: results, workflowId: wf?.id ?? null };
    } catch (e) {
      this.presence.set(agent.id, { status: before.status === 'listening' ? 'idle' : before.status, caption: before.caption });
      throw classifyUnknown(e);
    }
  }

  private async apply(agentId: string, canPlan: boolean, a: any, workflowId: string | null): Promise<{ type: string; ok: boolean; detail: string }> {
    const type = String(a?.type ?? 'unknown');
    try {
      switch (type) {
        case 'message': {
          const to = this.agents.findByNameOrId(String(a.to ?? '')); if (!to || to.id === agentId) throw new FoundryError('missing_input', `no colleague "${a.to}"`);
          this.messages.send({ workflowId, from: agentId, to: to.id, type: 'info', content: String(a.message ?? '').slice(0, 1500) });
          return { type, ok: true, detail: `messaged ${to.name}` };
        }
        case 'remember': {
          const scope = a.scope === 'shared' ? 'shared' : 'agent';
          this.memory.add({ brandId: this.workflows.brandOf(workflowId), scope, agentId: scope === 'agent' ? agentId : null, kind: ['preference', 'fact', 'decision'].includes(a.kind) ? a.kind : 'note', content: String(a.content ?? ''), source: 'owner conversation', importance: 0.7 });
          return { type, ok: true, detail: 'saved to memory' };
        }
        case 'create_task': {
          if (!canPlan) throw new FoundryError('permission', 'only the coordinator can create tasks');
          if (!workflowId) throw new FoundryError('missing_input', 'there is no active workflow');
          const t = this.engine.addTask(workflowId, { title: String(a.title), description: String(a.description), agent: String(a.agent), dependsOn: Array.isArray(a.dependsOn) ? a.dependsOn.map(String) : [], kind: a.kind === 'review' ? 'review' : 'work' }, agentId);
          return { type, ok: true, detail: `created task ${t.key}` };
        }
        case 'start_workflow': {
          if (!canPlan) throw new FoundryError('permission', 'only the coordinator can start workflows');
          const w = this.engine.createWorkflow(String(a.objective ?? ''));
          return { type, ok: true, detail: `started workflow ${w.id}` };
        }
        case 'retry_task': {
          if (!canPlan || !workflowId) throw new FoundryError('permission', 'not allowed');
          const t = this.tasks.byKey(workflowId, String(a.key)); if (!t) throw new FoundryError('missing_input', `no task ${a.key}`);
          this.engine.retryTask(t.id, a.guidance ? String(a.guidance) : undefined, agentId);
          return { type, ok: true, detail: `retrying ${t.key}` };
        }
        default: throw new FoundryError('bad_request', `unknown action "${type}"`);
      }
    } catch (e) { return { type, ok: false, detail: classifyUnknown(e).message }; }
  }
}
