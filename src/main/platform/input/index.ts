import type { InputAction, InputExecutor } from './types';
import { WindowsInput } from './windows';
import { MacInput } from './macos';
import { LinuxInput } from './linux';

export type { InputAction, InputExecutor };

/** Input backend for platforms this build does not support. */
class UnsupportedInput implements InputExecutor {
  readonly backend = 'unsupported';
  async start(): Promise<void> {
    // Nothing to start.
  }
  run(_action: InputAction): Promise<void> {
    return Promise.reject(new Error(`Mouse and keyboard control is not supported on ${process.platform}.`));
  }
  stop(): void {
    // Nothing to stop.
  }
}

export interface InputFactoryOptions {
  platform?: NodeJS.Platform;
  /** Force the Linux backend. Defaults to detecting Wayland from the environment. */
  wayland?: boolean;
}

export function isWaylandSession(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.OPEN_SKYDIVE_BACKEND === 'x11') return false;
  if (env.OPEN_SKYDIVE_BACKEND === 'wayland') return true;
  return Boolean(env.WAYLAND_DISPLAY) || String(env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland';
}

export function createInput(options: InputFactoryOptions = {}): InputExecutor {
  const platform = options.platform ?? process.platform;
  switch (platform) {
    case 'win32':
      return new WindowsInput();
    case 'darwin':
      return new MacInput();
    case 'linux':
      return new LinuxInput(options.wayland ?? isWaylandSession());
    default:
      return new UnsupportedInput();
  }
}
