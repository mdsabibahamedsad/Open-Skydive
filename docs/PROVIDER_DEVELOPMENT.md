# Provider Development Guide

Providers implement the `ModelProvider` interface in `src/main/models/types.ts`:

```ts
export interface ModelProvider {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<ChatResult>;
  transcribe?(audio: Buffer, mimeType: string, model: string): Promise<string>;
}
```

## Adding a Provider
1. Add the provider preset to `PROVIDER_PRESETS` in `src/shared/defaults.ts` and `ProviderKind` in `src/shared/types.ts`.
2. Implement `ModelProvider` (or reuse `OpenAiCompatibleProvider` in `src/main/models/openaiCompatible.ts` for `/chat/completions` and `/audio/transcriptions`).
3. Ensure errors are mapped to clear, user-actionable messages without leaking API keys.
4. Add unit tests in `tests/services.test.ts`.
