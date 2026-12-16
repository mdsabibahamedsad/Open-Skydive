/* Shared types for the main process, preload scripts, renderers, and tests. */

export type ProviderKind =
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'together'
  | 'fireworks'
  | 'mistral'
  | 'xai'
  | 'gemini'
  | 'ollama'
  | 'llamacpp'
  | 'lmstudio'
  | 'custom';
export type CursorSpeed = 'slow' | 'default' | 'fastest';
export type ModelSpeed = 'default' | 'fastest';
export type ThemeMode = 'system' | 'light' | 'dark';
export type VisionDetail = 'auto' | 'low' | 'high';
export type RiskCategory = 'delete' | 'send' | 'payment' | 'shell' | 'model' | 'usage';

export interface OverlayStyle {
  /** Text color for on-screen responses and labels. */
  textColor: string;
  /** Background color for on-screen responses and labels. */
  backgroundColor: string;
  /** Background opacity, 0 to 1. */
  backgroundOpacity: number;
  /** Accent color for drawings and guides. */
  accentColor: string;
  /** Font size in pixels for on-screen text. */
  fontSize: number;
}

export interface VisionConfig {
  /** Capture frames per second (1 to 10). */
  fps: number;
  /** Scale of the captured frame compared to the display (0.2 to 1). */
  scale: number;
  /** Mean luma difference (0 to 1) that counts as a changed frame. */
  diffThreshold: number;
  /** Largest frame width sent to the model, in pixels. */
  maxWidth: number;
  /** Send frames only when the screen changes (plus a heartbeat on static screens). */
  changeOnly: boolean;
  /** JPEG quality for frames sent to the model (30 to 95). */
  jpegQuality: number;
}

export interface AppConfig {
  provider: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  transcribeModel: string;
  visionDetail: VisionDetail;
  modelSpeed: ModelSpeed;
  cursorSpeed: CursorSpeed;
  /** Global shortcut that opens or focuses the floating panel (the start control). */
  shortcut: string;
  /** Global shortcut that stops the active task from anywhere. */
  stopShortcut: string;
  confirmDelete: boolean;
  confirmSend: boolean;
  confirmPayment: boolean;
  /** Ask before running shell, terminal, or command-line actions. */
  confirmShell: boolean;
  confirmModelRequest: boolean;
  /** Timed review length in milliseconds. 0 means the user must answer manually. */
  reviewMs: number;
  customInstructions: string;
  budgetUsd: number;
  inputPricePerM: number;
  outputPricePerM: number;
  overlay: OverlayStyle;
  panelOpacity: number;
  /** Opt-in: keep a text transcript on disk. Off by default (zero retention). */
  saveTranscript: boolean;
  /** Opt-in only: write the last sent frame to the app data folder for debugging. */
  saveFrames: boolean;
  vision: VisionConfig;
  speakReplies: boolean;
  theme: ThemeMode;
  /** Opt-in: persist redacted local security/action audit log to disk. */
  saveAuditLog: boolean;
}

/** Config exposed to the UI. The raw API key is never sent back to a renderer. */
export interface PublicConfig extends Omit<AppConfig, 'apiKey'> {
  apiKey: string;
  hasApiKey: boolean;
}

export type StatusState = 'idle' | 'thinking' | 'working' | 'paused' | 'stopped';

/** Session lifecycle states for the runtime loop. */
export type SessionState =
  | 'idle'
  | 'listening'
  | 'observing'
  | 'acting'
  | 'awaiting_confirmation'
  | 'aborted'
  | 'completed';

export interface AgentStatus {
  state: StatusState;
  text: string;
  reason?: string;
}

/* ------------------------------------------------------------------ */
/* Frames                                                              */
/* ------------------------------------------------------------------ */

export interface Frame {
  seq: number;
  dataUrl: string;
  width: number;
  height: number;
  capturedAt: number;
  /** Mean luma difference against the previous delivered frame, 0 to 1. */
  diff: number;
  /** True when the frame met the change threshold. */
  changed: boolean;
}

export interface FrameStats {
  captured: number;
  delivered: number;
  droppedUnchanged: number;
  fps: number;
  lastDiff: number;
  lastFrameAt: number | null;
  capturing: boolean;
}

export interface FrameWaiterOptions {
  afterSeq?: number;
  timeoutMs?: number;
}

/* ------------------------------------------------------------------ */
/* Annotations, guide, and responses                                   */
/* ------------------------------------------------------------------ */

export type ShapeKind = 'circle' | 'rect' | 'arrow' | 'text';

export interface Shape {
  shape: ShapeKind;
  /** Normalized coordinates, 0 to 1000 on each screen axis. */
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  text?: string;
  color?: string;
  ttlMs?: number;
}

export interface Annotation {
  id: number;
  shapes: Shape[];
  createdAt: number;
  ttlMs: number;
  accent: string;
}

export interface GuideStep {
  text: string;
  x?: number;
  y?: number;
}

export interface Guide {
  title: string;
  steps: GuideStep[];
}

export interface OnScreenResponse {
  id: number;
  text: string;
  createdAt: number;
  ttlMs: number;
}

export interface ReviewRequest {
  id: number;
  message: string;
  ms: number;
  /** Normalized anchor on screen, 0 to 1000. */
  x: number;
  y: number;
  kind: 'review' | 'usage';
  category?: RiskCategory;
  title?: string;
}

export interface ReviewResultPayload {
  id?: number;
  ok: boolean;
}

/* ------------------------------------------------------------------ */
/* Agent events                                                        */
/* ------------------------------------------------------------------ */

