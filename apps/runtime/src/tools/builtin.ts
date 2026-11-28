import { z } from 'zod';
import path from 'node:path';
import { FoundryError } from '../errors.js';
import { truncate } from '../util/ids.js';
import { htmlToText } from './safeFetch.js';
import type { ToolDef as FullToolDef } from './types.js';
type ToolDef = Omit<FullToolDef, 'sideEffect' | 'idempotent' | 'untrustedOutput' | 'capabilities' | 'maxOutputChars'> & Partial<FullToolDef>;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'untitled';
const host = (u: string) => { try { return new URL(u).host; } catch { return u.slice(0, 40); } };
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export const webSearch: ToolDef = {
  name: 'web_search', category: 'research', timeoutMs: 30_000,
  description: 'Search the web. Returns titles, URLs and snippets. Use fetch_url afterwards to read a page before relying on it.',
  input: z.object({ query: z.string().min(2).describe('Search query'), maxResults: z.number().int().min(1).max(10).optional() }),
  outputDescription: 'Numbered list of results {title, url, snippet}.',
  describe: (a) => ({ status: 'working', caption: `Researching: ${truncate(a.query, 60)}` }),
  async execute(a, ctx) {
    const res = await ctx.proxy.web(ctx.auth, a.query, a.maxResults ?? 6, ctx.signal);
    if (!res.length) return { output: `No results for "${a.query}". Try different keywords.`, data: [] };
    return { output: res.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join('\n'), data: res };
  },
};

export const fetchUrl: ToolDef = {
  name: 'fetch_url', category: 'research', timeoutMs: 30_000,
  description: 'Fetch a public web page (http/https) and return its readable text, title and main links. Private/internal addresses are blocked.',
  input: z.object({ url: z.string().url(), maxChars: z.number().int().min(500).max(30000).optional() }),
  outputDescription: 'Title, description and readable text (truncated).',
  describe: (a) => ({ status: 'reading', caption: `Reading ${host(a.url)}` }),
  async execute(a, ctx) {
    const r = await ctx.net.fetch(a.url, { signal: ctx.signal });
    if (r.status >= 400) throw new FoundryError(r.status === 429 ? 'rate_limit' : 'tool_failure', `HTTP ${r.status} fetching ${a.url}`);
    const max = a.maxChars ?? 8000;
    if (/json|text\/plain|xml/.test(r.contentType) && !/html/.test(r.contentType)) return { output: `URL: ${r.url}\nContent-Type: ${r.contentType}\n\n${truncate(r.body, max)}`, data: { url: r.url, status: r.status } };
    if (r.contentType && !/html|text/.test(r.contentType)) throw new FoundryError('tool_failure', `Unsupported content type: ${r.contentType}`);
    const t = htmlToText(r.body);
    const links = t.links.slice(0, 15).map((l) => `- ${l.text}: ${l.href}`).join('\n');
    return { output: `URL: ${r.url}\nTitle: ${t.title}\n${t.description ? `Description: ${t.description}\n` : ''}\n${truncate(t.text, max)}${links ? `\n\nLinks:\n${links}` : ''}`, data: { url: r.url, title: t.title, status: r.status } };
  },
};

export const readFile: ToolDef = {
  name: 'read_file', category: 'workspace_read', timeoutMs: 10_000,
  description: 'Read a text file from the shared workspace (paths are relative to the workspace root).',
  input: z.object({ path: z.string().min(1), maxChars: z.number().int().min(200).max(60000).optional() }),
  outputDescription: 'File contents (truncated if large).',
  describe: (a) => ({ status: 'reading', caption: `Reading ${truncate(a.path, 50)}` }),
  async execute(a, ctx) { const r = ctx.workspace.read(a.path, a.maxChars ?? 20000); return { output: r.content + (r.truncated ? '\n…[truncated]' : ''), data: { bytes: r.bytes } }; },
};

export const writeFile: ToolDef = {
  name: 'write_file', category: 'workspace_write', timeoutMs: 10_000,
  description: 'Create or overwrite a text file in the shared workspace. Use for notes, datasets (CSV/JSON/Markdown) and intermediate artefacts.',
  input: z.object({ path: z.string().min(1), content: z.string(), overwrite: z.boolean().optional() }),
  outputDescription: 'Confirmation with the saved path.',
  describe: (a) => ({ status: 'working', caption: `Writing ${truncate(a.path, 50)}` }),
  async execute(a, ctx) { const p = ctx.workspace.write(a.path, a.content, a.overwrite ?? true); return { output: `Saved ${p} (${a.content.length} chars)`, data: { path: p } }; },
};

