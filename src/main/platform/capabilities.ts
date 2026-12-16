import { execFileSync } from 'node:child_process';
import type { PlatformCapabilities } from '../../shared/types';
import { isWaylandSession } from './input';

export interface CapabilityProbeOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  hasCommand?: (cmd: string) => boolean;
  screenPermission?: string;
  micPermission?: string;
}

function defaultHasCommand(cmd: string, platform: NodeJS.Platform): boolean {
  try {
    const checker = platform === 'win32' ? 'where' : 'which';
    execFileSync(checker, [cmd], { stdio: 'ignore', timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Probes the host OS and returns an honest capability & permission report.
 * Never claims unsupported OS operations are available.
 */
export function probePlatformCapabilities(options: CapabilityProbeOptions = {}): PlatformCapabilities {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const hasCmd = options.hasCommand ?? ((cmd: string) => defaultHasCommand(cmd, platform));

  if (platform === 'win32') {
    const psAvailable = hasCmd('powershell.exe') || hasCmd('powershell');
    return {
      platform,
      displayServer: 'windows',
      screenCapture: {
        available: true,
        backend: 'Electron desktopCapturer',
        permissionStatus: options.screenPermission ?? 'granted',
        note: 'Screen capture works out of the box on Windows 10/11.',
      },
      inputControl: {
        available: psAvailable,
        backend: 'PowerShell user32.dll (SendInput / SetCursorPos)',
        note: psAvailable
          ? 'Native mouse and keyboard control ready via PowerShell 5.1+.'
          : 'PowerShell executable not found on PATH.',
      },
      globalShortcuts: {
        available: true,
        note: 'Global shortcuts supported via Electron globalShortcut.',
      },
      doubleEscWatcher: {
        available: psAvailable,
        note: psAvailable
          ? 'Global double-Esc abort watcher active via PowerShell.'
          : 'Global double-Esc unavailable without PowerShell; in-window Esc Esc still works.',
      },
      microphone: {
        available: true,
        permissionStatus: options.micPermission ?? 'unknown',
        note: 'Voice input uses WebAudio MediaRecorder; Windows microphone privacy setting must allow desktop apps.',
      },
      overlay: {
        available: true,
        note: 'Transparent click-through always-on-top overlay supported.',
      },
    };
  }

  if (platform === 'darwin') {
    const hasCliclick = hasCmd('cliclick');
    const screenGranted = options.screenPermission === 'granted';
    return {
      platform,
      displayServer: 'macos',
      screenCapture: {
        available: options.screenPermission ? screenGranted : true,
        backend: 'Electron desktopCapturer (ScreenCaptureKit / CGDisplay)',
        permissionStatus: options.screenPermission ?? 'unknown',
        note: screenGranted
          ? 'Screen Recording permission granted.'
          : 'Requires Screen Recording permission in System Settings -> Privacy & Security.',
      },
      inputControl: {
        available: hasCliclick,
        backend: 'cliclick',
        note: hasCliclick
          ? 'cliclick found. Requires Accessibility permission in System Settings.'
          : 'cliclick not found. Install via `brew install cliclick` and grant Accessibility permission.',
      },
      globalShortcuts: {
        available: true,
        note: 'Global shortcuts supported via Electron globalShortcut.',
      },
      doubleEscWatcher: {
        available: false,
        note: 'Global double-Esc polling is Windows-only; use Stop shortcut (Cmd+Alt+X) or in-window Esc Esc.',
      },
      microphone: {
        available: true,
        permissionStatus: options.micPermission ?? 'unknown',
        note: 'Requires Microphone permission in System Settings -> Privacy & Security.',
      },
      overlay: {
        available: true,
        note: 'Transparent click-through overlay supported across Spaces.',
      },
    };
  }

  if (platform === 'linux') {
    const wayland = isWaylandSession(env);
    const hasXdotool = hasCmd('xdotool');
    const hasYdotool = hasCmd('ydotool');
    const hasWtype = hasCmd('wtype');

    return {
      platform,
      displayServer: wayland ? 'wayland' : 'x11',
      screenCapture: {
        available: true,
        backend: wayland ? 'Electron desktopCapturer (PipeWire / XDG Portal)' : 'Electron desktopCapturer (X11)',
        permissionStatus: 'prompt',
        note: wayland
          ? 'Wayland capture requires xdg-desktop-portal and PipeWire.'
          : 'X11 screen capture ready.',
      },
      inputControl: wayland
        ? {
            available: hasYdotool || hasWtype,
            backend: 'ydotool + wtype (Wayland)',
            note:
              hasYdotool || hasWtype
                ? 'Wayland input is best-effort; ydotoold must have /dev/uinput access.'
                : 'Install `ydotool` and `wtype` for Wayland input, or use X11 with `xdotool`.',
          }
        : {
            available: hasXdotool,
            backend: 'xdotool (X11)',
            note: hasXdotool ? 'xdotool found on PATH.' : 'Install `xdotool` (`sudo apt install xdotool`).',
          },
      globalShortcuts: {
        available: !wayland,
        note: wayland
          ? 'Global shortcuts are restricted by most Wayland compositors; use in-app controls or X11.'
          : 'Global shortcuts supported on X11.',
      },
      doubleEscWatcher: {
        available: false,
        note: 'Global double-Esc polling is Windows-only; in-window Esc Esc and Stop shortcut are supported.',
      },
      microphone: {
        available: true,
        permissionStatus: 'unknown',
        note: 'Requires PulseAudio or PipeWire audio input.',
      },
      overlay: {
        available: true,
        note: wayland
          ? 'Overlay positioning on Wayland may be constrained by compositor rules.'
          : 'Transparent click-through overlay supported on X11.',
      },
    };
  }

  return {
    platform,
    displayServer: 'unknown',
    screenCapture: { available: false, backend: 'unsupported', note: `Unsupported platform: ${platform}` },
    inputControl: { available: false, backend: 'unsupported', note: `Unsupported platform: ${platform}` },
    globalShortcuts: { available: false, note: `Unsupported platform: ${platform}` },
    doubleEscWatcher: { available: false, note: `Unsupported platform: ${platform}` },
    microphone: { available: false, note: `Unsupported platform: ${platform}` },
    overlay: { available: false, note: `Unsupported platform: ${platform}` },
  };
}
