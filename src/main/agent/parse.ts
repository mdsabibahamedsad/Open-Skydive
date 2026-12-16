export interface AgentAction {
  type: string;
  [key: string]: unknown;
}

export interface ParsedReply {
  say?: string;
  actions: AgentAction[];
}

/** Canonical tool names and accepted aliases. */
export const ACTION_ALIASES: Record<string, string> = {
  move: 'move',
  move_cursor: 'move',
  click: 'click',
  double_click: 'click',
  right_click: 'click',
  drag: 'drag',
  type: 'type',
  type_text: 'type',
  key: 'key',
  press_key: 'key',
  scroll: 'scroll',
  wait: 'wait',
  draw: 'draw',
  draw_annotation: 'draw',
  guide: 'guide',
  respond: 'respond',
  speak_or_display: 'respond',
  say: 'say',
  style: 'style',
  clear: 'clear',
  confirm: 'confirm',
  request_confirmation: 'confirm',
  done: 'done',
  finish: 'done',
};

export const CANONICAL_ACTIONS = [
  'move_cursor',
  'click',
  'double_click',
  'right_click',
  'drag',
  'type_text',
  'press_key',
  'scroll',
  'wait',
  'draw_annotation',
  'guide',
  'speak_or_display',
  'style',
  'clear',
  'request_confirmation',
  'finish',
] as const;

function finite(value: unknown): boolean {
  return value != null && value !== '' && Number.isFinite(Number(value));
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function keysText(raw: Record<string, unknown>): string {
  const value = raw.keys ?? raw.key ?? raw.text;
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean).join('+');
  return text(value);
}

function normalizeShapes(raw: Record<string, unknown>): Record<string, unknown>[] {
  if (Array.isArray(raw.shapes)) {
    return raw.shapes.filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && !Array.isArray(s));
  }
  const single = raw.annotation && typeof raw.annotation === 'object' ? (raw.annotation as Record<string, unknown>) : raw;
  if (typeof single.shape === 'string') {
    return [{ ...single, shape: single.shape, x: single.x, y: single.y }];
  }
  return [];
}

/**
 * Validate and normalize one action object. Known tool names are mapped to
 * their canonical name (for example `move_cursor` -> `move`,
 * `press_key` -> `key`, `finish` -> `done`). Canonical actions with missing or
 * bad required fields return null so the agent never runs a half-valid action.
 * Unknown action types stay as-is; the agent logs them as unknown.
 */
export function normalizeAction(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const original = text(source.type).toLowerCase();
  if (!original) return null;
  const canonical = ACTION_ALIASES[original];
  if (!canonical) return { ...source, type: original };

  switch (canonical) {
    case 'move': {
      if (!finite(source.x) || !finite(source.y)) return null;
      return { type: 'move', x: Number(source.x), y: Number(source.y), ...(finite(source.ms) ? { ms: Number(source.ms) } : {}) };
    }
    case 'click': {
      if (!finite(source.x) || !finite(source.y)) return null;
      const right = source.button === 'right' || original === 'right_click';
      const count = original === 'double_click' || Number(source.count) === 2 ? 2 : 1;
      return {
        type: 'click',
        x: Number(source.x),
        y: Number(source.y),
        button: right ? 'right' : 'left',
        count,
        ...(finite(source.ms) ? { ms: Number(source.ms) } : {}),
      };
    }
    case 'drag': {
      if (!finite(source.x) || !finite(source.y) || !finite(source.x2) || !finite(source.y2)) return null;
      return { type: 'drag', x: Number(source.x), y: Number(source.y), x2: Number(source.x2), y2: Number(source.y2) };
    }
    case 'scroll': {
      const dy = source.dy ?? source.amount;
      if (!finite(dy)) return null;
      return { type: 'scroll', dy: Number(dy) };
    }
    case 'type': {
      const body = text(source.text) || text(source.value) || text(source.content);
      if (!body) return null;
      return { type: 'type', text: body };
    }
    case 'key': {
      const keys = keysText(source);
      if (!keys) return null;
      return { type: 'key', keys };
    }
    case 'wait': {
      const ms = source.ms;
      return { type: 'wait', ...(finite(ms) ? { ms: Number(ms) } : {}) };
    }
    case 'draw': {
      const shapes = normalizeShapes(source);
      if (!shapes.length) return null;
      return { type: 'draw', shapes, ...(source.ttlMs != null && finite(source.ttlMs) ? { ttlMs: Number(source.ttlMs) } : {}) };
    }
    case 'respond': {
      const body = text(source.text) || text(source.message) || text(source.display) || text(source.say);
      if (!body) return null;
      const ttlMs = source.ttlMs ?? source.ttl;
      return { type: 'respond', text: body, ...(finite(ttlMs) ? { ttlMs: Number(ttlMs) } : {}) };
    }
    case 'say': {
      const body = text(source.text) || text(source.message);
      return body ? { type: 'say', text: body } : null;
    }
    case 'confirm': {
      const message = text(source.message) || text(source.text) || text(source.reason);
      const category = text(source.category).toLowerCase();
      const out: Record<string, unknown> = { type: 'confirm' };
      if (message) out.message = message;
      if (category) out.category = category;
      if (finite(source.ms)) out.ms = Number(source.ms);
      if (finite(source.x)) out.x = Number(source.x);
      if (finite(source.y)) out.y = Number(source.y);
      return out as AgentAction;
    }
    case 'done': {
      const summary = text(source.summary) || text(source.text) || text(source.message);
      return { type: 'done', ...(summary ? { summary } : {}) };
    }
    case 'guide': {
      const source2 = source.guide && typeof source.guide === 'object' ? (source.guide as Record<string, unknown>) : source;
      const steps = Array.isArray(source2.steps) ? source2.steps : [];
      if (!steps.length) return null;
      return { type: 'guide', ...source2 };
    }
    case 'style':
    case 'clear':
      return { ...source, type: canonical };
    default:
      return { ...source, type: canonical };
  }
}

function normalize(value: unknown): ParsedReply | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  const actions: AgentAction[] = [];
  if (Array.isArray(obj.actions)) {
    for (const raw of obj.actions) {
      const action = normalizeAction(raw);
      if (action) actions.push(action);
    }
  }
  const say = typeof obj.say === 'string' ? obj.say.trim() : undefined;
  return { say: say || undefined, actions };
}

/**
 * Parse the model reply. The prompt asks for one JSON object, but smaller local
 * models often wrap it in code fences or add a sentence before it, so accept
 * those too.
 */
export function parseJsonReply(text: string | null | undefined): ParsedReply | null {
  if (!text) return null;
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

  try {
    const direct = normalize(JSON.parse(t));
    if (direct) return direct;
  } catch {
    // Try the embedded object below.
  }

  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return normalize(JSON.parse(t.slice(start, end + 1)));
    } catch {
      return null;
    }
  }
  return null;
}
