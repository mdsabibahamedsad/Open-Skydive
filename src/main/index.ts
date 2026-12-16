import { app, BrowserWindow, globalShortcut, ipcMain, screen, systemPreferences } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

import { AuditLogger } from './audit';
import { ConfigStore } from './config';
import { loadSessions, saveSessions } from './storage';
import { coerceOverlayStyle, DEFAULT_OVERLAY, PROVIDER_PRESETS } from '../shared/defaults';
import type {
  AgentEvent,
  AgentStatus,
  Annotation,
  AppConfig,
  AppStateSnapshot,
  ChatKind,
  ChatMessageRecord,
  Guide,
  OverlayEvent,
  OverlaySnapshot,
  OverlayStyle,
  PanelEvent,
  ReviewRequest,
  SessionRecord,
  Shape,
  ShellEvent,
  ShellSnapshot,
  UsageSnapshot,
} from '../shared/types';
import { ElectronScreenCapture } from './capture';
import { FrameStream } from './vision/frameStream';
import { AgentSession, type ReviewGateOptions } from './agent/agentLoop';
import { createProvider } from './models/openaiCompatible';
import type { TokenUsage } from './models/types';
import { getLocalSetup, pullOllamaModel } from './localModels';
import { probePlatformCapabilities } from './platform/capabilities';
import { createInput, type InputExecutor } from './platform/input';
import { createEscWatcher, type EscWatcher } from './platform/keywatch';
import { UsageMeter, type UsagePrices } from './usage';

const SMOKE = process.argv.includes('--smoke');
const MAX_ANNOTATIONS = 40;

let shellWin: BrowserWindow | null = null;
let panelWin: BrowserWindow | null = null;
let overlayWin: BrowserWindow | null = null;

let configStore: ConfigStore;
let auditLogger: AuditLogger;
let input: InputExecutor;
let capture: ElectronScreenCapture;
let frameStream: FrameStream;
let escWatcher: EscWatcher;
const usageMeter = new UsageMeter();

let sessions: SessionRecord[] = [];
let currentSessionId: string | null = null;
let agent: AgentSession | null = null;
let activeShortcut: string | null = null;
let activeStopShortcut: string | null = null;
let panelExpanded = false;
let snapTimer: ReturnType<typeof setTimeout> | null = null;
let visionTimer: ReturnType<typeof setInterval> | null = null;
let responseTimer: ReturnType<typeof setTimeout> | null = null;
let lastCaptureErrorAt = 0;
let lastCaptureErrorText = '';
let lastGlobalEscAt = 0;
let quitting = false;

const state: { active: boolean; paused: boolean; status: AgentStatus } = {
  active: false,
  paused: false,
  status: { state: 'idle', text: 'Ready' },
};

let usageSnapshot: UsageSnapshot = { tokensIn: 0, tokensOut: 0, costUsd: 0, percent: 0, budgetUsd: 1 };

interface PendingReview {
  id: number;
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout> | null;
  review: ReviewRequest;
}

let pendingReview: PendingReview | null = null;
let reviewSeq = 0;

const overlayState: OverlaySnapshot = {
  active: false,
  style: { ...coerceOverlayStyle(null) },
  annotations: [],
  guide: null,
  response: null,
  review: null,
};
let annotationSeq = 0;
let responseSeq = 0;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pricesOf(cfg: AppConfig): UsagePrices {
  return { budgetUsd: cfg.budgetUsd, inputPricePerM: cfg.inputPricePerM, outputPricePerM: cfg.outputPricePerM };
}

function send(win: BrowserWindow | null, channel: string, payload: unknown): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
}

function sendShell(event: ShellEvent): void {
  send(shellWin, 'app:event', event);
}

function sendPanel(event: PanelEvent): void {
  send(panelWin, 'panel:event', event);
}

function sendOverlay(event: OverlayEvent): void {
  send(overlayWin, 'overlay:event', event);
}

function snapshotState(): AppStateSnapshot {
  return { active: state.active, paused: state.paused, status: state.status, sessionId: currentSessionId };
}

function overlaySnapshot(): OverlaySnapshot {
  return {
    active: overlayState.active,
    style: { ...overlayState.style },
    annotations: overlayState.annotations.map((a) => ({ ...a, shapes: a.shapes.map((s) => ({ ...s })) })),
    guide: overlayState.guide,
    response: overlayState.response,
    review: overlayState.review,
  };
}

function shellSnapshot(): ShellSnapshot {
  return {
    config: configStore.publicConfig(),
    state: snapshotState(),
    sessions,
    currentSessionId,
    usage: usageSnapshot,
    shortcut: activeShortcut,
    stopShortcut: activeStopShortcut,
    platform: process.platform,
    overlay: overlaySnapshot(),
  };
}

