export interface TextContentPart {
  type: 'text';
  text: string;
}

export interface ImageContentPart {
  type: 'image_url';
  image_url: { url: string; detail?: 'auto' | 'low' | 'high' };
}

export type ContentPart = TextContentPart | ImageContentPart;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  maxTokens?: number;
}

export interface TokenUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ChatResult {
  content: string;
  usage: TokenUsage | null;
}

export interface TranscribeRequest {
  model: string;
  buffer: Uint8Array;
  mimeType: string;
  signal?: AbortSignal;
}

/**
 * A model backend. Chat is an OpenAI-compatible vision Chat Completions call;
 * speech-to-text uses the OpenAI-compatible audio transcription endpoint.
 */
export interface ModelProvider {
  readonly kind: string;
  readonly baseUrl: string;
  chat(request: ChatRequest): Promise<ChatResult>;
  transcribe(request: TranscribeRequest): Promise<string>;
}
