import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import type { InputAction, InputExecutor } from './types';

interface Pending {
  resolve: () => void;
  reject: (err: Error) => void;
}

/**
 * Windows input: one persistent PowerShell process talks to user32.dll Win32
 * calls (SetCursorPos, SendInput, mouse_event, keybd_event). One line of JSON
 * goes in, one line (`ok` or `err <message>`) comes out.
 */
export class WindowsInput implements InputExecutor {
  readonly backend = 'windows-powershell';
  private proc: ChildProcessWithoutNullStreams | null = null;
  private queue: Pending[] = [];
  private readyPromise: Promise<void> | null = null;
  private resolveReady: (() => void) | null = null;
  private rejectReady: ((err: Error) => void) | null = null;
  private stopping = false;

  constructor(private readonly scriptPath: string = path.join(__dirname, 'ps', 'input-win.ps1')) {}

  start(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.stopping = false;
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    try {
      this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      this.failAll(err instanceof Error ? err : new Error(String(err)));
      return this.readyPromise;
    }

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      const text = line.trim();
      if (text === 'ready') {
        const resolve = this.resolveReady;
        this.resolveReady = null;
        this.rejectReady = null;
        if (resolve) resolve();
        return;
      }
      if (!text) return;
      const next = this.queue.shift();
      if (!next) return;
      if (text.startsWith('ok')) next.resolve();
      else next.reject(new Error(text.replace(/^err\s*/, '') || 'Input action failed'));
    });
    this.proc.stderr.on('data', () => {
      // Drain the pipe. Real action errors also come back on stdout.
    });
    this.proc.on('error', (err) => this.failAll(err instanceof Error ? err : new Error(String(err))));
    this.proc.on('exit', () => {
      this.proc = null;
      if (this.stopping) {
        this.failAll(new Error('Input process stopped'));
      } else {
        this.failAll(new Error('Input process stopped. It will restart on the next action.'));
      }
    });
    return this.readyPromise;
  }

  private failAll(err: Error): void {
    this.proc = null;
    this.readyPromise = null;
    const rejectReady = this.rejectReady;
    this.resolveReady = null;
    this.rejectReady = null;
    if (rejectReady) rejectReady(err);
    const pending = this.queue.splice(0);
    for (const p of pending) p.reject(err);
  }

  async run(action: InputAction): Promise<void> {
    await this.start();
    const proc = this.proc;
    if (!proc || !proc.stdin.writable) {
      throw new Error('Input process is not running');
    }
    return new Promise<void>((resolve, reject) => {
      this.queue.push({ resolve, reject });
      try {
        proc.stdin.write(JSON.stringify(action) + '\n');
      } catch (err) {
        this.queue.pop();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  stop(): void {
    this.stopping = true;
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.failAll(new Error('Input process stopped'));
  }
}
