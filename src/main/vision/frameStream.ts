import type { Frame, FrameStats, FrameWaiterOptions, VisionConfig } from '../../shared/types';
import { computeSignature, frameDifference, SIGNATURE_GRID } from './frameDiff';

export interface CapturedImage {
  width: number;
  height: number;
  /** Raw BGRA pixels, kept only in memory for change detection. */
  bgra: Uint8Array;
  encodeJpeg(quality: number): { dataUrl: string; width: number; height: number };
}

export interface DisplayInfo {
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

/** Platform-facing screen capture. The Electron and test implementations live outside this file. */
export interface ScreenCapture {
  getDisplay(): DisplayInfo;
  /** Capture one frame, scaled by `scale` and capped at `maxWidth` pixels wide. */
  capture(opts: { scale: number; maxWidth: number }): Promise<CapturedImage>;
  /** Current pointer position in display pixels. */
  cursorPoint(): { x: number; y: number };
}

export interface FrameStreamOptions {
  capture: ScreenCapture;
  /** Read the live vision settings on every tick so changes apply without a restart. */
  getVision: () => VisionConfig;
  onError?: (error: Error) => void;
  /** On a static screen, still send one frame after this many milliseconds. */
  heartbeatMs?: number;
  now?: () => number;
}

interface Waiter {
  afterSeq: number;
  resolve: (frame: Frame | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Continuous screen vision loop.
 *
 * Captures frames at the configured FPS, compares each frame with the last
 * delivered frame, and only encodes/sends a JPEG when the screen changed (or
 * when a heartbeat is due). Frames and raw pixels stay in memory only.
 */
export class FrameStream {
  private readonly capture: ScreenCapture;
  private readonly getVision: () => VisionConfig;
  private readonly onError?: (error: Error) => void;
  private readonly heartbeatMs: number;
  private readonly now: () => number;

  private running = false;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiters: Waiter[] = [];

  private seq = 0;
  private latestFrame: Frame | null = null;
  private lastSignature: Float32Array | null = null;
  private lastDeliveredAt = 0;
  private lastFrameAt: number | null = null;
  private lastDiff = 0;
  private captured = 0;
  private delivered = 0;
  private droppedUnchanged = 0;
  private tickTimes: number[] = [];
  private errorStreak = 0;
  private lastErrorText = '';

  constructor(options: FrameStreamOptions) {
    this.capture = options.capture;
    this.getVision = options.getVision;
    this.onError = options.onError;
    this.heartbeatMs = options.heartbeatMs ?? 1500;
    this.now = options.now ?? (() => Date.now());
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.resolveWaiters(null);
  }

  /** Reset the delivered-frame baseline, for example when a new task starts. */
  reset(): void {
    this.lastSignature = null;
    this.lastDeliveredAt = 0;
    this.latestFrame = null;
    this.seq = 0;
    this.lastFrameAt = null;
    this.lastDiff = 0;
    this.tickTimes = [];
  }

  latest(): Frame | null {
    return this.latestFrame;
  }

  stats(): FrameStats {
    let fps = 0;
    if (this.tickTimes.length >= 2) {
      const first = this.tickTimes[0];
      const last = this.tickTimes[this.tickTimes.length - 1];
      if (last > first) fps = Math.round(((this.tickTimes.length - 1) / (last - first)) * 10000) / 10;
    }
    return {
      captured: this.captured,
      delivered: this.delivered,
      droppedUnchanged: this.droppedUnchanged,
      fps,
      lastDiff: this.lastDiff,
      lastFrameAt: this.lastFrameAt,
      capturing: this.busy,
    };
  }

  /**
   * Wait for the next delivered frame newer than `afterSeq`. Returns at once
   * when a newer frame already exists. Returns null on timeout or stop.
   */
  waitForFrame(options: FrameWaiterOptions = {}): Promise<Frame | null> {
    const afterSeq = options.afterSeq ?? 0;
    const timeoutMs = options.timeoutMs ?? 2000;
    if (this.latestFrame && this.latestFrame.seq > afterSeq) {
      return Promise.resolve(this.latestFrame);
    }
    if (!this.running) return Promise.resolve(null);
    return new Promise((resolve) => {
      const waiter: Waiter = {
        afterSeq,
        resolve,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          resolve(null);
        }, Math.max(1, timeoutMs)),
      };
      this.waiters.push(waiter);
    });
  }

  private resolveWaiters(frame: Frame | null): void {
    const remaining: Waiter[] = [];
    for (const waiter of this.waiters) {
      if (frame && frame.seq <= waiter.afterSeq) {
        // Not newer than what this waiter has already seen; keep waiting.
        remaining.push(waiter);
        continue;
      }
      clearTimeout(waiter.timer);
      waiter.resolve(frame);
    }
    this.waiters = remaining;
  }

  private schedule(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    if (!this.running || this.busy) return;
    this.busy = true;
    const startedAt = this.now();
    const vision = this.getVision();
    try {
      const image = await this.capture.capture({ scale: vision.scale, maxWidth: vision.maxWidth });
      if (!this.running) return;

      this.captured += 1;
      this.tickTimes.push(this.now());
      if (this.tickTimes.length > 24) this.tickTimes.shift();
      this.errorStreak = 0;

      const signature = computeSignature(image.bgra, image.width, image.height, SIGNATURE_GRID);
      const diff = this.lastSignature ? frameDifference(signature, this.lastSignature) : 1;
      const nowMs = this.now();
      const frameChanged = !this.lastSignature || diff >= vision.diffThreshold;
      const heartbeatDue = !this.latestFrame || nowMs - this.lastDeliveredAt >= this.heartbeatMs;
      const shouldDeliver = !vision.changeOnly || frameChanged || heartbeatDue;

      if (shouldDeliver) {
        const encoded = image.encodeJpeg(vision.jpegQuality);
        const frame: Frame = {
          seq: ++this.seq,
          dataUrl: encoded.dataUrl,
          width: encoded.width,
          height: encoded.height,
          capturedAt: nowMs,
          diff: Math.round(diff * 10000) / 10000,
          changed: frameChanged,
        };
        this.latestFrame = frame;
        this.lastSignature = signature;
        this.lastDeliveredAt = nowMs;
        this.lastFrameAt = nowMs;
        this.lastDiff = frame.diff;
        this.delivered += 1;
        this.resolveWaiters(frame);
      } else {
        this.lastDiff = Math.round(diff * 10000) / 10000;
        this.droppedUnchanged += 1;
      }
    } catch (error) {
      if (!this.running) return;
      const err = error instanceof Error ? error : new Error(String(error));
      this.errorStreak += 1;
      // Report the first failure, then only when the message changes or after a long gap.
      if (err.message !== this.lastErrorText || this.errorStreak === 1 || this.errorStreak % 20 === 0) {
        this.lastErrorText = err.message;
        this.onError?.(err);
      }
    } finally {
      this.busy = false;
      if (this.running) {
        const interval = 1000 / Math.max(1, this.getVision().fps);
        const elapsed = this.now() - startedAt;
        this.schedule(Math.max(10, interval - elapsed));
      }
    }
  }

}