function sendUsage(): void {
  sendShell({ type: 'usage', usage: usageSnapshot });
  sendPanel({ type: 'usage', usage: usageSnapshot });
}

function sendConfig(): void {
  const cfg = configStore.publicConfig();
  sendShell({ type: 'config', config: cfg });
  sendPanel({
    type: 'config',
    config: {
      overlay: cfg.overlay,
      speakReplies: cfg.speakReplies,
      modelSpeed: cfg.modelSpeed,
      cursorSpeed: cfg.cursorSpeed,
      panelOpacity: cfg.panelOpacity,
      theme: cfg.theme,
    },
  });
}

function sendState(): void {
  const snap = snapshotState();
  sendShell({ type: 'state', state: snap });
  sendPanel({ type: 'state', state: snap });
}

function sendStatus(status: AgentStatus): void {
  state.status = status;
  state.paused = status.state === 'paused';
  const snap = snapshotState();
  sendShell({ type: 'status', status, state: snap });
  sendPanel({ type: 'status', status, state: snap });
}

function persistSessions(): void {
  if (configStore.get().saveTranscript) saveSessions(app.getPath('userData'), sessions);
}

function pushSessions(): void {
  sendShell({ type: 'sessions', sessions, currentSessionId });
}

function currentSession(): SessionRecord | null {
  return sessions.find((s) => s.id === currentSessionId) ?? null;
}

function recordMessage(role: ChatMessageRecord['role'], text: string, kind: ChatKind): void {
  const session = currentSession();
  const message: ChatMessageRecord = { role, text: String(text || ''), kind, time: Date.now() };
  if (session) {
    session.messages.push(message);
    session.updatedAt = Date.now();
    persistSessions();
  }
  sendShell({ type: 'message', message, sessionId: currentSessionId });
}

/* ------------------------------------------------------------------ */
/* Windows                                                             */
/* ------------------------------------------------------------------ */

function preloadPath(name: string): string {
  return path.join(__dirname, '../preload', name + '.js');
}

function rendererPath(file: string): string {
  return path.join(__dirname, '../renderer', file);
}

function createShellWindow(): void {
  shellWin = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1000,
    minHeight: 660,
    backgroundColor: '#d7edff',
    title: 'Open Skydive',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath('shell'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  shellWin.loadFile(rendererPath('shell.html'));
  shellWin.on('closed', () => {
    shellWin = null;
  });
}

function panelHeight(): number {
  const base = panelExpanded ? 206 : 78;
  return base + (pendingReview ? 74 : 0);
}

function createPanelWindow(): void {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 720;
  panelWin = new BrowserWindow({
    width,
    height: panelHeight(),
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: workArea.y + 12,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath('panel'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  panelWin.setAlwaysOnTop(true, 'screen-saver');
  panelWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  panelWin.loadFile(rendererPath('panel.html'));
  panelWin.on('moved', () => snapPanelSoon());
  panelWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      panelWin?.hide();
    }
  });
  panelWin.on('closed', () => {
    panelWin = null;
  });
}

function createOverlayWindow(): void {
  const { bounds } = screen.getPrimaryDisplay();
  overlayWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath('overlay'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  overlayWin.loadFile(rendererPath('overlay.html'));
  overlayWin.on('closed', () => {
    overlayWin = null;
  });
  screen.on('display-metrics-changed', layoutOverlay);
  screen.on('display-added', layoutOverlay);
  screen.on('display-removed', layoutOverlay);
}

function layoutOverlay(): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const { bounds } = screen.getPrimaryDisplay();
  overlayWin.setBounds(bounds);
}

function snapPanelSoon(): void {
  if (snapTimer) clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    if (!panelWin || panelWin.isDestroyed()) return;
    const b = panelWin.getBounds();
    const { workArea } = screen.getPrimaryDisplay();
    let x = b.x;
    const y = Math.max(workArea.y + 8, Math.min(b.y, workArea.y + workArea.height - b.height));
    if (b.x <= workArea.x + 36) x = workArea.x + 10;
    else if (b.x + b.width >= workArea.x + workArea.width - 36) x = workArea.x + workArea.width - b.width - 10;
    if (x !== b.x || y !== b.y) panelWin.setBounds({ x, y, width: b.width, height: b.height });
  }, 220);
}

function resizePanel(): void {
  if (!panelWin || panelWin.isDestroyed()) return;
  const b = panelWin.getBounds();
  const height = panelHeight();
  if (b.height !== height) panelWin.setBounds({ x: b.x, y: b.y, width: b.width, height });
}