export const listFiles: ToolDef = {
  name: 'list_files', category: 'workspace_read', timeoutMs: 10_000,
  description: 'List files and folders in a workspace directory.',
  input: z.object({ path: z.string().optional() }),
  outputDescription: 'Directory listing.',
  describe: (a) => ({ status: 'reading', caption: `Browsing ${a.path ?? 'workspace'}` }),
  async execute(a, ctx) { const l = ctx.workspace.list(a.path ?? '.'); return { output: l.length ? l.map((f) => `${f.type === 'dir' ? '📁' : '📄'} ${f.name}${f.type === 'file' ? ` (${f.bytes} B)` : ''}`).join('\n') : '(empty)', data: l }; },
};

export const deleteFile: ToolDef = {
  name: 'delete_file', category: 'file_delete', timeoutMs: 10_000,
  description: 'Delete a file from the workspace. Requires owner approval by default.',
  input: z.object({ path: z.string().min(1), reason: z.string().optional() }),
  outputDescription: 'Confirmation.',
  describe: (a) => ({ status: 'working', caption: `Deleting ${truncate(a.path, 40)}`, approvalTitle: `Delete file ${a.path}`, approvalBody: `Permanently delete workspace file "${a.path}".${a.reason ? `\nReason: ${a.reason}` : ''}` }),
  async execute(a, ctx) { ctx.workspace.delete(a.path); return { output: `Deleted ${a.path}` }; },
};

export const extractData: ToolDef = {
  name: 'extract_data', category: 'data_processing', timeoutMs: 10_000,
  description: 'Process text or a workspace file: extract_urls, extract_emails, csv_to_json, json_pick (dot path), regex (pattern, flags), unique_lines, word_count.',
  input: z.object({
    operation: z.enum(['extract_urls', 'extract_emails', 'csv_to_json', 'json_pick', 'regex', 'unique_lines', 'word_count']),
    text: z.string().optional().describe('Inline text input'), path: z.string().optional().describe('Workspace file to read instead of text'),
    pattern: z.string().optional(), flags: z.string().optional(), jsonPath: z.string().optional(),
  }),
  outputDescription: 'Extracted data as text/JSON.',
  describe: (a) => ({ status: 'working', caption: `Extracting data (${a.operation})` }),
  async execute(a, ctx) {
    const text = a.text ?? (a.path ? ctx.workspace.read(a.path, 500_000).content : null);
    if (text == null) throw new FoundryError('missing_input', 'Provide either text or path');
    switch (a.operation) {
      case 'extract_urls': { const u = [...new Set(text.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [])] as string[]; return { output: u.join('\n') || '(none)', data: u }; }
      case 'extract_emails': { const e = [...new Set(text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])]; return { output: e.join('\n') || '(none)', data: e }; }
      case 'unique_lines': { const l = [...new Set(text.split(/\r?\n/).map((x: string) => x.trim()).filter(Boolean))]; return { output: l.join('\n'), data: l }; }
      case 'word_count': { const n = text.trim().split(/\s+/).filter(Boolean).length; return { output: `${n} words`, data: { words: n } }; }
      case 'regex': {
        if (!a.pattern) throw new FoundryError('missing_input', 'pattern is required');
        if (a.pattern.length > 200) throw new FoundryError('bad_request', 'pattern too long');
        let re: RegExp; try { re = new RegExp(a.pattern, (a.flags ?? 'g').replace(/[^gimsu]/g, '')); } catch (e) { throw new FoundryError('bad_request', `Invalid regex: ${(e as Error).message}`); }
        const hits = [...text.slice(0, 500_000).matchAll(re.global ? re : new RegExp(re, `${re.flags}g`))].slice(0, 200).map((m) => (m.length > 1 ? m.slice(1).join(' | ') : m[0]));
        return { output: hits.join('\n') || '(no matches)', data: hits };
      }
      case 'csv_to_json': {
        const rows = parseCsv(text); if (rows.length < 1) throw new FoundryError('bad_request', 'CSV is empty');
        const [head, ...body] = rows; const objs = body.slice(0, 500).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
        return { output: truncate(JSON.stringify(objs, null, 1), 12000), data: objs };
      }
      case 'json_pick': {
        let v: unknown; try { v = JSON.parse(text); } catch { throw new FoundryError('bad_request', 'Input is not valid JSON'); }
        for (const k of (a.jsonPath ?? '').split('.').filter(Boolean)) v = (v as Record<string, unknown> | undefined)?.[k];
        return { output: truncate(JSON.stringify(v, null, 1) ?? 'undefined', 12000), data: v };
      }
      default: throw new FoundryError('bad_request', `Unknown operation ${String(a.operation)}`);
    }
  },
};
export function parseCsv(s: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x.length)) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x.length)) rows.push(row);
  return rows;
}

