import type { AppConfig, CursorSpeed, OverlayStyle, ProviderKind, ThemeMode, VisionConfig } from './types';

export interface ProviderPreset {
  label: string;
  baseUrl: string;
  model: string;
  /** True when the provider rejects requests without an API key. */
  needsKey: boolean;
  hint: string;
}

export const PROVIDER_PRESETS: Record<ProviderKind, ProviderPreset> = {
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    needsKey: true,
    hint: 'OpenAI Chat Completions and audio transcription API.',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o',
    needsKey: true,
    hint: 'One key for many hosted models. Pick any vision model name from openrouter.ai/models.',
  },
  groq: {
    label: 'Groq (very fast)',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    needsKey: true,
    hint: 'Groq LPU cloud with very low latency for vision models.',
  },
  together: {
    label: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    model: 'meta-llama/Llama-3.2-11B-Vision-Instruct-Turbo',
    needsKey: true,
    hint: 'Hosted open models, including open vision models.',
  },
  fireworks: {
    label: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    model: 'accounts/fireworks/models/llama-v3p2-11b-vision-instruct',
    needsKey: true,
    hint: 'Fast hosted open models through an OpenAI-compatible endpoint.',
  },
  mistral: {
    label: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    model: 'pixtral-12b-2409',
    needsKey: true,
    hint: 'Mistral API with Pixtral vision models.',
  },
  xai: {
    label: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-2-vision-1212',
    needsKey: true,
    hint: 'xAI Grok API with vision models.',
  },
  gemini: {
    label: 'Google Gemini (OpenAI-compatible)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.0-flash',
    needsKey: true,
    hint: 'Gemini through the Google OpenAI-compatible endpoint. Use a Google AI Studio key.',
  },
  ollama: {
    label: 'Ollama (local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5vl:7b',
    needsKey: false,
    hint: 'Local Ollama server with an OpenAI-compatible endpoint and a vision model.',
  },
  llamacpp: {
    label: 'llama.cpp server (local)',
    baseUrl: 'http://127.0.0.1:8080/v1',
    model: 'local-model',
    needsKey: false,
    hint: 'Local llama.cpp server started with a multimodal model and the OpenAI-compatible API.',
  },
  lmstudio: {
    label: 'LM Studio (local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'local-model',
    needsKey: false,
    hint: 'Local LM Studio server with a loaded vision model and the OpenAI-compatible API.',
  },
  custom: {
    label: 'Custom OpenAI-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    needsKey: false,
    hint: 'Any OpenAI-compatible vision endpoint. The API key is optional.',
  },
};

export const PROVIDER_KINDS = Object.keys(PROVIDER_PRESETS) as ProviderKind[];

export const DEFAULT_OVERLAY: OverlayStyle = {
  textColor: '#0c1426',
  backgroundColor: '#ffffff',
  backgroundOpacity: 0.94,
  accentColor: '#2f8fff',
  fontSize: 15,
};

export const DEFAULT_VISION: VisionConfig = {
  fps: 3,
  scale: 0.75,
  diffThreshold: 0.025,
  maxWidth: 1280,
  changeOnly: true,
  jpegQuality: 68,
};

export const DEFAULT_CONFIG: AppConfig = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o',
  transcribeModel: 'whisper-1',
  visionDetail: 'auto',
  modelSpeed: 'default',
  cursorSpeed: 'default',
  shortcut: 'Control+Space',
  stopShortcut: 'CommandOrControl+Alt+X',
  confirmDelete: true,
  confirmSend: true,
  confirmPayment: true,
  confirmShell: true,
  confirmModelRequest: true,
  reviewMs: 4000,
  customInstructions: '',
  budgetUsd: 1.0,
  inputPricePerM: 2.5,
  outputPricePerM: 10,
  overlay: { ...DEFAULT_OVERLAY },
  panelOpacity: 0.96,
  saveTranscript: false,
  saveFrames: false,
  vision: { ...DEFAULT_VISION },
  speakReplies: false,
  theme: 'light',
  saveAuditLog: false,
};

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function coerceCursorSpeed(value: unknown, fallback: CursorSpeed): CursorSpeed {
  // Older configs used 'fast'. Keep accepting it and store the new name.
  if (value === 'fast') return 'fastest';
  return pickEnum(value, ['slow', 'default', 'fastest'] as const, fallback);
}

function cleanText(value: unknown, maxLength: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLength);
}

function cleanColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    return ('#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toLowerCase();
  }
  return fallback;
}

export function coerceOverlayStyle(raw: unknown, base: OverlayStyle = DEFAULT_OVERLAY): OverlayStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<OverlayStyle>;
  return {
    textColor: cleanColor(r.textColor, base.textColor),
    backgroundColor: cleanColor(r.backgroundColor, base.backgroundColor),
    backgroundOpacity: clampNumber(r.backgroundOpacity, 0, 1, base.backgroundOpacity),
    accentColor: cleanColor(r.accentColor, base.accentColor),
    fontSize: clampNumber(r.fontSize, 10, 48, base.fontSize),
  };
}

