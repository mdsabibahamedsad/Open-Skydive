import { execFile } from 'node:child_process';
import type { InputAction, InputExecutor } from './types';

type Runner = (cmd: string, args: string[]) => Promise<void>;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function makeRunner(installHint: string): Runner {
  return (cmd, args) =>
    new Promise<void>((resolve, reject) => {
      execFile(cmd, args, { timeout: 15000 }, (err) => {
        if (!err) return resolve();
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(new Error(`${cmd} is required. Install it: ${installHint}`));
        } else {
          reject(err);
        }
      });
    });
}

const X11_KEYS: Record<string, string> = {
  ENTER: 'Return',
  RETURN: 'Return',
  TAB: 'Tab',
  ESC: 'Escape',
  ESCAPE: 'Escape',
  BACKSPACE: 'BackSpace',
  DELETE: 'Delete',
  DEL: 'Delete',
  SPACE: 'space',
  UP: 'Up',
  DOWN: 'Down',
  LEFT: 'Left',
  RIGHT: 'Right',
  HOME: 'Home',
  END: 'End',
  PAGEUP: 'Page_Up',
  PAGEDOWN: 'Page_Down',
  CTRL: 'ctrl',
  CONTROL: 'ctrl',
  ALT: 'alt',
  SHIFT: 'shift',
  WIN: 'super',
  CMD: 'super',
  META: 'super',
};

const WTYPE_MODS: Record<string, string> = {
  CTRL: 'ctrl',
  CONTROL: 'ctrl',
  ALT: 'alt',
  SHIFT: 'shift',
  WIN: 'logo',
  CMD: 'logo',
  META: 'logo',
};

const WTYPE_KEYS: Record<string, string> = {
  ENTER: 'Return',
  RETURN: 'Return',
  TAB: 'Tab',
  ESC: 'Escape',
  ESCAPE: 'Escape',
  BACKSPACE: 'BackSpace',
  DELETE: 'Delete',
  DEL: 'Delete',
  SPACE: 'space',
  UP: 'Up',
  DOWN: 'Down',
  LEFT: 'Left',
  RIGHT: 'Right',
  HOME: 'Home',
  END: 'End',
  PAGEUP: 'Prior',
  PAGEDOWN: 'Next',
};

/**
 * Linux input.
 * - X11: xdotool. Works on most X11 desktops and on XWayland windows.
 * - Wayland: ydotool for pointer input (needs ydotoold and uinput access) and
 *   wtype for keyboard input (needs the virtual-keyboard protocol).
 * Wayland support is best effort and was not tested on this machine.
 */
export class LinuxInput implements InputExecutor {
  readonly backend: 'x11-xdotool' | 'wayland-ydotool-wtype';
  private readonly exec: Runner;

  constructor(private readonly wayland: boolean) {
    this.backend = wayland ? 'wayland-ydotool-wtype' : 'x11-xdotool';
    this.exec = makeRunner(wayland ? 'sudo apt install ydotool wtype' : 'sudo apt install xdotool');
  }

  async start(): Promise<void> {
    await this.exec(this.wayland ? 'ydotool' : 'xdotool', ['--version']).catch(async () => {
      // ydotool has no --version on some builds; try a harmless key command instead.
      if (!this.wayland) throw new Error('xdotool is required. Install it: sudo apt install xdotool');
    });
  }

  private async moveSmooth(x: number, y: number, ms: number): Promise<void> {
    const steps = Math.max(1, Math.min(40, Math.round(ms / 25)));
    const stepMs = Math.max(1, Math.round(ms / steps));
    if (steps > 1) {
      const start = await this.cursor();
      if (start) {
        for (let i = 1; i <= steps; i++) {
          const ix = Math.round(start.x + ((x - start.x) * i) / steps);
          const iy = Math.round(start.y + ((y - start.y) * i) / steps);
          await this.moveTo(ix, iy);
          await sleep(stepMs);
        }
        return;
      }
    }
    await this.moveTo(x, y);
  }