export const generateReport: ToolDef = {
  name: 'generate_report', category: 'reporting', timeoutMs: 15_000,
  description: 'Compile a Markdown report from sections and save it as a deliverable (visible to the owner). Include sources and open issues honestly.',
  input: z.object({ title: z.string().min(2), summary: z.string().optional(), sections: z.array(z.object({ heading: z.string(), body: z.string() })).min(1), filename: z.string().optional() }),
  outputDescription: 'Path of the saved report and deliverable id.',
  describe: (a) => ({ status: 'working', caption: `Compiling report: ${truncate(a.title, 50)}` }),
  async execute(a, ctx) {
    const md = `# ${a.title}\n\n${a.summary ? `> ${a.summary}\n\n` : ''}${a.sections.map((s: { heading: string; body: string }) => `## ${s.heading}\n\n${s.body.trim()}\n`).join('\n')}\n---\n_Prepared by ${ctx.agent.name} · Foundry_\n`;
    const rel = ctx.workspace.write(path.posix.join('reports', `${ctx.workflowId.slice(-6)}-${slug(a.filename ?? a.title)}.md`), md, true);
    const d = ctx.deliverables.create({ workflowId: ctx.workflowId, taskId: ctx.taskId, agentId: ctx.agent.id, title: a.title, kind: 'report', content: md, mime: 'text/markdown', path: rel });
    return { output: `Report saved to ${rel} (deliverable ${d.id}, ${md.length} chars)`, data: { path: rel, deliverableId: d.id } };
  },
};

export const draftEmail: ToolDef = {
  name: 'draft_email', category: 'draft', timeoutMs: 10_000,
  description: 'Draft an email and save it for the owner to review. This NEVER sends anything.',
  input: z.object({ to: z.string().min(3), subject: z.string().min(1).max(200), body: z.string().min(10), notes: z.string().optional() }),
  outputDescription: 'Draft file path + deliverable id.',
  describe: (a) => ({ status: 'working', caption: `Drafting email to ${truncate(a.to, 40)}` }),
  async execute(a, ctx) {
    const content = `**To:** ${a.to}\n**Subject:** ${a.subject}\n\n${a.body}\n${a.notes ? `\n---\n_Notes: ${a.notes}_\n` : ''}`;
    const rel = ctx.workspace.write(path.posix.join('drafts', `${Date.now().toString(36)}-${slug(a.to)}.md`), content, false);
    const d = ctx.deliverables.create({ workflowId: ctx.workflowId, taskId: ctx.taskId, agentId: ctx.agent.id, title: `Email draft → ${a.to}: ${a.subject}`, kind: 'email_draft', content, path: rel });
    return { output: `Draft saved at ${rel} (deliverable ${d.id}). Nothing has been sent.`, data: { path: rel, deliverableId: d.id } };
  },
};

export const sendEmail: ToolDef = {
  name: 'send_email', category: 'send_email', timeoutMs: 30_000,
  description: 'Send an email. Externally visible: requires the owner\'s approval before it executes (enforced by the backend).',
  input: z.object({ to: z.string().min(3), subject: z.string().min(1).max(200), body: z.string().min(5) }),
  outputDescription: 'Delivery confirmation.',
  describe: (a) => ({ status: 'working', caption: `Sending email to ${truncate(a.to, 40)}`, approvalTitle: `Send email to ${a.to}: "${truncate(a.subject, 60)}"`, approvalBody: `To: ${a.to}\nSubject: ${a.subject}\n\n${a.body}` }),
  async execute(a, ctx) {
    if (!EMAIL.test(a.to.trim())) throw new FoundryError('bad_request', `"${a.to}" is not a valid single email address`);
    const subject = a.subject.replace(/[\r\n]+/g, ' ');
    const r = await ctx.proxy.sendMail(ctx.auth, { to: a.to.trim(), subject, text: a.body });
    return { output: `Email sent to ${a.to} (id ${r.messageId})`, data: r };
  },
};

export const sendMessage: ToolDef = {
  name: 'send_message', category: 'messaging', timeoutMs: 5_000,
  description: 'Send a short message to a colleague (no reply needed). Use sparingly; prefer finishing your task and sharing results.',
  input: z.object({ to: z.string().min(1).describe('Colleague name'), message: z.string().min(2).max(1500) }),
  outputDescription: 'Confirmation.',
  describe: (a) => ({ status: 'collaborating', caption: `Messaging ${a.to}` }),
  async execute(a, ctx) {
    const to = ctx.agents.findByNameOrId(a.to);
    if (!to || !to.enabled) throw new FoundryError('missing_input', `No colleague named "${a.to}"`);
    if (to.id === ctx.agent.id) throw new FoundryError('bad_request', 'You cannot message yourself');
    ctx.messages.send({ workflowId: ctx.workflowId, taskId: ctx.taskId, from: ctx.agent.id, to: to.id, type: 'info', content: a.message });
    return { output: `Message delivered to ${to.name}.` };
  },
};

