# Platform Support & Limitations

Open Skydive includes a runtime **Platform Capability Registry** (`src/main/platform/capabilities.ts`, visible in **Settings → Platform capabilities & permissions**) that probes available OS backends honestly.

| Capability | Windows 10/11 | macOS | Linux (X11) | Linux (Wayland) |
| --- | --- | --- | --- | --- |
| Screen Capture | `desktopCapturer` (ready) | `desktopCapturer` (needs Screen Recording permission) | `desktopCapturer` (ready) | `desktopCapturer` (needs PipeWire + XDG portal) |
| Mouse & Keyboard | PowerShell `user32.dll` (ready) | `cliclick` + Accessibility permission | `xdotool` | `ydotool` + `wtype` (best effort) |
| Global Shortcuts | Supported | Supported | Supported | Restricted by most compositors |
| Double-Esc Global Watcher | Supported (PowerShell) | In-window only; use `Cmd+Alt+X` | In-window only; use `Ctrl+Alt+X` | In-window only; use `Ctrl+Alt+X` |
| Transparent Overlay | Supported | Supported | Supported | Compositor-dependent |
