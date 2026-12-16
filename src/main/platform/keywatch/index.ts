import { NoopEscWatcher, WindowsEscWatcher, type EscWatcher } from './windows';

export type { EscWatcher };
export { WindowsEscWatcher, NoopEscWatcher };

/**
 * Global double-Escape watcher. On Windows it polls the Escape key through
 * PowerShell. On macOS and Linux the app registers a global Escape shortcut
 * when the desktop allows it, and also listens for Escape inside its windows.
 */
export function createEscWatcher(platform: NodeJS.Platform = process.platform): EscWatcher {
  return platform === 'win32' ? new WindowsEscWatcher() : new NoopEscWatcher();
}