  private async cursor(): Promise<{ x: number; y: number } | null> {
    if (this.wayland) return null;
    try {
      const out = await new Promise<string>((resolve, reject) => {
        execFile('xdotool', ['getmouselocation', '--shell'], { timeout: 5000 }, (err, stdout) =>
          err ? reject(err) : resolve(String(stdout))
        );
      });
      const x = out.match(/X=(-?\d+)/);
      const y = out.match(/Y=(-?\d+)/);
      if (x && y) return { x: Number(x[1]), y: Number(y[1]) };
    } catch {
      // fall through
    }
    return null;
  }

  private moveTo(x: number, y: number): Promise<void> {
    if (this.wayland) return this.exec('ydotool', ['mousemove', '--absolute', '-x', String(x), '-y', String(y)]);
    return this.exec('xdotool', ['mousemove', String(x), String(y)]);
  }

  private x11KeyName(part: string): string {
    if (X11_KEYS[part]) return X11_KEYS[part];
    if (/^F([1-9]|1[0-2])$/.test(part)) return part;
    if (part.length === 1) return part.toLowerCase();
    return part.toLowerCase();
  }

  async runAction(action: InputAction): Promise<void> {
    switch (action.type) {
      case 'ping':
        return;
      case 'move':
        return this.moveSmooth(action.x, action.y, action.ms);
      case 'click': {
        await this.moveSmooth(action.x, action.y, action.ms);
        if (this.wayland) {
          const button = action.right ? '0xC1' : '0xC0';
          await this.exec('ydotool', ['click', '--repeat', String(action.count), '--next-delay', '60', button]);
        } else {
          await this.exec('xdotool', [
            'click',
            '--repeat',
            String(action.count),
            '--delay',
            '60',
            action.right ? '3' : '1',
          ]);
        }
        return;
      }
      case 'drag': {
        await this.moveSmooth(action.x, action.y, Math.min(action.ms, 400));
        if (this.wayland) {
          // ydotool press/release syntax: <button>:1 holds, <button>:0 releases.
          await this.exec('ydotool', ['click', '0xC0:1']);
          await sleep(80);
          await this.moveSmooth(action.x2, action.y2, Math.max(150, action.ms));
          await this.exec('ydotool', ['click', '0xC0:0']);
        } else {
          await this.exec('xdotool', ['mousedown', '1']);
          await sleep(60);
          await this.moveSmooth(action.x2, action.y2, Math.max(150, action.ms));
          await this.exec('xdotool', ['mouseup', '1']);
        }
        return;
      }
      case 'scroll': {
        const n = Math.max(1, Math.min(15, Math.abs(action.dy)));
        if (this.wayland) {
          // Best effort: button 4 is wheel up, 5 is wheel down in Linux input.
          await this.exec('ydotool', ['click', '--repeat', String(n), action.dy < 0 ? '0x04' : '0x05']);
        } else {
          await this.exec('xdotool', ['click', '--repeat', String(n), action.dy < 0 ? '4' : '5']);
        }
        return;
      }
      case 'type': {
        if (!action.text) return;
        if (this.wayland) await this.exec('wtype', ['--', action.text]);
        else await this.exec('xdotool', ['type', '--delay', '8', '--', action.text]);
        return;
      }
      case 'key': {
        const parts = action.keys.toUpperCase().split('+').map((p) => p.trim()).filter(Boolean);
        if (!parts.length) return;
        if (this.wayland) {
          const args: string[] = [];
          const mods: string[] = [];
          let main = '';
          for (const part of parts) {
            if (WTYPE_MODS[part]) {
              mods.push(WTYPE_MODS[part]);
              args.push('-M', WTYPE_MODS[part]);
            } else {
              main = part;
            }
          }
          if (!main) return;
          const key = WTYPE_KEYS[main] || (/^F([1-9]|1[0-2])$/.test(main) ? main : main.toLowerCase());
          args.push('-k', key);
          for (const m of mods.reverse()) args.push('-m', m);
          await this.exec('wtype', args);
        } else {
          await this.exec('xdotool', ['key', '--clearmodifiers', parts.map((p) => this.x11KeyName(p)).join('+')]);
        }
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
