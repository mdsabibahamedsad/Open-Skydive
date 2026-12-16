import { execFile } from 'node:child_process';
import os from 'node:os';
import type { HardwareProfile, LocalDownloadProgress, LocalModelRecommendation, LocalSetupStatus } from '../shared/types';

export const DEFAULT_OLLAMA_BASE = 'http://127.0.0.1:11434';

function roundGb(bytes: number): number {
  return Math.round((bytes / 1024 ** 3) * 10) / 10;
}

/**
 * Pick a vision model that fits the computer, balancing size and speed.
 * Unified-memory machines (Apple Silicon) report only total RAM, so RAM is
 * the main signal; a large dedicated GPU can raise the tier.
 */
export function recommendLocalModel(profile: Pick<HardwareProfile, 'totalRamGb' | 'vramGb'>): LocalModelRecommendation {
  const ram = profile.totalRamGb;
  const vram = profile.vramGb ?? 0;
  if (ram >= 32 || vram >= 24) {
    return {
      provider: 'ollama',
      model: 'qwen2.5vl:32b',
      label: 'Qwen2.5-VL 32B',
      sizeGb: 20.5,
      minRamGb: 32,
      reason: 'Your computer has enough memory for the largest and most accurate vision model.',
    };
  }
  if (ram >= 16 || vram >= 12) {
    return {
      provider: 'ollama',
      model: 'gemma3:12b',
      label: 'Gemma 3 12B',
      sizeGb: 8.1,
      minRamGb: 16,
      reason: 'Good accuracy with fast replies on 16 GB or more.',
    };
  }
  if (ram >= 12) {
    return {
      provider: 'ollama',
      model: 'qwen2.5vl:7b',
      label: 'Qwen2.5-VL 7B',
      sizeGb: 6.0,
      minRamGb: 12,
      reason: 'A balanced vision model that runs well on most modern laptops.',
    };
  }
  return {
    provider: 'ollama',
    model: 'qwen2.5vl:3b',
    label: 'Qwen2.5-VL 3B',
    sizeGb: 3.2,
    minRamGb: 8,
    reason: 'Small and fast; works on computers with 8 GB of memory or less.',
  };
}

function probeGpu(): Promise<{ gpuName?: string; vramGb?: number }> {
  return new Promise((resolve) => {
    execFile(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 1500, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve({});
        const line = stdout.split(/\r?\n/).find((l) => l.trim());
        if (!line) return resolve({});
        const [name, mem] = line.split(',').map((s) => s.trim());
        const mib = Number(mem);
        resolve({ gpuName: name || undefined, vramGb: Number.isFinite(mib) ? Math.round(mib / 1024) : undefined });
      },
    );
  });
}

export async function detectHardware(): Promise<HardwareProfile> {
  const cpus = os.cpus();
  const gpu = await probeGpu();
  return {
    platform: process.platform,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cores: cpus.length,
    totalRamGb: roundGb(os.totalmem()),
    ...gpu,
  };
}

/** Base URL of the local Ollama server (Ollama's own API, without /v1). */
export function ollamaBaseUrl(configuredChatBase: string): string {
  const base = (configuredChatBase || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/v1$/i.test(base)) return base.replace(/\/v1$/i, '');
  return DEFAULT_OLLAMA_BASE;
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function listOllamaModels(base: string): Promise<{ running: boolean; models: string[] }> {
  try {
    const res = await fetchWithTimeout(`${base}/api/tags`, {}, 1500);
    if (!res.ok) return { running: false, models: [] };
    const json = (await res.json()) as { models?: { name?: string }[] };
    const models = (json.models ?? []).map((m) => String(m.name ?? '')).filter(Boolean);
    return { running: true, models };
  } catch {
    return { running: false, models: [] };
  }
}

export function isModelInstalled(model: string, installed: string[]): boolean {
  const norm = (s: string): string => (s.includes(':') ? s : `${s}:latest`).toLowerCase();
  return installed.some((m) => norm(m) === norm(model));
}

export async function getLocalSetup(configuredChatBase: string): Promise<LocalSetupStatus> {
  const [hardware, ollama] = await Promise.all([detectHardware(), listOllamaModels(ollamaBaseUrl(configuredChatBase))]);
  return {
    hardware,
    recommendation: recommendLocalModel(hardware),
    ollamaRunning: ollama.running,
    installed: ollama.models,
  };
}

/**
 * Download a model through the local Ollama server and report NDJSON progress.
 * Ollama must be running; no CLI call is needed.
 */
export async function pullOllamaModel(
  model: string,
  configuredChatBase: string,
  onProgress: (progress: LocalDownloadProgress) => void,
): Promise<void> {
  const base = ollamaBaseUrl(configuredChatBase);
  const res = await fetchWithTimeout(`${base}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: true }),
  }, 15000);
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`Ollama could not start the download (${res.status}). ${text.slice(0, 200)}`.trim());
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let obj: { status?: string; total?: number; completed?: number; error?: string };
    try {
      obj = JSON.parse(trimmed) as typeof obj;
    } catch {
      return;
    }
    if (obj.error) throw new Error(obj.error);
    const total = typeof obj.total === 'number' && obj.total > 0 ? obj.total : undefined;
    const completed = typeof obj.completed === 'number' ? obj.completed : undefined;
    const percent = total !== undefined && completed !== undefined ? Math.round((completed / total) * 100) : undefined;
    onProgress({
      model,
      status: obj.status || 'downloading',
      completed,
      total,
      percent,
      done: obj.status === 'success',
    });
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) handleLine(line);
  }
  if (buffer.trim()) handleLine(buffer);
  onProgress({ model, status: 'success', percent: 100, done: true });
}
