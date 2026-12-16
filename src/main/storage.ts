import fs from 'node:fs';
import path from 'node:path';
import type { ChatMessageRecord, SessionRecord } from '../shared/types';

const MAX_SESSIONS = 100;
const MAX_MESSAGES = 500;

function cleanMessage(raw: unknown): ChatMessageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const role = m.role === 'user' || m.role === 'assistant' || m.role === 'system' ? m.role : 'system';
  if (typeof m.text !== 'string') return null;
  const kinds = ['goal', 'followup', 'say', 'done', 'log', 'error', 'system'];
  const kind = typeof m.kind === 'string' && kinds.includes(m.kind) ? (m.kind as ChatMessageRecord['kind']) : 'system';
  return { role, text: m.text, kind, time: Number(m.time) || Date.now() };
}

function cleanSession(raw: unknown): SessionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== 'string' || !s.id) return null;
  const messages = Array.isArray(s.messages)
    ? s.messages.map(cleanMessage).filter((m): m is ChatMessageRecord => Boolean(m)).slice(-MAX_MESSAGES)
    : [];
  return {
    id: s.id,
    title: typeof s.title === 'string' ? s.title.slice(0, 200) : 'Untitled task',
    createdAt: Number(s.createdAt) || Date.now(),
    updatedAt: Number(s.updatedAt) || Date.now(),
    messages,
  };
}

/** Text transcripts only. Screenshots and audio are never stored here. */
export function loadSessions(dir: string): SessionRecord[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(cleanSession)
      .filter((s): s is SessionRecord => Boolean(s))
      .slice(0, MAX_SESSIONS);
  } catch {
    return [];
  }
}

export function saveSessions(dir: string, sessions: SessionRecord[]): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify(sessions.slice(0, MAX_SESSIONS), null, 2), 'utf8');
  } catch {
    // Keep running if the disk write fails.
  }
}

export { MAX_MESSAGES, MAX_SESSIONS };
