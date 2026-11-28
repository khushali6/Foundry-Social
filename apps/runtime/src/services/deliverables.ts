import type { DeliverableDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso } from '../util/ids.js';

const toDto = (r: Record<string, any>): DeliverableDto => ({ id: r.id, workflowId: r.workflow_id, taskId: r.task_id, agentId: r.agent_id, title: r.title, kind: r.kind, path: r.path, mime: r.mime, content: r.content, createdAt: r.created_at });
export class DeliverableService {
  constructor(private db: DB, private bus: EventBus) {}
  create(i: { workflowId: string; taskId?: string | null; agentId: string; title: string; kind: string; content: string; mime?: string; path?: string | null }): DeliverableDto {
    const id = newId('dlv');
    this.db.prepare('INSERT INTO deliverables (id,workflow_id,task_id,agent_id,title,kind,path,mime,content,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.workflowId, i.taskId ?? null, i.agentId, i.title, i.kind, i.path ?? null, i.mime ?? 'text/markdown', i.content, nowIso());
    const d = this.get(id)!;
    this.bus.emit({ type: 'deliverable.created', workflowId: i.workflowId, taskId: i.taskId, agentId: i.agentId, payload: { id, title: i.title, kind: i.kind, path: i.path ?? null } });
    return d;
  }
  get(id: string) { const r = this.db.prepare('SELECT * FROM deliverables WHERE id=?').get(id) as Record<string, any> | undefined; return r ? toDto(r) : null; }
  list(workflowId?: string): DeliverableDto[] {
    const rows = (workflowId ? this.db.prepare('SELECT * FROM deliverables WHERE workflow_id=? ORDER BY created_at').all(workflowId) : this.db.prepare('SELECT * FROM deliverables ORDER BY created_at DESC LIMIT 200').all()) as Record<string, any>[];
    return rows.map(toDto);
  }
}
