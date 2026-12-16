import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { DoubleEscapeDetector, DOUBLE_ESC_WINDOW_MS } from '../../agent/state';

/** Watches a global key. When the callback rule fires, the app stops the task. */
export interface EscWatcher {
  start(onDoubleEsc: () => void): void;
  stop(): void;
}

export interface DoublePressOptions {
  /** Maximum gap between the two presses, in milliseconds. */
  windowMs?: number;
  now?: () => number;
}

/**
 * Windows global Escape watcher. A small PowerShell loop polls GetAsyncKeyState
 * for the Escape key and prints `esc` on each key-down edge. Two presses inside
 * the window fire the callback.
 */
export class WindowsEscWatcher implements EscWatcher {
  private proc: ChildProcess | null = null;
  private onFire: (() => void) | null = null;
  private readonly detector: DoubleEscapeDetector;

  constructor(
    private readonly scriptPath: string = path.join(__dirname, 'ps', 'keywatch.ps1'),
    options: DoublePressOptions = {}
  ) {
    this.detector = new DoubleEscapeDetector(options.windowMs ?? DOUBLE_ESC_WINDOW_MS, options.now ?? (() => Date.now()));
  }

  /** Feed one key press. Returns true when it completes a double press. */
  press(): boolean {
    return this.detector.press();
  }

  start(onDoubleEsc: () => void): void {
    this.onFire = onDoubleEsc;
    this.detector.reset();
    if (this.proc) return;
    let proc: ChildProcess;
    try {
      proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
      );
    } catch {
      this.proc = null;
      return;
    }
    this.proc = proc;
    if (!proc.stdout) {
      this.proc = null;
      return;
    }
    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      if (line.trim() !== 'esc') return;
      if (this.press()) this.onFire?.();
    });
    proc.stderr?.on('data', () => {
      // Drain the pipe.
    });
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
    });
    proc.on('error', () => {
      if (this.proc === proc) this.proc = null;
    });
  }

  stop(): void {
    this.onFire = null;
    this.detector.reset();
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

/** No-op watcher for platforms that rely on the global shortcut or window key events. */
export class NoopEscWatcher implements EscWatcher {
  start(): void {
    // Nothing to start.
  }
  stop(): void {
    // Nothing to stop.
  }
}