function setPanelExpanded(expanded: boolean): void {
  panelExpanded = !!expanded;
  resizePanel();
  sendPanel({ type: 'expanded', expanded: panelExpanded });
}

function showPanel(focus: boolean): void {
  if (!panelWin || panelWin.isDestroyed()) return;
  panelWin.showInactive();
  if (focus) panelWin.focus();
  sendPanel({ type: 'shown' });
}

function togglePanel(): void {
  if (!panelWin || panelWin.isDestroyed()) return;
  if (panelWin.isVisible()) panelWin.hide();
  else showPanel(true);
}

function refreshOverlayVisibility(): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const show = state.active;
  overlayState.active = show;
  if (show) {
    if (!overlayWin.isVisible()) overlayWin.showInactive();
  } else if (overlayWin.isVisible()) {
    overlayWin.hide();
  }
  // The overlay uses this to know when its hotspots (remove buttons, review
  // card) may accept the mouse again on a later task.
  sendOverlay({ type: 'visibility', active: show });
}

/* ------------------------------------------------------------------ */
/* Overlay content                                                     */
/* ------------------------------------------------------------------ */

function clearOverlayContent(): void {
  overlayState.annotations = [];
  overlayState.guide = null;
  overlayState.response = null;
  overlayState.review = null;
  if (responseTimer) {
    clearTimeout(responseTimer);
    responseTimer = null;
  }
}

function showResponse(text: string, ttlMs = 6000): void {
  const response = { id: ++responseSeq, text, createdAt: Date.now(), ttlMs };
  overlayState.response = response;
  sendOverlay({ type: 'response', response });
  if (responseTimer) clearTimeout(responseTimer);
  responseTimer = setTimeout(() => {
    responseTimer = null;
    if (overlayState.response && overlayState.response.id === response.id) {
      overlayState.response = null;
      sendOverlay({ type: 'response', response: null });
    }
  }, ttlMs);
}

function addAnnotation(shapes: Shape[], ttlMs: number): void {
  const annotation: Annotation = {
    id: ++annotationSeq,
    shapes,
    createdAt: Date.now(),
    ttlMs,
    accent: overlayState.style.accentColor,
  };
  overlayState.annotations.push(annotation);
  if (overlayState.annotations.length > MAX_ANNOTATIONS) {
    overlayState.annotations.splice(0, overlayState.annotations.length - MAX_ANNOTATIONS);
  }
  sendOverlay({ type: 'annotations-add', annotation });
}

function applyOverlayStyle(patch: Partial<OverlayStyle>): void {
  const next = coerceOverlayStyle({ ...overlayState.style, ...patch }, overlayState.style);
  overlayState.style = next;
  configStore.save({ overlay: next });
  sendOverlay({ type: 'style', style: next });
  sendPanel({ type: 'style', style: next });
  sendConfig();
}

/* ------------------------------------------------------------------ */
/* Review gate                                                         */
/* ------------------------------------------------------------------ */

function reviewTitle(category: ReviewRequest['category'], kind: ReviewRequest['kind']): string {
  if (kind === 'usage') return 'Usage';
  switch (category) {
    case 'delete':
      return 'Delete';
    case 'send':
      return 'Send';
    case 'payment':
      return 'Payment';
    case 'shell':
      return 'Command';
    default:
      return 'Review';
  }
}

interface ReviewOptions {
  message: string;
  ms?: number;
  x?: number;
  y?: number;
  category?: ReviewRequest['category'];
  kind?: ReviewRequest['kind'];
  title?: string;
}

/**
 * Show a timed review card in the overlay and the floating panel. Resolves true
 * when the user approves, when the timer expires, or false on cancel/stop.
 */
function requestReview(options: ReviewOptions): Promise<boolean> {
  if (pendingReview) resolveReview(pendingReview.id, false, true);
  const id = ++reviewSeq;
  const cfg = configStore.get();
  const ms = Math.round(clamp(options.ms != null ? options.ms : cfg.reviewMs, 0, 30000));
  const kind = options.kind ?? 'review';
  const review: ReviewRequest = {
    id,
    message: options.message,
    ms,
    x: Math.round(clamp(options.x != null ? options.x : 500, 0, 1000)),
    y: Math.round(clamp(options.y != null ? options.y : 380, 0, 1000)),
    kind,
    category: options.category,
    title: options.title ?? reviewTitle(options.category, kind),
  };
  return new Promise<boolean>((resolve) => {
    auditLogger?.record('security', 'review:requested', `${kind}:${options.category ?? 'model'} — ${options.message}`, currentSessionId);
    const entry: PendingReview = { id, resolve, timer: null, review };
    pendingReview = entry;
    overlayState.review = review;
    if (ms > 0) {
      entry.timer = setTimeout(() => resolveReview(id, true, false), ms);
    }
    const wasExpanded = panelExpanded;
    if (!wasExpanded) setPanelExpanded(true);
    resizePanel();
    sendPanel({ type: 'review', review });
    sendOverlay({ type: 'review', review });
  });
}

