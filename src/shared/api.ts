import type {
  AuditEntry,
  CursorSpeed,
  LocalSetupStatus,
  OverlayEvent,
  OverlaySnapshot,
  PanelEvent,
  PlatformCapabilities,
  PublicConfig,
  SessionRecord,
  ShellEvent,
  ShellSnapshot,
} from './types';

/** API exposed by the shell preload script as window.skydive. */
export interface ShellApi {
  onEvent(cb: (event: ShellEvent) => void): () => void;
  snapshot(): Promise<ShellSnapshot>;
  getConfig(): Promise<PublicConfig>;
  saveConfig(patch: unknown): Promise<PublicConfig>;
  sessions(): Promise<SessionRecord[]>;
  start(goal: string): void;
  instruction(text: string): void;
  stop(): void;
  resume(): void;
  newSession(): void;
  deleteSession(id: string): void;
  openPanel(): void;
  capabilities(): Promise<PlatformCapabilities>;
  auditLog(): Promise<AuditEntry[]>;
  clearAuditLog(): Promise<void>;
  localSetup(): Promise<LocalSetupStatus>;
  downloadLocalModel(model: string): Promise<{ ok: boolean; error?: string }>;
}

export interface TranscribeResult {
  ok: boolean;
  text?: string;
  error?: string;
}

/** API exposed by the panel preload script as window.skydive. */
export interface PanelApi {
  onEvent(cb: (event: PanelEvent) => void): () => void;
  snapshot(): Promise<ShellSnapshot>;
  submit(text: string): void;
  transcribe(buffer: ArrayBuffer, mimeType: string): Promise<TranscribeResult>;
  stop(): void;
  resume(): void;
  pause(): void;
  setCursorSpeed(speed: CursorSpeed): void;
  approve(): void;
  cancel(): void;
  minimize(): void;
  setExpanded(expanded: boolean): void;
}

/** API exposed by the overlay preload script as window.skydive. */
export interface OverlayApi {
  onEvent(cb: (event: OverlayEvent) => void): () => void;
  snapshot(): Promise<OverlaySnapshot>;
  setInteractive(interactive: boolean): void;
  removeAnnotation(id: number): void;
  reviewResult(id: number, ok: boolean): void;
}
