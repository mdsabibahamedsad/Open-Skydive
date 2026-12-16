import type {
  AgentEvent,
  AppConfig,
  Frame,
  Guide,
  GuideStep,
  OverlayStyle,
  CursorSpeed,
  RiskCategory,
  SessionState,
  Shape,
  ShapeKind,
} from '../../shared/types';
import type { FrameStream, DisplayInfo } from '../vision/frameStream';
import type { ChatMessage, ModelProvider, TokenUsage } from '../models/types';
import type { InputExecutor } from '../platform/input/types';
import { buildSystemPrompt } from './prompt';
import { parseJsonReply, type AgentAction } from './parse';
import { SessionStateMachine } from './state';
import {
  assessConfirmAction,
  classifyIntent,
  classifyKeys,
  riskMessage,
  shouldReviewRisk,
  type RiskAssessment,
} from './risk';

export const CURSOR_MOVE_MS = { slow: 900, default: 420, fastest: 140 } as const;

/** Cursor travel time in milliseconds for a move, click, or drag. */
export function resolveMoveMs(cursorSpeed: CursorSpeed, requestedMs?: unknown): number {
  const wanted = Number(requestedMs);
  if (Number.isFinite(wanted) && wanted > 0) return wanted;
  return CURSOR_MOVE_MS[cursorSpeed] ?? CURSOR_MOVE_MS.default;
}
export const MAX_HISTORY_MESSAGES = 40;
const SHAPE_KINDS: ShapeKind[] = ['circle', 'rect', 'arrow', 'text'];
const GUIDE_LIMIT = 20;

export interface ReviewGateOptions {
  category?: RiskCategory;
  message: string;
  ms: number;
  x: number;
  y: number;
}

export interface AgentDeps {
  getConfig: () => AppConfig;
  getProvider: () => ModelProvider;
  frames: Pick<FrameStream, 'waitForFrame' | 'latest' | 'stats'>;
  input: InputExecutor;
  emit: (event: AgentEvent) => void;
  /** Timed review gate. `x` and `y` are normalized 0..1000 on the screen. */
  requestReview: (options: ReviewGateOptions) => Promise<boolean>;
  /** Called after every model reply that reports token usage. Return false to stop the task. */
  onUsage: (usage: TokenUsage | null) => Promise<boolean> | boolean;
  getDisplay: () => DisplayInfo;
  getCursor: () => { x: number; y: number };
  sleep?: (ms: number) => Promise<void>;
  /** Opt-in debug hook. Only called when config.saveFrames is true. */
  saveFrame?: (frame: Frame) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function truncate(text: string, max: number): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Modular agent loop with event streaming.
 *
 * Pull model: every turn waits for the next delivered frame from the
 * continuous FrameStream, sends the recent conversation plus that frame to the
 * model, then runs the returned actions. Because frames keep arriving while
 * actions run, the next turn sees the updated screen without an extra wait.
 */
export class AgentSession {
  private readonly deps: AgentDeps;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly machine = new SessionStateMachine();

  private stopped = false;
  private paused = false;
  private pauseReason: string | null = null;
  private pausePromise: Promise<void> | null = null;
  private releasePause: (() => void) | null = null;
  private takeoverTimer: ReturnType<typeof setInterval> | null = null;
  private takeoverBase: { x: number; y: number } | null = null;
  private takeoverSince = 0;
  private abort: AbortController | null = null;

  private history: ChatMessage[] = [];
  private pendingInstructions: string[] = [];
  private lastCursor: { x: number; y: number } | null = null;
  private lastSeq = 0;
  private typedSinceEnter = false;

  constructor(deps: AgentDeps) {
    this.deps = deps;
    this.sleep = deps.sleep ?? defaultSleep;
  }

  /* ------------------------------------------------------------------ */
  /* Control                                                             */
  /* ------------------------------------------------------------------ */

  addInstruction(text: string): void {
    const clean = String(text || '').trim();
    if (!clean) return;
    this.pendingInstructions.push(clean);
    this.deps.emit({ type: 'user', text: clean });
    if (this.paused && (this.pauseReason === 'takeover' || this.pauseReason === 'cancelled' || this.pauseReason === 'error')) {
      this.resume();
    }
  }

