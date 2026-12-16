# Open Skydive Roadmap

## Completed (v2.0.0)
- Continuous luma-diff screen vision loop (`FrameStream`) with adaptive FPS and heartbeat.
- Floating top-center panel (`Ctrl+Space`), Type & Voice modes (`Ctrl+D`), and main workspace shell.
- Click-through transparent overlay with shapes, arrows, numbered step guides, and timed responses.
- Native desktop control adapters for Windows (`user32.dll`), macOS (`cliclick`), and Linux (`xdotool` / `ydotool`+`wtype`).
- Safety gates for delete, send/submit, payment, shell/terminal, and model-requested confirmations, plus physical mouse takeover and double-`Esc` abort.
- Platform Capability Registry, redacted Audit Logger, and Light/Dark/System themes.

## Planned
- Native Windows Graphics Capture (`WGC`) and macOS `ScreenCaptureKit` helper modules for lower-latency capture.
- Local OCR pre-pass for UI element grounding on low-bandwidth/local models.
- Signed and notarized macOS `.dmg` and Windows Authenticode builds in CI.
- Automated Playwright end-to-end UI tests in GitHub Actions.