export type AgentEvent =
  | { type: 'status'; state: StatusState; text: string; reason?: string }
  | { type: 'say'; text: string; showOverlay?: boolean }
  | { type: 'response'; text: string; ttlMs?: number }
  | { type: 'step'; text: string }
  | { type: 'action'; action: string; phase: 'start' | 'done' | 'error'; detail?: string }
  | { type: 'annotations'; shapes: Shape[]; ttlMs?: number }
  | { type: 'clear-annotations' }
  | { type: 'style'; style: Partial<OverlayStyle> }
  | { type: 'guide'; guide: Guide | null }
  | { type: 'user'; text: string }
  | { type: 'vision'; stats: FrameStats }
  | { type: 'log'; text: string; level?: 'info' | 'error' }
  | { type: 'state'; state: SessionState }
  | { type: 'done'; summary: string };

/* ------------------------------------------------------------------ */
/* App state shared with renderers                                     */
/* ------------------------------------------------------------------ */

export type ChatKind = 'goal' | 'followup' | 'say' | 'done' | 'log' | 'error' | 'system';

export interface ChatMessageRecord {
  role: 'user' | 'assistant' | 'system';
  text: string;
  kind: ChatKind;
  time: number;
}

export interface SessionRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessageRecord[];
}

export interface UsageSnapshot {
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  percent: number;
  budgetUsd: number;
}

export interface AppStateSnapshot {
  active: boolean;
  paused: boolean;
  status: AgentStatus;
  sessionId: string | null;
}

export interface ShellSnapshot {
  config: PublicConfig;
  state: AppStateSnapshot;
  sessions: SessionRecord[];
  currentSessionId: string | null;
  usage: UsageSnapshot;
  shortcut: string | null;
  stopShortcut: string | null;
  platform: string;
  overlay: OverlaySnapshot;
}

export interface OverlaySnapshot {
  active: boolean;
  style: OverlayStyle;
  annotations: Annotation[];
  guide: Guide | null;
  response: OnScreenResponse | null;
  review: ReviewRequest | null;
}

/** Events sent from main to the shell window. */
export type ShellEvent =
  | { type: 'sessions'; sessions: SessionRecord[]; currentSessionId: string | null }
  | { type: 'message'; message: ChatMessageRecord; sessionId: string | null }
  | { type: 'state'; state: AppStateSnapshot }
  | { type: 'status'; status: AgentStatus; state: AppStateSnapshot }
  | { type: 'usage'; usage: UsageSnapshot }
  | { type: 'config'; config: PublicConfig }
  | { type: 'shortcut'; shortcut: string | null; stopShortcut: string | null }
  | { type: 'vision'; stats: FrameStats }
  | { type: 'local-download'; progress: LocalDownloadProgress }
  | { type: 'error'; text: string };

/** Events sent from main to the panel window. */
export type PanelEvent =
  | { type: 'state'; state: AppStateSnapshot }
  | { type: 'status'; status: AgentStatus; state: AppStateSnapshot }
  | { type: 'say'; text: string }
  | { type: 'review'; review: ReviewRequest | null }
  | { type: 'usage'; usage: UsageSnapshot }
  | { type: 'style'; style: Partial<OverlayStyle> }
  | { type: 'config'; config: Pick<AppConfig, 'overlay' | 'speakReplies' | 'modelSpeed' | 'cursorSpeed' | 'panelOpacity' | 'theme'> }
  | { type: 'toast'; text: string; ttl?: number }
  | { type: 'expanded'; expanded: boolean }
  | { type: 'vision'; stats: FrameStats }
  | { type: 'shown' };

/** Events sent from main to the overlay window. */
export type OverlayEvent =
  | { type: 'annotations-add'; annotation: Annotation }
  | { type: 'annotations-remove'; id: number }
  | { type: 'annotations-clear' }
  | { type: 'style'; style: OverlayStyle }
  | { type: 'guide'; guide: Guide | null }
  | { type: 'response'; response: OnScreenResponse | null }
  | { type: 'review'; review: ReviewRequest }
  | { type: 'review-hide'; id: number }
  | { type: 'visibility'; active: boolean }
  | { type: 'session-end' };

/* ------------------------------------------------------------------ */
/* Platform capabilities & audit log                                   */
/* ------------------------------------------------------------------ */

export interface CapabilityStatus {
  available: boolean;
  backend?: string;
  permissionStatus?: string;
  note: string;
}

export interface PlatformCapabilities {
  platform: string;
  displayServer: 'windows' | 'macos' | 'x11' | 'wayland' | 'unknown';
  screenCapture: CapabilityStatus;
  inputControl: CapabilityStatus;
  globalShortcuts: CapabilityStatus;
  doubleEscWatcher: CapabilityStatus;
  microphone: CapabilityStatus;
  overlay: CapabilityStatus;
}

/* ------------------------------------------------------------------ */
/* Local model setup                                                   */
/* ------------------------------------------------------------------ */

export interface HardwareProfile {
  platform: string;
  cpuModel: string;
  cores: number;
  totalRamGb: number;
  gpuName?: string;
  vramGb?: number;
}

export interface LocalModelRecommendation {
  provider: 'ollama';
  model: string;
  label: string;
  /** Approximate download size in GB. */
  sizeGb: number;
  minRamGb: number;
  reason: string;
}

export interface LocalSetupStatus {
  hardware: HardwareProfile;
  recommendation: LocalModelRecommendation;
  ollamaRunning: boolean;
  /** Models already present in the local Ollama server. */
  installed: string[];
}

export interface LocalDownloadProgress {
  model: string;
  status: string;
  completed?: number;
  total?: number;
  percent?: number;
  done: boolean;
  error?: string;
}

export type AuditLevel = 'info' | 'warn' | 'security';

export interface AuditEntry {
  id: string;
  time: number;
  level: AuditLevel;
  category: string;
  message: string;
  sessionId?: string | null;
}