function resolveReview(id: number, ok: boolean, silent = false): void {
  if (!pendingReview || pendingReview.id !== id) return;
  const entry = pendingReview;
  pendingReview = null;
  if (entry.timer) clearTimeout(entry.timer);
  auditLogger?.record('security', 'review:resolved', `${entry.review.title ?? 'Review'} -> ${ok ? 'approved' : 'cancelled'}`, currentSessionId);
  overlayState.review = null;
  sendOverlay({ type: 'review-hide', id });
  sendPanel({ type: 'review', review: null });
  resizePanel();
  if (!silent) refreshOverlayVisibility();
  entry.resolve(!!ok);
}

/* ------------------------------------------------------------------ */
/* Usage                                                               */
/* ------------------------------------------------------------------ */

async function handleUsage(usage: TokenUsage | null): Promise<boolean> {
  const cfg = configStore.get();
  const update = usageMeter.record(usage, pricesOf(cfg));
  usageSnapshot = update.snapshot;
  sendUsage();
  for (const pct of update.notices) {
    sendPanel({ type: 'toast', text: `You've used ${pct}% of your session budget.`, ttl: 20000 });
  }
  if (update.pauseAt) {
    const message =
      update.pauseAt === 50
        ? "You've used 50% of your session budget. Continue?"
        : 'You have reached your session budget. Continue?';
    sendStatus({ state: 'paused', text: 'Waiting for your review…', reason: 'usage' });
    const ok = await requestReview({ message, ms: 0, x: 500, y: 360, kind: 'usage' });
    if (state.active) sendStatus({ state: 'working', text: ok ? 'Back to work…' : 'Budget review declined.' });
    return ok;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Session lifecycle                                                   */
/* ------------------------------------------------------------------ */

function providerNeedsKey(cfg: AppConfig): boolean {
  return (PROVIDER_PRESETS[cfg.provider] || PROVIDER_PRESETS.custom).needsKey;
}

function startTask(goal: string): void {
  const text = String(goal || '').trim();
  if (!text) return;
  if (state.active && agent) {
    handleInstruction(text);
    return;
  }
  const cfg = configStore.get();
  if (providerNeedsKey(cfg) && !cfg.apiKey) {
    const message = 'Add your API key in Settings, or pick a local provider such as Ollama.';
    sendShell({ type: 'error', text: message });
    showPanel(true);
    sendPanel({ type: 'toast', text: message, ttl: 7000 });
    return;
  }

  // Start a fresh session and reset ephemeral state.
  usageMeter.reset();
  usageSnapshot = usageMeter.snapshot(pricesOf(cfg));
  currentSessionId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  sessions.unshift({ id: currentSessionId, title: text.slice(0, 70), createdAt: Date.now(), updatedAt: Date.now(), messages: [] });
  persistSessions();
  pushSessions();
  recordMessage('user', text, 'goal');

  clearOverlayContent();
  overlayState.style = { ...cfg.overlay };
  sendOverlay({ type: 'style', style: overlayState.style });
  sendOverlay({ type: 'annotations-clear' });
  sendOverlay({ type: 'guide', guide: null });
  sendOverlay({ type: 'response', response: null });

  state.active = true;
  state.paused = false;
  state.status = { state: 'thinking', text: 'Starting…' };
  sendState();
  sendStatus(state.status);
  sendUsage();
  showPanel(false);
  refreshOverlayVisibility();

  escWatcher.start(() => stopTask('Stopped by Esc Esc.'));
  frameStream.reset();
  frameStream.start();
  startVisionBroadcast();

  const instance = new AgentSession({
    getConfig: () => configStore.get(),
    getProvider: () => createProvider(configStore.get()),
    frames: frameStream,
    input,
    emit: handleAgentEvent,
    requestReview: (opts: ReviewGateOptions) =>
      requestReview({ message: opts.message, ms: opts.ms, x: opts.x, y: opts.y, category: opts.category, kind: 'review' }),
    onUsage: handleUsage,
    getDisplay: () => capture.getDisplay(),
    getCursor: () => capture.cursorPoint(),
    saveFrame: saveFrameToDisk,
  });
  agent = instance;

  instance
    .run(text)
    .catch((err: unknown) => {
      if (agent !== instance) return;
      const message = err instanceof Error ? err.message : String(err);
      recordMessage('system', 'Task error: ' + message, 'error');
    })
    .finally(() => {
      if (agent === instance) finishSession();
    });
}

function saveFrameToDisk(frame: { dataUrl: string }): void {
  // Opt-in only (config.saveFrames). Writes the latest sent frame, never audio.
  try {
    const dir = path.join(app.getPath('userData'), 'frames');
    fs.mkdirSync(dir, { recursive: true });
    const base64 = frame.dataUrl.split(',')[1] || '';
    if (base64) fs.writeFileSync(path.join(dir, 'latest.jpg'), Buffer.from(base64, 'base64'));
  } catch {
    // Debug output must never break a task.
  }
}

function finishSession(): void {
  if (!state.active && !agent) return;
  stopVisionBroadcast();
  escWatcher.stop();
  frameStream.stop();
  if (pendingReview) resolveReview(pendingReview.id, false, true);
  const running = agent;
  agent = null;
  if (running && !running.isStopped) running.stop();

  state.active = false;
  state.paused = false;
  state.status = { state: 'idle', text: 'Ready' };
  clearOverlayContent();
  overlayState.active = false;
  sendOverlay({ type: 'session-end' });
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(true, { forward: true });
  refreshOverlayVisibility();
  resizePanel();
  sendState();
  sendStatus(state.status);
  persistSessions();
}

function stopTask(reasonText?: string): void {
  if (!state.active && !agent) return;
  if (pendingReview) resolveReview(pendingReview.id, false, true);
  const running = agent;
  if (running) running.stop();
  // Halt any cursor movement or key sequence that is already in flight.
  try {
    input.stop();
  } catch {
    // The input backend restarts on the next action.
  }
  if (reasonText) recordMessage('system', reasonText, 'system');
  finishSession();
}

function pauseTask(): void {
  if (!state.active || !agent || agent.isPaused) return;
  state.paused = true;
  sendState();
  void agent.pause('user', 'Paused. Press Resume to continue.');
}

function resumeTask(): void {
  if (pendingReview) resolveReview(pendingReview.id, true);
  if (!state.active) return;
  if (agent) agent.resume();
  state.paused = false;
  sendState();
}

function handleInstruction(text: string): void {
  const clean = String(text || '').trim();
  if (!clean) return;
  if (pendingReview) {
    if (/^(yes|y|yeah|yep|confirm|continue|approve|approved|ok|okay|go ahead|sure|do it)\b/i.test(clean)) {
      resolveReview(pendingReview.id, true);
      return;
    }
    if (/^(no|n|nope|cancel|dismiss|don'?t|do not|stop|abort)\b/i.test(clean)) {
      resolveReview(pendingReview.id, false);
      return;
    }
    const usageReview = pendingReview.review.kind === 'usage';
    resolveReview(pendingReview.id, usageReview);
    if (state.active && agent) agent.addInstruction(clean);
    else startTask(clean);
    return;
  }
  if (!state.active || !agent) {
    startTask(clean);
    return;
  }
  agent.addInstruction(clean);
}

function startVisionBroadcast(): void {
  stopVisionBroadcast();
  visionTimer = setInterval(() => {
    if (!state.active) return;
    const stats = frameStream.stats();
    sendShell({ type: 'vision', stats });
    sendPanel({ type: 'vision', stats });
  }, 700);
}

function stopVisionBroadcast(): void {
  if (visionTimer) {
    clearInterval(visionTimer);
    visionTimer = null;
  }
}

function handleCaptureError(error: Error): void {
  const now = Date.now();
  if (error.message === lastCaptureErrorText && now - lastCaptureErrorAt < 15000) return;
  lastCaptureErrorText = error.message;
  lastCaptureErrorAt = now;
  sendPanel({ type: 'toast', text: 'Screen capture failed: ' + error.message, ttl: 8000 });
  if (state.active) recordMessage('system', 'Screen capture failed: ' + error.message, 'error');
}

/* ------------------------------------------------------------------ */
/* Agent events                                                        */
/* ------------------------------------------------------------------ */

function handleAgentEvent(evt: AgentEvent): void {
  switch (evt.type) {
    case 'status': {
      sendStatus({ state: evt.state, text: evt.text, reason: evt.reason });
      break;
    }
    case 'say': {
      recordMessage('assistant', evt.text, 'say');
      showResponse(evt.text);
      sendPanel({ type: 'say', text: evt.text });
      break;
    }
    case 'response': {
      recordMessage('assistant', evt.text, 'say');
      showResponse(evt.text, evt.ttlMs ?? 6000);
      sendPanel({ type: 'say', text: evt.text });
      break;
    }
    case 'user': {
      recordMessage('user', evt.text, 'followup');
      break;
    }
    case 'step': {
      recordMessage('system', evt.text, 'log');
      break;
    }
    case 'log': {
      recordMessage('system', evt.text, evt.level === 'error' ? 'error' : 'log');
      break;
    }
    case 'annotations': {
      addAnnotation(evt.shapes, evt.ttlMs ?? 60000);
      break;
    }
    case 'clear-annotations': {
      overlayState.annotations = [];
      overlayState.guide = null;
      sendOverlay({ type: 'annotations-clear' });
      sendOverlay({ type: 'guide', guide: null });
      break;
    }
    case 'guide': {
      overlayState.guide = evt.guide;
      sendOverlay({ type: 'guide', guide: evt.guide });
      break;
    }
    case 'style': {
      applyOverlayStyle(evt.style);
      break;
    }
    case 'action': {
      // Action lifecycle events are used for debugging and future progress UI.
      break;
    }
    case 'done': {
      recordMessage('assistant', evt.summary || 'Task finished.', 'done');
      finishSession();
      break;
    }
    case 'vision': {
      sendShell({ type: 'vision', stats: evt.stats });
      sendPanel({ type: 'vision', stats: evt.stats });
      break;
    }
    default:
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Shortcuts                                                           */
/* ------------------------------------------------------------------ */

function registerFirst(candidates: string[], handler: () => void): string | null {
  for (const accel of [...new Set(candidates.filter(Boolean))]) {
    try {
      if (globalShortcut.register(accel, handler)) return accel;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function registerShortcuts(): void {
  if (SMOKE) {
    activeShortcut = configStore.get().shortcut;
    activeStopShortcut = configStore.get().stopShortcut;
    return;
  }
  globalShortcut.unregisterAll();
  const cfg = configStore.get();
  activeShortcut = registerFirst([cfg.shortcut, 'CommandOrControl+Shift+Space'], togglePanel);
  activeStopShortcut = registerFirst([cfg.stopShortcut, 'CommandOrControl+Shift+X'], () => stopTask('Stopped by shortcut.'));
  // On macOS and Linux, try a global Escape key for the double-Esc abort.
  // Many desktops do not allow a bare Escape global shortcut; the panel and
  // main window also watch for Esc Esc while they have focus.
  if (process.platform !== 'win32') {
    try {
      globalShortcut.register('Escape', () => {
        const now = Date.now();
        if (now - lastGlobalEscAt <= 500) {
          lastGlobalEscAt = 0;
          stopTask('Stopped by Esc Esc.');
        } else {
          lastGlobalEscAt = now;
        }
      });
    } catch {
      // In-window Escape handling still works.
    }
  }
  sendShell({ type: 'shortcut', shortcut: activeShortcut, stopShortcut: activeStopShortcut });
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc(): void {
  ipcMain.handle('app:snapshot', () => shellSnapshot());
  ipcMain.handle('config:get', () => configStore.publicConfig());
  ipcMain.handle('config:save', (_e, patch: unknown) => {
    configStore.save(patch);
    registerShortcuts();
    const cfg = configStore.get();
    auditLogger?.setPersist(cfg.saveAuditLog);
    auditLogger?.record('info', 'config:saved', `Updated settings (provider=${cfg.provider}, theme=${cfg.theme})`, currentSessionId);
    overlayState.style = { ...cfg.overlay };
    sendOverlay({ type: 'style', style: overlayState.style });
    sendPanel({ type: 'style', style: cfg.overlay });
    sendConfig();
    return configStore.publicConfig();
  });
  ipcMain.handle('app:capabilities', () => {
    let screenPermission: string | undefined;
    let micPermission: string | undefined;
    try {
      if (process.platform === 'darwin' || process.platform === 'win32') {
        screenPermission = systemPreferences.getMediaAccessStatus('screen');
        micPermission = systemPreferences.getMediaAccessStatus('microphone');
      }
    } catch {
      // Some environments do not support getMediaAccessStatus.
    }
    return probePlatformCapabilities({ screenPermission, micPermission });
  });
  ipcMain.handle('audit:list', () => auditLogger?.list() ?? []);
  ipcMain.handle('audit:clear', () => {
    auditLogger?.clear();
  });
  ipcMain.handle('local:setup', () => getLocalSetup(configStore.get().baseUrl));
  ipcMain.handle('local:download', async (_e, model: string) => {
    const name = String(model || '').trim().slice(0, 200);
    if (!name) return { ok: false, error: 'No model name given.' };
    try {
      await pullOllamaModel(name, configStore.get().baseUrl, (progress) => {
        sendShell({ type: 'local-download', progress });
      });
      auditLogger?.record('info', 'local:download', `Downloaded local model ${name}`, currentSessionId);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const error = /abort|fetch failed|ECONNREFUSED/i.test(message)
        ? 'Ollama is not running. Install Ollama from ollama.com, start it, then try again.'
        : message;
      sendShell({ type: 'local-download', progress: { model: name, status: 'error', done: true, error } });
      return { ok: false, error };
    }
  });
  ipcMain.handle('sessions:list', () => sessions);

  ipcMain.on('session:start', (_e, goal: string) => startTask(goal));
  ipcMain.on('session:instruction', (_e, text: string) => handleInstruction(text));
  ipcMain.on('session:stop', () => stopTask());
  ipcMain.on('session:resume', () => resumeTask());
  ipcMain.on('session:new', () => {
    if (state.active) stopTask();
    currentSessionId = null;
    pushSessions();
    sendState();
  });
  ipcMain.on('sessions:delete', (_e, id: string) => {
    if (id === currentSessionId) {
      if (state.active) stopTask();
      currentSessionId = null;
    }
    sessions = sessions.filter((s) => s.id !== id);
    persistSessions();
    pushSessions();
  });

  ipcMain.on('panel:show', () => showPanel(true));
  ipcMain.on('panel:minimize', () => panelWin?.hide());
  ipcMain.on('panel:submit', (_e, text: string) => handleInstruction(text));
  ipcMain.on('panel:approve', () => {
    if (pendingReview) resolveReview(pendingReview.id, true);
  });
  ipcMain.on('panel:cancel', () => {
    if (pendingReview) resolveReview(pendingReview.id, false);
  });
  ipcMain.on('panel:expanded', (_e, expanded: boolean) => setPanelExpanded(expanded));
  ipcMain.on('panel:pause', () => pauseTask());
  ipcMain.on('panel:cursor-speed', (_e, speed: string) => {
    configStore.save({ cursorSpeed: speed });
    sendConfig();
  });
  ipcMain.handle('panel:transcribe', async (_e, arrayBuffer: ArrayBuffer, mimeType: string) => {
    const cfg = configStore.get();
    try {
      const text = await createProvider(cfg).transcribe({
        model: cfg.transcribeModel,
        buffer: new Uint8Array(arrayBuffer),
        mimeType: mimeType || 'audio/webm',
      });
      return { ok: true, text };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.on('review:result', (_e, payload: { id?: number; ok?: boolean }) => {
    if (!payload || !pendingReview) return;
    if (payload.id && payload.id !== pendingReview.id) return;
    resolveReview(pendingReview.id, !!payload.ok);
  });

  ipcMain.on('overlay:interactive', (_e, interactive: boolean) => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    overlayWin.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on('overlay:remove-annotation', (_e, id: number) => {
    overlayState.annotations = overlayState.annotations.filter((a) => a.id !== id);
    sendOverlay({ type: 'annotations-remove', id });
  });
  ipcMain.handle('overlay:snapshot', () => overlaySnapshot());
}

/* ------------------------------------------------------------------ */
/* Smoke check                                                         */
/* ------------------------------------------------------------------ */

async function runSmoke(): Promise<void> {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  try {
    await wait(1800);
    const cfg = configStore.get();
    usageSnapshot = { tokensIn: 18400, tokensOut: 2300, costUsd: 0.069, percent: 6.9, budgetUsd: cfg.budgetUsd || 1 };
    sendUsage();
    sendConfig();

    // 1. Shell window with a sample conversation and the live task bar.
    currentSessionId = 'smoke';
    sessions.unshift({
      id: 'smoke',
      title: 'Show me where to change the theme, then change it',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [
        { role: 'user', text: 'Show me where to change the theme, then change it.', kind: 'goal', time: Date.now() - 6000 },
        { role: 'assistant', text: 'The theme control is in the top-right menu. I circled it for you.', kind: 'say', time: Date.now() - 5000 },
        { role: 'system', text: 'Draw guide: 2 steps', kind: 'log', time: Date.now() - 4000 },
        { role: 'system', text: 'Click at 880, 64', kind: 'log', time: Date.now() - 3000 },
        { role: 'system', text: 'Wait for your review before pressing Enter…', kind: 'log', time: Date.now() - 2000 },
      ],
    });
    overlayState.style = { ...DEFAULT_OVERLAY };
    sendOverlay({ type: 'style', style: overlayState.style });
    state.active = true;
    state.paused = false;
    state.status = { state: 'working', text: 'Working — the theme menu is open.' };
    overlayState.active = true;
    refreshOverlayVisibility();
    pushSessions();
    sendState();
    sendStatus(state.status);
    sendShell({ type: 'shortcut', shortcut: cfg.shortcut, stopShortcut: cfg.stopShortcut });
    sendShell({ type: 'vision', stats: { captured: 42, delivered: 11, droppedUnchanged: 31, fps: 3, lastDiff: 0.041, lastFrameAt: Date.now(), capturing: false } });
    await wait(800);

    const outDir = path.join(app.getPath('temp'), 'open-skydive-smoke');
    fs.mkdirSync(outDir, { recursive: true });
    const shellPath = path.join(outDir, 'shell.png');
    fs.writeFileSync(shellPath, (await shellWin!.webContents.capturePage()).toPNG());

    // 2. Panel window, expanded, with status, usage, and a sample sentence.
    showPanel(false);
    setPanelExpanded(true);
    sendPanel({ type: 'say', text: 'The theme control is in the top-right menu. I circled it.' });
    sendPanel({ type: 'vision', stats: { captured: 42, delivered: 11, droppedUnchanged: 31, fps: 3, lastDiff: 0.041, lastFrameAt: Date.now(), capturing: false } });
    await wait(700);
    const panelPath = path.join(outDir, 'panel.png');
    fs.writeFileSync(panelPath, (await panelWin!.webContents.capturePage()).toPNG());

    // 3. Overlay window with annotations, a step guide, and an on-screen reply.
    overlayState.guide = {
      title: 'Change the theme',
      steps: [
        { text: 'Open the menu in the top-right corner.', x: 880, y: 64 },
        { text: 'Choose Settings, then Appearance.', x: 915, y: 150 },
      ],
    } as Guide;
    sendOverlay({ type: 'guide', guide: overlayState.guide });
    addAnnotation(
      [
        { shape: 'circle', x: 812, y: 28, x2: 948, y2: 104, color: '#2f8fff' },
        { shape: 'arrow', x: 720, y: 220, x2: 838, y2: 92, color: '#fbbf24' },
        { shape: 'text', x: 560, y: 230, text: 'Open this menu' },
      ],
      60000
    );
    addAnnotation([{ shape: 'rect', x: 806, y: 132, x2: 952, y2: 176, color: '#22c55e' }], 60000);
    showResponse('The theme control is in the top-right menu. I circled it for you.', 20000);
    await wait(700);
    const overlayPath = path.join(outDir, 'overlay.png');
    fs.writeFileSync(overlayPath, (await overlayWin!.webContents.capturePage()).toPNG());

    console.log('SMOKE_OK ' + JSON.stringify({ shellPath, panelPath, overlayPath, shortcut: activeShortcut, stopShortcut: activeStopShortcut }));
  } catch (err) {
    console.error('SMOKE_FAIL', err instanceof Error && err.stack ? err.stack : err);
    process.exitCode = 1;
  } finally {
    quitting = true;
    try {
      escWatcher?.stop();
      frameStream?.stop();
      agent?.stop();
      input?.stop();
    } catch {
      // ignore cleanup errors
    }
    app.quit();
  }
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

app.whenReady().then(async () => {
  configStore = new ConfigStore(app.getPath('userData'));
  auditLogger = new AuditLogger(app.getPath('userData'), configStore.get().saveAuditLog);
  auditLogger.record('info', 'app:ready', `Open Skydive started on ${process.platform}`);
  sessions = loadSessions(app.getPath('userData'));
  usageSnapshot = usageMeter.snapshot(pricesOf(configStore.get()));
  overlayState.style = { ...configStore.get().overlay };
  capture = new ElectronScreenCapture();
  frameStream = new FrameStream({
    capture,
    getVision: () => configStore.get().vision,
    onError: handleCaptureError,
    heartbeatMs: 1500,
  });
  input = createInput();
  escWatcher = createEscWatcher();
  registerIpc();
  createShellWindow();
  createPanelWindow();
  createOverlayWindow();

  input.start().catch(() => {
    // Input errors also show up when the first action runs.
  });

  await Promise.all([
    new Promise<void>((r) => shellWin!.webContents.once('did-finish-load', () => r())),
    new Promise<void>((r) => panelWin!.webContents.once('did-finish-load', () => r())),
    new Promise<void>((r) => overlayWin!.webContents.once('did-finish-load', () => r())),
  ]);
  registerShortcuts();
  if (SMOKE) void runSmoke();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (!shellWin) createShellWindow();
});

app.on('before-quit', () => {
  quitting = true;
  globalShortcut.unregisterAll();
  stopVisionBroadcast();
  try {
    escWatcher?.stop();
    agent?.stop();
    frameStream?.stop();
    input?.stop();
  } catch {
    // ignore cleanup errors
  }
});