export function coerceVisionConfig(raw: unknown, base: VisionConfig = DEFAULT_VISION): VisionConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<VisionConfig>;
  return {
    fps: Math.round(clampNumber(r.fps, 1, 10, base.fps)),
    scale: clampNumber(r.scale, 0.2, 1, base.scale),
    diffThreshold: clampNumber(r.diffThreshold, 0.002, 0.5, base.diffThreshold),
    maxWidth: Math.round(clampNumber(r.maxWidth, 320, 3840, base.maxWidth)),
    changeOnly: typeof r.changeOnly === 'boolean' ? r.changeOnly : base.changeOnly,
    jpegQuality: Math.round(clampNumber(r.jpegQuality, 30, 95, base.jpegQuality)),
  };
}

/**
 * Merge a partial patch into a base config and force every field into a safe
 * range. This protects the app from bad values typed into settings or found in
 * a hand-edited config file.
 */
export function coerceConfig(patch: unknown, base: AppConfig = DEFAULT_CONFIG): AppConfig {
  const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(p, key);
  const use = <K extends keyof AppConfig>(key: K): AppConfig[K] => (has(key) ? (p[key] as AppConfig[K]) : base[key]);

  const provider = pickEnum(p.provider, PROVIDER_KINDS, base.provider);
  const preset = PROVIDER_PRESETS[provider];
  // When the provider changes and the old URL/model were still the old preset's
  // defaults, move to the new provider's preset instead of keeping OpenAI's URL.
  const basePreset = PROVIDER_PRESETS[base.provider] ?? PROVIDER_PRESETS.custom;
  const providerChanged = provider !== base.provider;
  const fallbackBaseUrl = providerChanged && base.baseUrl === basePreset.baseUrl ? preset.baseUrl : base.baseUrl;
  const fallbackModel = providerChanged && base.model === basePreset.model ? preset.model : base.model;
  const patchBaseUrl = has('baseUrl') && typeof p.baseUrl === 'string' ? p.baseUrl.trim() : '';
  const baseUrlRaw = patchBaseUrl || fallbackBaseUrl;

  return {
    provider,
    baseUrl: (baseUrlRaw || preset.baseUrl).replace(/\/+$/, ''),
    apiKey: typeof use('apiKey') === 'string' ? String(use('apiKey')).trim() : base.apiKey,
    model: cleanText(has('model') ? p.model : fallbackModel, 200, fallbackModel).trim() || preset.model,
    transcribeModel: cleanText(use('transcribeModel'), 200, base.transcribeModel).trim() || base.transcribeModel,
    visionDetail: pickEnum(use('visionDetail'), ['auto', 'low', 'high'] as const, base.visionDetail),
    modelSpeed: pickEnum(use('modelSpeed'), ['default', 'fastest'] as const, base.modelSpeed),
    cursorSpeed: coerceCursorSpeed(use('cursorSpeed'), base.cursorSpeed),
    shortcut: cleanText(use('shortcut'), 80, base.shortcut).trim() || base.shortcut,
    stopShortcut: cleanText(use('stopShortcut'), 80, base.stopShortcut).trim() || base.stopShortcut,
    confirmDelete: typeof use('confirmDelete') === 'boolean' ? Boolean(use('confirmDelete')) : base.confirmDelete,
    confirmSend: typeof use('confirmSend') === 'boolean' ? Boolean(use('confirmSend')) : base.confirmSend,
    confirmPayment: typeof use('confirmPayment') === 'boolean' ? Boolean(use('confirmPayment')) : base.confirmPayment,
    confirmShell: typeof use('confirmShell') === 'boolean' ? Boolean(use('confirmShell')) : base.confirmShell,
    confirmModelRequest:
      typeof use('confirmModelRequest') === 'boolean' ? Boolean(use('confirmModelRequest')) : base.confirmModelRequest,
    reviewMs: Math.round(clampNumber(use('reviewMs'), 0, 30000, base.reviewMs)),
    customInstructions: cleanText(use('customInstructions'), 8000, base.customInstructions),
    budgetUsd: clampNumber(use('budgetUsd'), 0, 100000, base.budgetUsd),
    inputPricePerM: clampNumber(use('inputPricePerM'), 0, 10000, base.inputPricePerM),
    outputPricePerM: clampNumber(use('outputPricePerM'), 0, 10000, base.outputPricePerM),
    overlay: coerceOverlayStyle(use('overlay'), base.overlay),
    panelOpacity: clampNumber(use('panelOpacity'), 0.3, 1, base.panelOpacity),
    saveTranscript: typeof use('saveTranscript') === 'boolean' ? Boolean(use('saveTranscript')) : base.saveTranscript,
    saveFrames: typeof use('saveFrames') === 'boolean' ? Boolean(use('saveFrames')) : base.saveFrames,
    vision: coerceVisionConfig(use('vision'), base.vision),
    speakReplies: typeof use('speakReplies') === 'boolean' ? Boolean(use('speakReplies')) : base.speakReplies,
    theme: pickEnum(use('theme'), ['system', 'light', 'dark'] as const satisfies readonly ThemeMode[], base.theme),
    saveAuditLog: typeof use('saveAuditLog') === 'boolean' ? Boolean(use('saveAuditLog')) : base.saveAuditLog,
  };
}
