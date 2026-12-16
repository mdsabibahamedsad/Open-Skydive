import fs from 'node:fs';
import path from 'node:path';
import { coerceConfig, DEFAULT_CONFIG } from '../shared/defaults';
import type { AppConfig, PublicConfig } from '../shared/types';

const MASK = '••••••••';

/**
 * Reads and writes config.json in the app data folder. Environment variables
 * OPENAI_API_KEY and OPENAI_BASE_URL provide fallback values for the OpenAI
 * provider and are never written back to disk.
 */
export class ConfigStore {
  private readonly file: string;
  private readonly env: NodeJS.ProcessEnv;

  constructor(private readonly dir: string, env: NodeJS.ProcessEnv = process.env) {
    this.file = path.join(dir, 'config.json');
    this.env = env;
  }

  private readRaw(): Record<string, unknown> {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private fromDisk(): AppConfig {
    return coerceConfig(this.readRaw(), DEFAULT_CONFIG);
  }

  /** Effective config, including environment fallbacks. */
  get(): AppConfig {
    const cfg = this.fromDisk();
    if (cfg.provider === 'openai') {
      if (!cfg.apiKey && this.env.OPENAI_API_KEY) cfg.apiKey = this.env.OPENAI_API_KEY.trim();
      if (this.env.OPENAI_BASE_URL) cfg.baseUrl = this.env.OPENAI_BASE_URL.trim().replace(/\/+$/, '');
    }
    return cfg;
  }

  /**
   * Merge a patch into the config on disk and return the saved config. The
   * masked key placeholder from the settings form is ignored, so the saved key
   * stays in place unless a new key or an empty string is sent.
   */
  save(patch: unknown): AppConfig {
    const p = patch && typeof patch === 'object' ? { ...(patch as Record<string, unknown>) } : {};
    if (typeof p.apiKey === 'string' && /^[•*]+$/.test(p.apiKey.trim())) delete p.apiKey;
    const disk = this.fromDisk();
    const next = coerceConfig(p, disk);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8');
    return this.get();
  }

  /** Config safe to send to a renderer: the API key itself is masked. */
  publicConfig(): PublicConfig {
    const cfg = this.get();
    return { ...cfg, apiKey: cfg.apiKey ? MASK : '', hasApiKey: Boolean(cfg.apiKey) };
  }
}
