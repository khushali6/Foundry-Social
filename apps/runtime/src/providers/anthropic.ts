import { FoundryError } from '../errors.js';
import { httpJson } from './http.js';
import type { ChatRequest, ChatResponse, Connection, ProviderAdapter } from './types.js';

export class AnthropicAdapter implements ProviderAdapter {
  kind = 'anthropic';
  private headers(conn: Connection) { const h: Record<string, string> = { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' }; if (conn.apiKey) h['x-api-key'] = conn.apiKey; return h; }
  async chat(req: ChatRequest, conn: Connection): Promise<ChatResponse> {
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const messages = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.images?.length ? [...m.images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: m.content }] : m.content }));
    const body: Record<string, unknown> = { model: req.model, max_tokens: req.maxTokens ?? 4096, messages };
    if (system) body.system = system;
    if (req.temperature != null) body.temperature = Math.min(1, req.temperature);
    const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/v1/messages`, { method: 'POST', headers: this.headers(conn), body: JSON.stringify(body), signal: req.signal, timeoutMs: req.timeoutMs, secrets: conn.apiKey ? [conn.apiKey] : [] });
    const text = ((r.json?.content ?? []) as { type: string; text?: string }[]).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
    if (r.json?.stop_reason === 'refusal') throw new FoundryError('refusal', 'Model declined to answer (stop_reason=refusal)');
    if (!text) throw new FoundryError('invalid_response', `Anthropic returned no text (stop_reason=${r.json?.stop_reason})`);
    const u = r.json?.usage;
    return { text, model: r.json?.model ?? req.model, finishReason: r.json?.stop_reason, usage: u ? { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0 } : null };
  }
  async listModels(conn: Connection, signal?: AbortSignal): Promise<string[]> {
    const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/v1/models?limit=100`, { method: 'GET', headers: this.headers(conn), signal, timeoutMs: 20_000, secrets: conn.apiKey ? [conn.apiKey] : [] });
    return ((r.json?.data ?? []) as { id: string }[]).map((m) => m.id).sort();
  }
}
