import type { SpanKind, TraceSpanDto, TraceSummaryDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { redact } from '../security/redact.js';

const MAX_FIELD = 120_000;
type Status = TraceSpanDto['status'];
export interface StartSpan { traceId: string; parentId?: string | null; kind: SpanKind; name: string; workflowId?: string | null; taskId?: string | null; sessionId?: string | null; agentId?: string | null; input?: unknown; meta?: Record<string, unknown> }

/** Serialise + redact + cap. Spans are the evidence for replay, evaluation and the improvement loop, so they are persisted in full (up to a generous cap). */
export function packet(v: unknown): string | null {
  if (v === undefined) return null;
  let s: string; try { s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); } catch { s = JSON.stringify(String(v)); }
  s = redact(s);
  return s.length > MAX_FIELD ? JSON.stringify({ truncated: true, bytes: s.length, head: s.slice(0, MAX_FIELD - 200) }) : s;
}

export class TraceService {
  constructor(private db: DB) {}
  start(i: StartSpan): string {
    const id = newId('spn');
    this.db.prepare('INSERT INTO trace_spans (id,trace_id,parent_id,kind,name,workflow_id,task_id,session_id,agent_id,status,started_at,input,meta) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.traceId, i.parentId ?? null, i.kind, i.name.slice(0, 200), i.workflowId ?? null, i.taskId ?? null, i.sessionId ?? null, i.agentId ?? null, 'running', nowIso(), packet(i.input), packet(i.meta ?? {}) ?? '{}');
    return id;
  }
  end(id: string, o: { status?: Status; output?: unknown; meta?: Record<string, unknown> } = {}) {
    const row = this.db.prepare('SELECT started_at, meta, status FROM trace_spans WHERE id=?').get(id) as { started_at: string; meta: string; status: string } | undefined;
    if (!row || row.status !== 'running') return;
    const meta = o.meta ? { ...safeJson<Record<string, unknown>>(row.meta, {}), ...o.meta } : undefined;
    this.db.prepare('UPDATE trace_spans SET status=?, ended_at=?, duration_ms=?, output=COALESCE(?,output), meta=COALESCE(?,meta) WHERE id=?')
      .run(o.status ?? 'ok', nowIso(), Date.now() - Date.parse(row.started_at), packet(o.output), meta ? packet(meta) : null, id);
  }
  /** A span with no duration (a decision, a message, a security block). */
  point(i: StartSpan & { status?: Status; output?: unknown }): string { const id = this.start(i); this.end(id, { status: i.status ?? 'ok', output: i.output }); return id; }
  update(id: string, meta: Record<string, unknown>) {
    const row = this.db.prepare('SELECT meta FROM trace_spans WHERE id=?').get(id) as { meta: string } | undefined; if (!row) return;
    this.db.prepare('UPDATE trace_spans SET meta=? WHERE id=?').run(packet({ ...safeJson<Record<string, unknown>>(row.meta, {}), ...meta }), id);
  }
  /** Most recent still-open span of a kind for a task (used to attach children after a restart, when in-memory ids are gone). */
  openSpan(taskId: string, kind: SpanKind): string | null {
    return (this.db.prepare("SELECT id FROM trace_spans WHERE task_id=? AND kind=? AND status='running' ORDER BY seq DESC LIMIT 1").get(taskId, kind) as { id: string } | undefined)?.id ?? null;
  }
  rootSpan(traceId: string): string | null { return (this.db.prepare("SELECT id FROM trace_spans WHERE trace_id=? AND kind='workflow' ORDER BY seq LIMIT 1").get(traceId) as { id: string } | undefined)?.id ?? null; }
  /** Best parent for a new child span: the task's open session, else its open task span, else the trace root. */
  parentFor(traceId: string | null | undefined, taskId?: string | null): string | null {
    if (taskId) { const s = this.openSpan(taskId, 'session') ?? this.openSpan(taskId, 'task'); if (s) return s; }
    return traceId ? this.rootSpan(traceId) : null;
  }
  /** Close anything left open by a crash so the timeline never shows phantom "running" work after a restart. */
  closeInterrupted(filter: { taskId?: string; all?: boolean }) {
    const rows = (filter.all ? this.db.prepare("SELECT id FROM trace_spans WHERE status='running' AND kind!='workflow'").all() : this.db.prepare("SELECT id FROM trace_spans WHERE status='running' AND task_id=?").all(filter.taskId)) as { id: string }[];
    for (const r of rows) this.end(r.id, { status: 'interrupted', meta: { interruptedByRestart: true } });
  }
  dto(r: Record<string, any>): TraceSpanDto {
    return { id: r.id, traceId: r.trace_id, parentId: r.parent_id, kind: r.kind, name: r.name, workflowId: r.workflow_id, taskId: r.task_id, sessionId: r.session_id, agentId: r.agent_id, status: r.status, startedAt: r.started_at, endedAt: r.ended_at, durationMs: r.duration_ms, input: safeJson(r.input, null), output: safeJson(r.output, null), meta: safeJson(r.meta, {}) };
  }
  get(id: string): TraceSpanDto | null { const r = this.db.prepare('SELECT * FROM trace_spans WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.dto(r) : null; }
  spans(traceId: string, opts: { slim?: boolean } = {}): TraceSpanDto[] {
    const rows = this.db.prepare('SELECT * FROM trace_spans WHERE trace_id=? ORDER BY seq').all(traceId) as Record<string, any>[];
    return rows.map((r) => { const d = this.dto(r); if (opts.slim) { d.input = null; d.output = null; } return d; });
  }
  spansForSession(sessionId: string): TraceSpanDto[] { return (this.db.prepare('SELECT * FROM trace_spans WHERE session_id=? ORDER BY seq').all(sessionId) as Record<string, any>[]).map((r) => this.dto(r)); }
  summaries(limit = 60): TraceSummaryDto[] {
    const rows = this.db.prepare(`SELECT w.id, w.title, w.kind, w.status, w.created_at,
      (SELECT COUNT(*) FROM trace_spans s WHERE s.trace_id=w.id) spans, (SELECT COUNT(*) FROM trace_spans s WHERE s.trace_id=w.id AND s.kind='model_call') mc,
      (SELECT COUNT(*) FROM trace_spans s WHERE s.trace_id=w.id AND s.kind='tool_call') tc, (SELECT COUNT(*) FROM trace_spans s WHERE s.trace_id=w.id AND s.status IN ('error','denied')) er,
      (SELECT COALESCE(SUM(input_tokens+output_tokens),0) FROM usage_records u WHERE u.workflow_id=w.id AND u.status='ok') tok FROM workflows w ORDER BY w.created_at DESC LIMIT ?`).all(limit) as Record<string, any>[];
    return rows.map((r) => ({ traceId: r.id, title: r.title, kind: r.kind, status: r.status, startedAt: r.created_at, spans: r.spans, modelCalls: r.mc, toolCalls: r.tc, errors: r.er, tokens: r.tok }));
  }
}
