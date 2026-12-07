import { FoundryError } from '../errors.js';
import { httpJson } from './http.js';
import type { ChatRequest, ChatResponse, Connection, ProviderAdapter } from './types.js';

export class GeminiAdapter implements ProviderAdapter {
  kind = 'gemini';
  private headers(conn: Connection) { const h: Record<string, string> = { 'content-type': 'application/json' }; if (conn.apiKey) h['x-goog-api-key'] = conn.apiKey; return h; }
  async chat(req: ChatRequest, conn: Connection): Promise<ChatResponse> {
    const model = req.model.replace(/^models\//, '');
    const url = `${conn.baseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent`;
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [...(m.images ?? []).map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: m.content }] }));
    const generationConfig: Record<string, unknown> = {};
    if (req.temperature != null) generationConfig.temperature = req.temperature;
    if (req.maxTokens != null) generationConfig.maxOutputTokens = req.maxTokens;
    if (req.json) generationConfig.responseMimeType = 'application/json';
    const body: Record<string, unknown> = { contents, generationConfig };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const r = await httpJson(url, { method: 'POST', headers: this.headers(conn), body: JSON.stringify(body), signal: req.signal, timeoutMs: req.timeoutMs, secrets: conn.apiKey ? [conn.apiKey] : [] });
    const cand = r.json?.candidates?.[0];
    const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    if (!text && (r.json?.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(cand?.finishReason))) throw new FoundryError('refusal', `Gemini declined (${cand?.finishReason ?? r.json?.promptFeedback?.blockReason})`);
    if (!text) throw new FoundryError('invalid_response', `Gemini returned no text${cand?.finishReason ? ` (finishReason=${cand.finishReason})` : r.json?.promptFeedback ? ' (blocked by prompt feedback)' : ''}`);
    const u = r.json?.usageMetadata;
    return { text, model, finishReason: cand?.finishReason, usage: u ? { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) } : null };
  }
  async listModels(conn: Connection, signal?: AbortSignal): Promise<string[]> {
    const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/models?pageSize=200`, { method: 'GET', headers: this.headers(conn), signal, timeoutMs: 20_000, secrets: conn.apiKey ? [conn.apiKey] : [] });
    return ((r.json?.models ?? []) as { name: string; supportedGenerationMethods?: string[] }[])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent')).map((m) => m.name.replace(/^models\//, '')).sort();
  }
}
