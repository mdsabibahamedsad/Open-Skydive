import fs from 'node:fs';
import path from 'node:path';
import type { AuditEntry, AuditLevel } from '../shared/types';

const MAX_IN_MEMORY_ENTRIES = 200;

/**
 * Redacts API keys, bearer tokens, and common secret assignments from log text.
 */
export function redactSecrets(input: string): string {
  return String(input || '')
    .replace(/\b(sk-[a-zA-Z0-9_-]{8,})\b/g, 'sk-[REDACTED]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/\b(OPENAI_API_KEY|API_KEY|SECRET|TOKEN)\s*=\s*([^\s'"]+)/gi, '$1=[REDACTED]');
}

export class AuditLogger {
  private readonly filePath: string;
  private entries: AuditEntry[] = [];
  private persistEnabled: boolean;

  constructor(dataDir: string, persistEnabled = false) {
    this.filePath = path.join(dataDir, 'audit.log.jsonl');
    this.persistEnabled = persistEnabled;
  }

  setPersist(enabled: boolean): void {
    this.persistEnabled = enabled;
  }

  record(level: AuditLevel, category: string, message: string, sessionId?: string | null): AuditEntry {
    const entry: AuditEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      time: Date.now(),
      level,
      category,
      message: redactSecrets(message).slice(0, 600),
      sessionId: sessionId ?? null,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_IN_MEMORY_ENTRIES) {
      this.entries = this.entries.slice(-MAX_IN_MEMORY_ENTRIES);
    }
    if (this.persistEnabled) {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
      } catch {
        // Audit persistence must never crash the runtime.
      }
    }
    return entry;
  }

  list(): AuditEntry[] {
    return [...this.entries].reverse();
  }

  clear(): void {
    this.entries = [];
    try {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
    } catch {
      // Ignore cleanup errors.
    }
  }
}
