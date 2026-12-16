import type { AppConfig } from '../../shared/types';
import { PROVIDER_PRESETS } from '../../shared/defaults';
import type { ChatRequest, ChatResult, ContentPart, ModelProvider, TranscribeRequest } from './types';

export function joinUrl(baseUrl: string, suffix: string): string {
  const base = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return `${base}/${suffix.replace(/^\/+/, '')}`;
}

export function friendlyError(status: number, body: string): string {
  let detail = '';
  try {
    const json = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const err = json.error;
    if (typeof err === 'string') detail = err;
    else if (err && typeof err.message === 'string') detail = err.message;
    else if (typeof json.message === 'string') detail = json.message;
    else detail = body;
  } catch {
    detail = body;
  }
  detail = String(detail || '').replace(/\s+/g, ' ').slice(0, 400);
  if (status === 401) return `API key was rejected (401). Check your key in Settings. ${detail}`;
  if (status === 404) return `Model or endpoint not found (404). Check the model name and base URL. ${detail}`;
  if (status === 429) return `Rate limit or out of quota (429). ${detail}`;
  return `Request failed (${status}): ${detail || 'no details'}`;
}

/** Flatten message content to plain text (used for replies and error hints). */
export function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

export interface ProviderOptions {
  kind: string;
  baseUrl: string;
  apiKey: string;
  /** Throw a friendly error when the key is empty (true for hosted OpenAI). */
  requireKey: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Provider for every OpenAI-compatible Chat Completions endpoint: OpenAI,
 * Ollama (/v1), llama.cpp server (/v1), and other compatible gateways.
 */
export class OpenAiCompatibleProvider implements ModelProvider {
  readonly kind: string;
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly requireKey: boolean;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ProviderOptions) {
    this.kind = options.kind;
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.requireKey = options.requireKey;
    this.fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    if (!this.apiKey && this.requireKey) {
      throw new Error('No API key set. Open Settings and add your key, or pick a local provider.');
    }
    const headers: Record<string, string> = { ...(extra || {}) };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    return headers;
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const res = await this.fetchImpl(joinUrl(this.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
      }),
      signal: request.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(friendlyError(res.status, text));
    let json: {
      choices?: { message?: { content?: unknown } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
    };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('The model endpoint did not return JSON. Check the base URL.');
    }
    const message = json.choices && json.choices[0] && json.choices[0].message;
    return { content: message ? contentToText(message.content) : '', usage: json.usage ?? null };
  }

  async transcribe(request: TranscribeRequest): Promise<string> {
    const form = new FormData();
    const mime = request.mimeType || 'audio/webm';
    const ext = mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'mp4' : 'webm';
    // Copy into a fresh Uint8Array so the Blob gets a plain ArrayBuffer.
    form.append('file', new Blob([new Uint8Array(request.buffer)], { type: mime }), `speech.${ext}`);
    form.append('model', request.model || 'whisper-1');
    form.append('response_format', 'json');
    const res = await this.fetchImpl(joinUrl(this.baseUrl, 'audio/transcriptions'), {
      method: 'POST',
      headers: this.headers(),
      body: form,
      signal: request.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(friendlyError(res.status, text));
    try {
      return String((JSON.parse(text) as { text?: unknown }).text ?? '').trim();
    } catch {
      return '';
    }
  }
}

/** Build the provider described by the current config. */
export function createProvider(config: AppConfig, fetchImpl?: typeof fetch): ModelProvider {
  const preset = PROVIDER_PRESETS[config.provider] || PROVIDER_PRESETS.custom;
  return new OpenAiCompatibleProvider({
    kind: config.provider,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    requireKey: preset.needsKey,
    fetchImpl,
  });
}