  pause(reason: string, text: string): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.paused) return this.pausePromise ?? Promise.resolve();
    this.paused = true;
    this.pauseReason = reason;
    this.deps.emit({ type: 'status', state: 'paused', text, reason });
    this.pausePromise = new Promise<void>((resolve) => {
      this.releasePause = resolve;
    });
    if (reason === 'takeover') this.startTakeoverWatch();
    return this.pausePromise;
  }

  resume(): void {
    if (!this.paused) return;
    this.clearTakeoverWatch();
    this.paused = false;
    this.pauseReason = null;
    this.lastCursor = this.deps.getCursor();
    const release = this.releasePause;
    this.releasePause = null;
    this.pausePromise = null;
    if (release) release();
    if (!this.stopped) this.deps.emit({ type: 'status', state: 'working', text: 'Back to work…' });
  }

  stop(): void {
    this.stopped = true;
    // A completed task keeps its completed state; any other stop aborts it.
    if (!this.machine.isTerminal) this.setState('aborted');
    this.clearTakeoverWatch();
    if (this.abort) {
      try {
        this.abort.abort();
      } catch {
        // ignore
      }
    }
    const release = this.releasePause;
    this.releasePause = null;
    this.pausePromise = null;
    this.paused = false;
    if (release) release();
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get pauseReasonName(): string | null {
    return this.pauseReason;
  }

  /** Current session lifecycle state (idle, listening, observing, acting, ...). */
  get state(): SessionState {
    return this.machine.state;
  }

  private setState(next: SessionState): void {
    if (this.machine.state === next || !this.machine.can(next)) return;
    const current = this.machine.transition(next);
    this.deps.emit({ type: 'state', state: current });
  }

  private async waitWhilePaused(): Promise<void> {
    while (this.paused && !this.stopped) {
      const p = this.pausePromise;
      if (p) await p;
    }
  }

  private startTakeoverWatch(): void {
    this.clearTakeoverWatch();
    this.takeoverBase = this.deps.getCursor();
    this.takeoverSince = Date.now();
    this.takeoverTimer = setInterval(() => {
      if (this.stopped || !this.paused || this.pauseReason !== 'takeover') return;
      const cur = this.deps.getCursor();
      const base = this.takeoverBase ?? cur;
      const moved = Math.abs(cur.x - base.x) > 3 || Math.abs(cur.y - base.y) > 3;
      if (moved) {
        this.takeoverBase = cur;
        this.takeoverSince = Date.now();
      } else if (Date.now() - this.takeoverSince > 900) {
        this.resume();
      }
    }, 150);
    // Do not keep the process alive because of this timer (tests and shutdown).
    if (typeof this.takeoverTimer === 'object' && this.takeoverTimer && 'unref' in this.takeoverTimer) {
      (this.takeoverTimer as NodeJS.Timeout).unref();
    }
  }

  private clearTakeoverWatch(): void {
    if (this.takeoverTimer) {
      clearInterval(this.takeoverTimer);
      this.takeoverTimer = null;
    }
  }

  private detectTakeover(): boolean {
    const cur = this.deps.getCursor();
    if (!this.lastCursor) {
      this.lastCursor = cur;
      return false;
    }
    const moved = Math.hypot(cur.x - this.lastCursor.x, cur.y - this.lastCursor.y) > 10;
    return moved;
  }

  /* ------------------------------------------------------------------ */
  /* Main loop                                                           */
  /* ------------------------------------------------------------------ */

  async run(goal: string): Promise<void> {
    if (this.stopped) return;
    const cfg = this.deps.getConfig();
    const display = this.deps.getDisplay();
    this.lastCursor = this.deps.getCursor();
    this.lastSeq = 0;
    this.typedSinceEnter = false;
    this.history = [
      { role: 'system', content: buildSystemPrompt({ config: cfg, display, vision: cfg.vision }) },
      { role: 'user', content: goal },
    ];

    // Start a new lifecycle: any finished session returns to idle first.
    if (this.machine.isTerminal) this.machine.transition('idle');
    this.setState('listening');
    this.setState('observing');

    let step = 0;
    while (!this.stopped) {
      await this.waitWhilePaused();
      if (this.stopped) break;

      const frame = await this.deps.frames.waitForFrame({ afterSeq: this.lastSeq, timeoutMs: 2000 });
      if (this.stopped) break;
      if (!frame) continue;
      this.lastSeq = frame.seq;
      this.setState('observing');

      if (this.detectTakeover()) {
        await this.pause('takeover', 'Paused — you have control. Stop moving the mouse to let me continue.');
        continue;
      }

      const steering = this.drainInstructions();
      const cfgNow = this.deps.getConfig();
      const info = this.deps.getDisplay();
      step += 1;

      const header =
        `Live frame ${frame.seq} captured at ${new Date(frame.capturedAt).toLocaleTimeString()} (${frame.width}x${frame.height}). ` +
        `Step ${step}. Screen ${info.bounds.width}x${info.bounds.height}. ` +
        (steering ? `New user instruction: ${steering}. The newest instruction wins. ` : '') +
        'Reply with the next JSON object.';

      const turn: ChatMessage = {
        role: 'user',
        content: [
          { type: 'text', text: header },
          { type: 'image_url', image_url: { url: frame.dataUrl, detail: cfgNow.visionDetail } },
        ],
      };

      this.deps.emit({ type: 'status', state: 'thinking', text: 'Watching your screen…' });
      this.abort = new AbortController();
      let reply;
      try {
        reply = await this.deps.getProvider().chat({
          model: cfgNow.model,
          messages: this.buildMessages(turn),
          signal: this.abort.signal,
        });
      } catch (err) {
        if (this.stopped) break;
        const message = err instanceof Error ? err.message : String(err);
        this.deps.emit({ type: 'log', text: 'Model error: ' + message, level: 'error' });
        await this.pause('error', 'Model error. Fix settings, then press Resume to retry.');
        continue;
      }
      if (this.stopped) break;

      if (cfgNow.saveFrames && this.deps.saveFrame) this.deps.saveFrame(frame);

      if (reply.usage) {
        const keepGoing = await this.deps.onUsage(reply.usage);
        if (keepGoing === false) {
          this.setState('completed');
          this.deps.emit({ type: 'done', summary: 'Stopped at the usage review.' });
          return;
        }
        if (this.stopped) break;
      }

      const parsed = parseJsonReply(reply.content);
      if (!parsed) {
        this.history.push({ role: 'assistant', content: String(reply.content || '{}').slice(0, 2000) });
        this.history.push({
          role: 'user',
          content: 'Your last reply was not valid JSON. Reply with one JSON object only. No code fences, no extra text.',
        });
        this.deps.emit({ type: 'log', text: 'Model reply was not valid JSON. Asking again.', level: 'error' });
        continue;
      }

      this.history.push({ role: 'assistant', content: JSON.stringify({ say: parsed.say, actions: parsed.actions }) });
      if (parsed.say) this.deps.emit({ type: 'say', text: parsed.say, showOverlay: true });
      this.deps.emit({ type: 'status', state: 'working', text: parsed.say || 'Working…' });

      this.setState('acting');
      const finished = await this.executeActions(parsed.actions);
      if (finished) this.setState('completed');
      if (finished || this.stopped) break;

      // Small settle pause so the UI can repaint before the next comparison.
      await this.sleep(this.deps.getConfig().modelSpeed === 'fastest' ? 60 : 200);
    }
  }

  private drainInstructions(): string {
    if (!this.pendingInstructions.length) return '';
    const list = this.pendingInstructions.splice(0);
    return list.join(' | ');
  }

  private buildMessages(turn: ChatMessage): ChatMessage[] {
    const system = this.history[0];
    const rest = this.history.slice(1);
    const trimmed = rest.length > MAX_HISTORY_MESSAGES ? rest.slice(rest.length - MAX_HISTORY_MESSAGES) : rest;
    return [system, ...trimmed, turn];
  }

  /* ------------------------------------------------------------------ */
  /* Action execution                                                    */
  /* ------------------------------------------------------------------ */

  private async executeActions(actions: AgentAction[]): Promise<boolean> {
    for (const raw of actions) {
      if (this.stopped) return false;
      if (!raw || typeof raw !== 'object') continue;
      const type = String(raw.type || '');

      switch (type) {
        case 'say': {
          if (typeof raw.text === 'string' && raw.text.trim()) {
            this.deps.emit({ type: 'say', text: raw.text.trim(), showOverlay: true });
          }
          continue;
        }
        case 'respond': {
          if (typeof raw.text === 'string' && raw.text.trim()) {
            const ttlMs = Math.round(clamp(Number(raw.ttlMs) || 6000, 1500, 30000));
            this.deps.emit({ type: 'response', text: raw.text.trim(), ttlMs });
          }
          continue;
        }
        case 'done': {
          const summary = typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : 'Task finished.';
          this.deps.emit({ type: 'done', summary });
          return true;
        }
        case 'draw': {
          const shapes = sanitizeShapes(raw.shapes);
          if (shapes.length) {
            const ttlMs = raw.ttlMs != null ? Math.round(clamp(Number(raw.ttlMs) || 60000, 2000, 120000)) : undefined;
            this.deps.emit({ type: 'annotations', shapes, ttlMs });
          }
          continue;
        }
        case 'clear': {
          this.deps.emit({ type: 'clear-annotations' });
          continue;
        }
        case 'style': {
          const style = sanitizeStyle(raw);
          if (Object.keys(style).length) this.deps.emit({ type: 'style', style });
          continue;
        }
        case 'guide': {
          const guide = sanitizeGuide(raw);
          if (guide) this.deps.emit({ type: 'guide', guide });
          continue;
        }
        case 'wait': {
          await this.sleep(clamp(Number(raw.ms) || 500, 50, 5000));
          continue;
        }
        case 'confirm': {
          const assessment = assessConfirmAction(raw);
          const message = typeof raw.message === 'string' && raw.message.trim() ? raw.message.trim() : riskMessage(assessment.category);
          const ok = await this.gate(assessment, {
            message,
            ms: raw.ms != null ? Number(raw.ms) : undefined,
            x: typeof raw.x === 'number' ? raw.x : undefined,
            y: typeof raw.y === 'number' ? raw.y : undefined,
          });
          if (!ok) {
            await this.cancelByUser();
            return false;
          }
          continue;
        }
        default:
          break;
      }

      // Physical actions: wait for pause/takeover, then run on the platform input backend.
      await this.waitWhilePaused();
      if (this.stopped) return false;
      if (this.detectTakeover()) {
        await this.pause('takeover', 'Paused — you have control. Stop moving the mouse to let me continue.');
        await this.waitWhilePaused();
        if (this.stopped) return false;
      }

      let ok = true;
      try {
        ok = await this.executePhysical(raw, type);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.deps.emit({ type: 'log', text: `Action ${type} failed: ${message}`, level: 'error' });
        this.deps.emit({ type: 'action', action: type, phase: 'error', detail: message });
        this.history.push({
          role: 'user',
          content: `Action ${JSON.stringify(raw)} failed: ${message}. Try another way.`,
        });
      }
      if (this.stopped) return false;
      if (!ok) {
        await this.cancelByUser();
        return false;
      }
    }
    return false;
  }

  private async cancelByUser(): Promise<void> {
    this.deps.emit({ type: 'log', text: 'Action cancelled at the review.' });
    // Back to waiting for the user's direction.
    this.setState('listening');
    await this.pause('cancelled', 'Cancelled. Tell me what to do instead, or press Resume to continue.');
  }

  /** Run the timed review gate when the category is enabled in settings. */
  private async gate(
    assessment: RiskAssessment,
    options: { message?: string; ms?: number; x?: number; y?: number }
  ): Promise<boolean> {
    const cfg = this.deps.getConfig();
    if (!shouldReviewRisk(assessment, cfg)) return true;

    const display = this.deps.getDisplay();
    let x = options.x;
    let y = options.y;
    if (x == null || y == null) {
      const cur = this.deps.getCursor();
      x = ((cur.x - display.bounds.x) / Math.max(1, display.bounds.width)) * 1000;
      y = ((cur.y - display.bounds.y) / Math.max(1, display.bounds.height)) * 1000;
    }
    const ms = options.ms != null && Number.isFinite(options.ms) ? clamp(Math.round(options.ms), 0, 30000) : cfg.reviewMs;
    const message = options.message || riskMessage(assessment.category, this.typedSinceEnter);
    const category = assessment.category ?? 'model';

    this.deps.emit({ type: 'action', action: 'confirm', phase: 'start', detail: message });
    this.setState('awaiting_confirmation');
    this.deps.emit({ type: 'status', state: 'paused', text: 'Waiting for your review…', reason: 'review' });
    const ok = await this.deps.requestReview({ category, message, ms, x, y });
    if (!this.stopped) this.setState(ok ? 'acting' : 'listening');
    this.deps.emit({ type: 'action', action: 'confirm', phase: 'done', detail: ok ? 'approved' : 'cancelled' });
    if (!this.stopped) {
      this.deps.emit({ type: 'status', state: 'working', text: ok ? 'Back to work…' : 'Review cancelled…' });
    }
    return ok;
  }

  private async executePhysical(a: AgentAction, type: string): Promise<boolean> {
    const cfg = this.deps.getConfig();
    const display = this.deps.getDisplay();
    const px = (v: unknown): number =>
      Math.round(display.bounds.x + (clamp(Number(v) || 0, 0, 1000) / 1000) * display.bounds.width);
    const py = (v: unknown): number =>
      Math.round(display.bounds.y + (clamp(Number(v) || 0, 0, 1000) / 1000) * display.bounds.height);
    const moveMs = resolveMoveMs(cfg.cursorSpeed, a.ms);

    switch (type) {
      case 'move': {
        const x = px(a.x);
        const y = py(a.y);
        this.deps.emit({ type: 'step', text: `Move cursor to ${Math.round(Number(a.x) || 0)}, ${Math.round(Number(a.y) || 0)}` });
        this.deps.emit({ type: 'action', action: 'move', phase: 'start' });
        await this.deps.input.run({ type: 'move', x, y, ms: moveMs });
        this.lastCursor = { x, y };
        this.deps.emit({ type: 'action', action: 'move', phase: 'done' });
        return true;
      }
      case 'click': {
        const x = px(a.x);
        const y = py(a.y);
        const right = a.button === 'right';
        const count = Number(a.count) === 2 ? 2 : 1;
        this.deps.emit({
          type: 'step',
          text: `${right ? 'Right click' : count === 2 ? 'Double click' : 'Click'} at ${Math.round(Number(a.x) || 0)}, ${Math.round(Number(a.y) || 0)}`,
        });
        this.deps.emit({ type: 'action', action: 'click', phase: 'start' });
        await this.deps.input.run({ type: 'click', x, y, ms: moveMs, right, count });
        this.lastCursor = { x, y };
        this.deps.emit({ type: 'action', action: 'click', phase: 'done' });
        return true;
      }
      case 'drag': {
        const x = px(a.x);
        const y = py(a.y);
        const x2 = px(a.x2);
        const y2 = py(a.y2);
        this.deps.emit({
          type: 'step',
          text: `Drag from ${Math.round(Number(a.x) || 0)}, ${Math.round(Number(a.y) || 0)} to ${Math.round(Number(a.x2) || 0)}, ${Math.round(Number(a.y2) || 0)}`,
        });
        this.deps.emit({ type: 'action', action: 'drag', phase: 'start' });
        await this.deps.input.run({ type: 'drag', x, y, x2, y2, ms: moveMs });
        this.lastCursor = { x: x2, y: y2 };
        this.deps.emit({ type: 'action', action: 'drag', phase: 'done' });
        return true;
      }
      case 'scroll': {
        const dy = clamp(Number(a.dy) || 0, -15, 15);
        if (!dy) return true;
        this.deps.emit({ type: 'step', text: `Scroll ${dy < 0 ? 'up' : 'down'} ${Math.abs(dy)}` });
        this.deps.emit({ type: 'action', action: 'scroll', phase: 'start' });
        await this.deps.input.run({ type: 'scroll', dy });
        this.deps.emit({ type: 'action', action: 'scroll', phase: 'done' });
        return true;
      }
      case 'type': {
        const text = String(a.text ?? '');
        if (!text) return true;
        this.deps.emit({ type: 'step', text: `Type "${truncate(text, 80)}"` });
        this.deps.emit({ type: 'action', action: 'type', phase: 'start' });
        await this.deps.input.run({ type: 'type', text });
        this.typedSinceEnter = true;
        this.deps.emit({ type: 'action', action: 'type', phase: 'done' });
        return true;
      }
      case 'key': {
        const keys = String(a.keys || '').toUpperCase().trim();
        if (!keys) return true;
        const risk = classifyKeys(keys);
        if (!(await this.gate(risk, {}))) return false;
        this.deps.emit({ type: 'step', text: `Press ${keys}` });
        this.deps.emit({ type: 'action', action: 'key', phase: 'start', detail: keys });
        await this.deps.input.run({ type: 'key', keys });
        if (/(^|\+)(ENTER|RETURN)$/.test(keys)) this.typedSinceEnter = false;
        this.deps.emit({ type: 'action', action: 'key', phase: 'done', detail: keys });
        return true;
      }
      default:
        this.deps.emit({ type: 'log', text: `Unknown action: ${type}`, level: 'error' });
        return true;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Sanitizers shared with the controller                               */
/* ------------------------------------------------------------------ */

export function sanitizeShapes(raw: unknown): Shape[] {
  if (!Array.isArray(raw)) return [];
  const shapes: Shape[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const kind = String(s.shape || '').toLowerCase() as ShapeKind;
    if (!SHAPE_KINDS.includes(kind)) continue;
    const x = clamp(Number(s.x) || 0, 0, 1000);
    const y = clamp(Number(s.y) || 0, 0, 1000);
    const shape: Shape = { shape: kind, x, y };
    if (s.x2 != null && Number.isFinite(Number(s.x2))) shape.x2 = clamp(Number(s.x2), 0, 1000);
    if (s.y2 != null && Number.isFinite(Number(s.y2))) shape.y2 = clamp(Number(s.y2), 0, 1000);
    if (typeof s.text === 'string' && s.text.trim()) shape.text = s.text.slice(0, 300);
    if (typeof s.color === 'string' && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(s.color.trim())) shape.color = s.color.trim();
    shapes.push(shape);
    if (shapes.length >= 40) break;
  }
  return shapes;
}

export function sanitizeStyle(raw: Record<string, unknown>): Partial<OverlayStyle> {
  const style: Partial<OverlayStyle> = {};
  const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v.trim());
  const text = raw.textColor ?? raw.text;
  const background = raw.backgroundColor ?? raw.background;
  const accent = raw.accentColor ?? raw.accent;
  const opacity = raw.backgroundOpacity ?? raw.opacity;
  if (isHex(text)) style.textColor = text.trim();
  if (isHex(background)) style.backgroundColor = background.trim();
  if (isHex(accent)) style.accentColor = accent.trim();
  if (opacity != null && Number.isFinite(Number(opacity))) style.backgroundOpacity = clamp(Number(opacity), 0, 1);
  if (raw.fontSize != null && Number.isFinite(Number(raw.fontSize))) style.fontSize = clamp(Number(raw.fontSize), 10, 48);
  return style;
}

export function sanitizeGuide(raw: Record<string, unknown>): Guide | null {
  const source = raw.guide && typeof raw.guide === 'object' ? (raw.guide as Record<string, unknown>) : raw;
  const title = typeof source.title === 'string' && source.title.trim() ? source.title.trim().slice(0, 120) : 'Guide';
  const steps: GuideStep[] = [];
  if (Array.isArray(source.steps)) {
    for (const item of source.steps) {
      if (typeof item === 'string' && item.trim()) {
        steps.push({ text: item.trim().slice(0, 240) });
      } else if (item && typeof item === 'object') {
        const step = item as Record<string, unknown>;
        const text = typeof step.text === 'string' ? step.text.trim().slice(0, 240) : '';
        if (!text) continue;
        const out: GuideStep = { text };
        if (step.x != null && Number.isFinite(Number(step.x))) out.x = clamp(Number(step.x), 0, 1000);
        if (step.y != null && Number.isFinite(Number(step.y))) out.y = clamp(Number(step.y), 0, 1000);
        steps.push(out);
      }
      if (steps.length >= GUIDE_LIMIT) break;
    }
  }
  if (!steps.length) return null;
  return { title, steps };
}

/** Re-exported so the controller and tests share the same intent classifier. */
export { classifyIntent };
