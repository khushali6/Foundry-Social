import type { ProviderPreset } from '@foundry/shared';

/** `images` (user turns only) are sent to vision-capable models as inline base64; adapters that cannot send them ignore them. */
export interface ChatImage { mime: string; data: string }
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; images?: ChatImage[] }
export interface ChatRequest { model: string; messages: ChatMessage[]; temperature?: number | null; maxTokens?: number | null; json?: boolean; signal?: AbortSignal; timeoutMs?: number }
export interface ChatResponse { text: string; model: string; usage: { inputTokens: number; outputTokens: number } | null; finishReason?: string }
export interface Connection { baseUrl: string; apiKey: string | null; kind: string }
export interface ProviderAdapter {
  kind: string;
  chat(req: ChatRequest, conn: Connection): Promise<ChatResponse>;
  listModels(conn: Connection, signal?: AbortSignal): Promise<string[]>;
}

export const PRESETS: ProviderPreset[] = [
  { kind: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', needsKey: true, envVar: 'OPENAI_API_KEY', note: 'Paid. Bring your own key.' },
  { kind: 'gemini', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', needsKey: true, envVar: 'GEMINI_API_KEY', note: 'Google AI Studio keys; check current free-tier limits.' },
  { kind: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, envVar: 'GROQ_API_KEY', note: 'OpenAI-compatible. Free tier availability changes — check Groq docs.' },
  { kind: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, envVar: 'OPENROUTER_API_KEY', note: 'Many models behind one key; some are free-tier.' },
  { kind: 'ollama', label: 'Ollama (local)', baseUrl: 'http://127.0.0.1:11434/v1', needsKey: false, envVar: '', note: 'Runs models locally for free. No key needed.' },
  { kind: 'anthropic', label: 'Anthropic', baseUrl: 'https://api.anthropic.com', needsKey: true, envVar: 'ANTHROPIC_API_KEY', note: 'Paid. Bring your own key.' },
  { kind: 'openai_compatible', label: 'Custom OpenAI-compatible', baseUrl: 'http://127.0.0.1:1234/v1', needsKey: false, envVar: 'OPENAI_COMPATIBLE_API_KEY', note: 'LM Studio, vLLM, llama.cpp server, Together, Mistral, etc.' },
];
export const presetFor = (kind: string) => PRESETS.find((p) => p.kind === kind);