export const askAgent: ToolDef = {
  name: 'ask_agent', category: 'messaging', timeoutMs: 120_000,
  description: 'Ask a colleague a focused question and get their answer (one model call, no tools). Limited per task — use only when you are genuinely blocked.',
  input: z.object({ agent: z.string().min(1).describe('Colleague name'), question: z.string().min(5).max(1500) }),
  outputDescription: "The colleague's answer.",
  describe: (a) => ({ status: 'collaborating', caption: `Asking ${a.agent}: ${truncate(a.question, 55)}` }),
  async execute(a, ctx) { const answer = await ctx.hooks.consult(ctx.agent.id, a.agent, a.question, { taskId: ctx.taskId, workflowId: ctx.workflowId }); return { output: `${a.agent} answered:\n${answer}` }; },
};

export const workflowStatus: ToolDef = {
  name: 'get_workflow_status', category: 'workflow', timeoutMs: 5_000,
  description: 'See every task in the current workflow with its owner and status.',
  input: z.object({}),
  outputDescription: 'Task table.',
  describe: () => ({ status: 'reading', caption: 'Checking workflow status' }),
  async execute(_a, ctx) { return { output: ctx.hooks.workflowStatus(ctx.workflowId) }; },
};

export const createTask: ToolDef = {
  name: 'create_task', category: 'workflow', plannerOnly: true, timeoutMs: 5_000,
  description: 'Add a new task to the running workflow and assign it to a colleague. dependsOn takes task keys. (Coordinator only.)',
  input: z.object({ title: z.string().min(3), description: z.string().min(10), agent: z.string(), dependsOn: z.array(z.string()).optional(), kind: z.enum(['work', 'review', 'deliver']).optional() }),
  outputDescription: 'New task key.',
  describe: (a) => ({ status: 'working', caption: `Assigning "${truncate(a.title, 40)}" to ${a.agent}` }),
  async execute(a, ctx) { const t = ctx.hooks.addTask(ctx.workflowId, a, ctx.agent.id); return { output: `Created task ${t.key} for ${a.agent}.`, data: t }; },
};

type Meta = Pick<FullToolDef, 'sideEffect' | 'idempotent' | 'untrustedOutput' | 'capabilities' | 'maxOutputChars'>;
const META: Record<string, Meta> = {
  web_search: { sideEffect: 'read_external', idempotent: true, untrustedOutput: true, capabilities: ['search'], maxOutputChars: 9000 },
  fetch_url: { sideEffect: 'read_external', idempotent: true, untrustedOutput: true, capabilities: [], maxOutputChars: 9000 },
  read_file: { sideEffect: 'none', idempotent: true, untrustedOutput: true, capabilities: [], maxOutputChars: 9000 },
  write_file: { sideEffect: 'write_local', idempotent: true, untrustedOutput: false, capabilities: [], maxOutputChars: 2000 },
  list_files: { sideEffect: 'none', idempotent: true, untrustedOutput: false, capabilities: [], maxOutputChars: 4000 },
  delete_file: { sideEffect: 'write_local', idempotent: false, untrustedOutput: false, capabilities: [], maxOutputChars: 1000 },
  extract_data: { sideEffect: 'none', idempotent: true, untrustedOutput: false, capabilities: [], maxOutputChars: 9000 },
  generate_report: { sideEffect: 'write_local', idempotent: false, untrustedOutput: false, capabilities: [], maxOutputChars: 1000 },
  draft_email: { sideEffect: 'write_local', idempotent: false, untrustedOutput: false, capabilities: [], maxOutputChars: 1000 },
  send_email: { sideEffect: 'external_effect', idempotent: false, untrustedOutput: false, capabilities: ['smtp.send'], maxOutputChars: 1000 },
  send_message: { sideEffect: 'write_local', idempotent: false, untrustedOutput: false, capabilities: [], maxOutputChars: 500 },
  ask_agent: { sideEffect: 'none', idempotent: false, untrustedOutput: true, capabilities: [], maxOutputChars: 4000 },
  get_workflow_status: { sideEffect: 'none', idempotent: true, untrustedOutput: false, capabilities: [], maxOutputChars: 4000 },
  create_task: { sideEffect: 'write_local', idempotent: false, untrustedOutput: false, capabilities: [], maxOutputChars: 500 },
};
const ALL: ToolDef[] = [webSearch, fetchUrl, readFile, writeFile, listFiles, deleteFile, extractData, generateReport, draftEmail, sendEmail, sendMessage, askAgent, workflowStatus, createTask];
export const BUILTIN_TOOLS: FullToolDef[] = ALL.map((t) => Object.assign(t, META[t.name]) as FullToolDef);
