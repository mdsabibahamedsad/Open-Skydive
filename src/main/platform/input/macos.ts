import { execFile } from 'node:child_process';
import type { InputAction, InputExecutor } from './types';

type Runner = (cmd: string, args: string[]) => Promise<void>;

const defaultRunner: Runner = (cmd, args) =>
  new Promise<void>((resolve, reject) => {
    execFile(cmd, args, { timeout: 15000 }, (err) => {
      if (!err) return resolve();
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' && cmd === 'cliclick') {
        reject(new Error('cliclick is required on macOS. Install it with: brew install cliclick'));
      } else {
        reject(err);
      }
    });
  });

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const KEY_NAMES: Record<string, string> = {
  ENTER: 'enter',
  RETURN: 'return',
  TAB: 'tab',
  ESC: 'esc',
  ESCAPE: 'esc',
  BACKSPACE: 'delete',
  DELETE: 'fwd-delete',
  DEL: 'fwd-delete',
  SPACE: 'space',
  UP: 'arrow-up',
  DOWN: 'arrow-down',
  LEFT: 'arrow-left',
  RIGHT: 'arrow-right',
  HOME: 'home',
  END: 'end',
  PAGEUP: 'page-up',
  PAGEDOWN: 'page-down',
};

const MODIFIERS: Record<string, string> = {
  CTRL: 'ctrl',
  CONTROL: 'ctrl',
  ALT: 'alt',
  OPTION: 'alt',
  SHIFT: 'shift',
  WIN: 'cmd',
  CMD: 'cmd',
  META: 'cmd',
  COMMAND: 'cmd',
};

/**
 * macOS input through cliclick (https://github.com/BlueM/cliclick).
 * Requires Accessibility permission for the terminal or the packaged app.
 * Untested on this machine (developed on Windows).
 */
export class MacInput implements InputExecutor {
  readonly backend = 'macos-cliclick';
  private readonly exec: Runner;

  constructor(runner: Runner = defaultRunner) {
    this.exec = runner;
  }

  async start(): Promise<void> {
    // cliclick is stateless. Check that it exists so setup problems show up early.
    await this.exec('cliclick', ['p']);
  }

  private async moveSmooth(x: number, y: number, ms: number, from?: { x: number; y: number }): Promise<void> {
    const start = from ?? (await this.cursor());
    const steps = Math.max(1, Math.min(40, Math.round(ms / 25)));
    const stepMs = Math.max(1, Math.round(ms / steps));
    for (let i = 1; i <= steps; i++) {
      const ix = Math.round(start.x + ((x - start.x) * i) / steps);
      const iy = Math.round(start.y + ((y - start.y) * i) / steps);
      await this.exec('cliclick', [`m:${ix},${iy}`]);
      await sleep(stepMs);
    }
    await this.exec('cliclick', [`m:${x},${y}`]);
  }

  private async cursor(): Promise<{ x: number; y: number }> {
    try {
      const out = await new Promise<string>((resolve, reject) => {
        execFile('cliclick', ['p'], { timeout: 5000 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
      });
      const m = out.trim().match(/^(-?\d+),(-?\d+)$/);
      if (m) return { x: Number(m[1]), y: Number(m[2]) };
    } catch {
      // Fall back to the top-left corner.
    }
    return { x: 0, y: 0 };
  }

  async runAction(action: InputAction): Promise<void> {
    switch (action.type) {
      case 'ping':
        return;
      case 'move':
        return this.moveSmooth(action.x, action.y, action.ms);
      case 'click': {
        await this.moveSmooth(action.x, action.y, action.ms);
        const type = action.right ? 'rc' : action.count === 2 ? 'dc' : 'c';
        await this.exec('cliclick', [`${type}:${action.x},${action.y}`]);
        if (action.count === 2 && action.right) await this.exec('cliclick', [`rc:${action.x},${action.y}`]);
        return;
      }
      case 'drag': {
        await this.moveSmooth(action.x, action.y, action.ms);
        await this.exec('cliclick', ['dd:', `dm:${action.x2},${action.y2}`, 'du:']);
        return;
      }
      case 'scroll': {
        const n = Math.max(1, Math.min(15, Math.abs(action.dy)));
        await this.exec('cliclick', [action.dy < 0 ? `wu:${n}` : `wd:${n}`]);
        return;
      }
      case 'type': {
        if (action.text) await this.exec('cliclick', ['-w', '8', `t:${action.text}`]);
        return;
      }
      case 'key': {
        const parts = action.keys.toUpperCase().split('+').map((p) => p.trim()).filter(Boolean);
        const mods: string[] = [];
        let main = '';
        for (const part of parts) {
          if (MODIFIERS[part]) mods.push(MODIFIERS[part]);
          else main = part;
        }
        if (!main) return;
        const args: string[] = [];
        for (const m of mods) args.push(`kd:${m}`);
        if (KEY_NAMES[main]) args.push(`kp:${KEY_NAMES[main]}`);
        else if (/^F([1-9]|1[0-2])$/.test(main)) args.push(`kp:f${main.slice(1)}`);
        else if (main.length === 1) args.push(`t:${main.toLowerCase()}`);
        else throw new Error(`Unknown key on macOS: ${main}`);
        for (const m of mods.reverse()) args.push(`ku:${m}`);
        await this.exec('cliclick', args);
        return;
      }
      default:
        throw new Error(`Unsupported input action: ${(action as { type?: string }).type}`);
    }
  }

  run(action: InputAction): Promise<void> {
    return this.runAction(action);
  }

  stop(): void {
    // Nothing persistent to stop.
  }
}
