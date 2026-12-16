# Open Skydive

Open Skydive is an open-source (Apache-2.0) desktop computer-use and visual co-pilot for Windows, Linux, and macOS. It watches your screen in a continuous vision loop, listens to your voice and text, draws guides and highlights on top of your apps, and controls the mouse and keyboard for you. It follows the same interaction model as OpenAI Skydive: you talk or type, it looks at your screen live, it shows short on-screen replies with drawings and step guides, and you can steer, pause, or stop it at any time.

Works with hosted OpenAI models, any OpenAI-compatible vision endpoint, and local models through Ollama or the `llama.cpp` server.

## Features

- **Live screen vision loop** — captures the screen at a configurable FPS (1–10), scales frames, drops unchanged frames with fast luma change detection, and sends a heartbeat frame on static screens. Frames stay in memory.
- **Voice and text steering** — type in the floating panel or main window, or switch to Voice mode (`Ctrl+D`) and speak. New instructions can arrive mid-task; the newest one wins. Replies can be spoken in voice mode.
- **Click-through overlay** — full-screen transparent overlay with circles, rectangles, arrows, text labels, numbered step guides, and timed on-screen text. Colors, background opacity, and font size are adjustable in Settings or by asking the agent.
- **Session state machine** — every task moves through `idle → listening → observing → acting → awaiting_confirmation → aborted / completed`. Typed commands and voice input both start and steer a task.
- **Real desktop control** — mouse move, click, double-click, right-click, drag, scroll, type, and key presses with `Slow`, `Default`, or `Fastest` cursor speed. Moving your mouse pauses the agent (takeover) and it resumes when you stop.
- **Safe by default** — Stop is always available in the panel, main window, and overlay review card. The panel has Pause/Resume, Cursor speed, Voice/Text, and Stop controls. Global shortcuts open the panel and stop a task. Double-Esc (two presses within 500 ms) aborts at once, and Stop cancels any action in flight. Delete keys, Enter keys, payments, shell/terminal commands, and model-requested confirmations pause for a timed review.
- **Privacy first** — zero retention by default: frames, audio, and transcripts stay in memory only. Saving the text transcript, the last frame, or the audit log is opt-in in Settings.
- **Pluggable model providers** — OpenAI, Ollama, llama.cpp server, or any OpenAI-compatible gateway.

## Quick start

Requirements: Node.js 20 or newer (tested on Node 26) and npm.

```bash
git clone https://github.com/mdsabibahamedsad/Open-Skydive.git
cd Open-Skydive
npm install
npm start
```

`npm start` builds the TypeScript main process and the React renderer with Vite, then opens the app.

### Model setup

Open **Settings** (gear icon in the bottom-left) and pick a provider:

| Provider | Base URL | Default model | API key |
| --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o` | Required |
| Ollama (local) | `http://127.0.0.1:11434/v1` | `qwen2.5vl:7b` | Not needed |
| llama.cpp server (local) | `http://127.0.0.1:8080/v1` | `local-model` | Not needed |
| Custom OpenAI-compatible | your endpoint | your model | Optional |

The model must accept images (vision). All providers use the OpenAI-compatible `/chat/completions` and `/audio/transcriptions` endpoints. For speech-to-text set the transcription model (default `whisper-1`); local servers typically need a Whisper-capable model.

For OpenAI you can also set `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL`) in the environment instead of saving a key. Environment values are used only for the OpenAI provider and are never written to disk.

Example with a local model:

```bash
ollama pull qwen2.5vl:7b
ollama serve
# llama.cpp alternative:
# llama-server -hf ggml-org/gemma-3-4b-it-GGUF --port 8080
```

## Usage examples

- **Ask where a control is:** "Show me where to change the theme, then change it." The agent circles the control, replies on screen, and then clicks for you.
- **Get a visual guide:** "Draw a step-by-step guide to undo an email in Gmail." A numbered guide card and markers appear on top of your screen.
- **Change the overlay style:** "Turn the overlay text red and the background darker." The overlay text color and background opacity change at once and persist in Settings.
- **Steer mid-task:** while it works, type or say "use the search bar instead". The next frame includes the new instruction.
- **Pause or stop:** press `Esc Esc` twice within 500 ms (Windows and in-app), use the stop shortcut, or click **Stop** in the panel, main window, or review card. Click **Pause** (`Resume`) in the panel to hold the task, and click the cursor pill to switch between Slow, Default, and Fastest.

### Action schema

The model returns one JSON object, `{"say": "...", "actions": [...]}`. Supported tools:

| Tool | Purpose |
| --- | --- |
| `move_cursor` | Move the pointer to normalized `x`, `y` (0–1000) |
| `click` | Left or right click, single or double |
| `double_click` / `right_click` | Shortcuts for the two common click types |
| `drag` | Press, move to `x2`, `y2`, and release |
| `type_text` | Type text |
| `press_key` | Press a key or hotkey such as `CTRL+L` or `ENTER` |
| `scroll` | Scroll up or down (`dy` -15 to 15) |
| `wait` | Wait a short time |
| `draw_annotation` | Circle, box, arrow, or label on the overlay (TTL + fade-out) |
| `guide` | Numbered step guide card with markers |
| `speak_or_display` | Caption bar on screen plus chat entry |
| `style` | Change overlay text color, background color/opacity, accent, font size |
| `clear` | Remove all drawings and guides |
| `request_confirmation` | Pause for approval (`delete`, `send`, `payment`, `shell`, `model`) |
| `finish` | End the task with a summary |

Older aliases (`move`, `type`, `key`, `draw`, `respond`, `confirm`, `done`) are still accepted. Actions with missing or invalid fields are dropped by the parser before they run.

### Shortcuts

| Action | Default |
| --- | --- |
| Show / focus the floating panel (start control) | `Ctrl+Space` |
| Stop the active task from anywhere | `Ctrl+Alt+X` (`Cmd+Alt+X` on macOS) |
| Switch the panel between Type and Voice | `Ctrl+D` inside the panel |
| Abort at once | `Esc` twice |
| Approve a pending review from the keyboard | `Enter` inside the panel (when the text box is not focused) |

All shortcuts can be changed in Settings; if a shortcut is taken by another app, the app tries a fallback.

### Review and safety pauses

Before high-consequence steps the task pauses and shows a review card in the panel and on the overlay:

- **Delete** — `Delete`/`Del` keys and delete intent.
- **Send** — `Enter`/`Return` keys and send, submit, post, or publish intent.
- **Payment** — pay, buy, order, transfer, checkout, and similar intent.
- **Shell** — shell, terminal, PowerShell, bash, `sudo`, and command-line actions.
- **Model request** — when the model asks for confirmation for anything else.

Each category has a toggle in Settings. The review timer (`reviewMs`, default 4000 ms) approves automatically when it runs out; set it to `0` to require a manual answer. You can answer by clicking **Confirm**/**Cancel**, typing "yes"/"no", or pressing `Enter` in the panel. A rejected review cancels that action and pauses the task.

## Platform notes and permissions

### Windows

- Everything works out of the box: screen capture uses Electron's `desktopCapturer`, input uses a bundled PowerShell script that calls `user32.dll` (`SetCursorPos`, `SendInput`, `mouse_event`, `keybd_event`), and the double-Esc watcher uses a small PowerShell polling loop.
- No extra tools are needed. PowerShell 5.1 (included in Windows 10/11) is enough.

### Linux

- Screen capture uses Electron's `desktopCapturer`, which needs a working PipeWire portal (Wayland) or X11.
- **X11:** install `xdotool` (`sudo apt install xdotool`). This is the default and best-tested Linux backend for pointer, keyboard, and smooth movement.
- **Wayland:** capture needs `xdg-desktop-portal` (and a portal backend such as `xdg-desktop-portal-gnome` or `-kde`) plus PipeWire; the first capture shows a system share prompt. Input needs `ydotool` (pointer; run `ydotoold` and give your user `/dev/uinput` access, usually via a udev rule or the `input` group) and `wtype` (keyboard, needs the virtual-keyboard protocol in the compositor). Wayland input is best effort because the compositor controls pointer and keyboard access.
- Force a backend with the environment variable: `OPEN_SKYDIVE_BACKEND=x11` or `OPEN_SKYDIVE_BACKEND=wayland`.
- Global shortcuts are limited on many Wayland compositors; the HUD buttons always work. A global `Escape` shortcut often does not work on Wayland/GNOME; double-Esc still works while the panel or main window has focus, and the stop shortcut stops the task from anywhere.
- Quick check: `which xdotool` (X11) or `which ydotool wtype && echo $WAYLAND_DISPLAY` (Wayland). The app reports the active backend and missing tools in Settings → Platform capabilities.

### macOS

- Screen capture needs **Screen Recording** permission: System Settings → Privacy & Security → Screen Recording → enable Open Skydive (or Terminal during development), then restart the app.
- Mouse and keyboard control use [`cliclick`](https://github.com/BlueM/cliclick) (`brew install cliclick`) and need **Accessibility** permission for the app (or Terminal in development): System Settings → Privacy & Security → Accessibility.
- The microphone needs **Microphone** permission for voice mode.
- macOS builds are not signed or notarized; on first launch use right-click → Open, or `xattr -dr com.apple.quarantine "/Applications/Open Skydive.app"`.
- Install input tool: `brew install cliclick`.
- The Linux and macOS input backends are implemented but were developed and tested on Windows only.
- Builds: `npm run dist:mac` makes `.dmg` and `.zip` for both Apple Silicon (`arm64`) and Intel (`x64`).

### Global shortcuts

`Ctrl+Space` can collide with input-method switchers on some systems. Change it in Settings or use the fallback (`Ctrl+Shift+Space`) that the app tries automatically.

## Architecture

```
src/
  main/                      Electron main process (TypeScript, CommonJS via tsc)
    index.ts                 Windows, IPC, shortcuts, review gate, overlay state, usage, smoke check
    config.ts                ConfigStore: config.json, clamped values, masked API key, env fallback
    storage.ts               Text-only session transcript persistence (sessions.json)
    usage.ts                 Session budget meter (10/20/30/40% notices, 50/100% pauses)
    capture.ts               Electron screen capture (desktopCapturer), scaled and capped
    vision/
      frameDiff.ts           16×16 luma signature and difference helpers
      frameStream.ts         Continuous capture loop, change detection, heartbeat, frame waiters
    models/
      types.ts               ModelProvider, ChatMessage, ChatResult, TokenUsage
      openaiCompatible.ts    OpenAI / Ollama / llama.cpp / custom provider and error messages
    agent/
      prompt.ts              System prompt and JSON action protocol
      parse.ts               Lenient JSON reply parser, tool schema validation and aliases
      state.ts               Session state machine and double-Esc detector (500 ms window)
      risk.ts                Delete/send/payment/shell/model classification and review toggles
      agentLoop.ts           AgentSession: frames, model, actions, takeover, reviews, lifecycle states
    audit.ts                 In-memory security/activity audit log (persist is opt-in)
    platform/
      capabilities.ts        Platform capability and permission probe (Windows/macOS/X11/Wayland)
      input/                 InputExecutor + windows (PS script), macOS (cliclick), Linux (xdotool / ydotool+wtype)
      keywatch/              Global double-Esc watcher (Windows PowerShell; fallback elsewhere)
  preload/                   Context-isolated bridges for shell, panel, and overlay windows
  renderer/                  React 19 UI built by Vite (multi-page)
    shell/                   Main window: sessions, chat, live task bar, Settings dialog
    panel/                   Floating always-on-top control panel: text + voice, Stop/Resume, review bar
    overlay/                 Transparent click-through overlay: drawings, guides, on-screen text, review card
  shared/                    Shared types, defaults/clamping, bridge API types
tests/                       Node test runner unit tests
scripts/                     Build helpers (asset copy, clean)
```

How a task runs:

1. The shell or panel sends a goal. The main process creates a session, starts the `FrameStream`, and shows the overlay window.
2. `FrameStream` captures at the configured FPS, computes a luma signature, and delivers a JPEG only when the screen changed or a heartbeat is due. `AgentSession` waits for the newest frame (`waitForFrame`), sends the conversation plus the frame to the model, and parses one JSON object of actions.
3. Actions run through the platform input backend with smooth cursor movement paced by the cursor speed. Draw, guide, respond, style, and clear actions go to the overlay; say and respond also update the chat and panel. Fresh frames keep arriving between steps so the next turn sees the result of each action.
4. Risky keys and `request_confirmation` actions move the session to `awaiting_confirmation` and wait at the review gate. New instructions are added to the next frame's text header.
5. `finish`, Stop, or double-Esc ends the task (`completed` or `aborted`), hides the overlay, and halts any input in flight. The transcript is saved only if session logging is enabled.

Windows: the main window is a normal app window; the panel is a frameless, transparent, always-on-top window; the overlay covers the primary display, ignores mouse events, and becomes interactive only while the pointer is over a drawing's remove button or a review card.

## Privacy and data

- **Frames** are captured and compared in memory only. Nothing is written to disk unless you turn on "save the latest frame sent to the model" in Settings (it writes `latest.jpg` in the app data folder).
- **Audio** is recorded in memory, sent to your configured provider for transcription, and then discarded. It is never saved.
- **Text transcripts** are ephemeral by default. Nothing is written to `sessions.json` unless you turn on "Keep a text transcript" in Settings.
- **Settings** are stored in the app data folder:
  - Windows: `%APPDATA%\open-skydive\config.json`
  - macOS: `~/Library/Application Support/open-skydive/config.json`
  - Linux: `~/.config/open-skydive/config.json`
- The API key is never sent back to any window; the UI shows a mask.
- Your screen content, audio, and typed text go to the model and speech provider you choose. With local providers (Ollama, llama.cpp) they stay on your computer.

## Development

```bash
npm run typecheck        # tsc for main and renderer
npm test                 # compile and run unit tests (node:test)
npm run build            # main (tsc) + renderer (vite) + PowerShell assets
npm start                # build and run Electron
npm run smoke            # build and run a scripted Electron smoke check with screenshots
npm run verify           # typecheck + tests + smoke
```

Package with electron-builder:

```bash
npm run dist:win         # NSIS installer and portable .exe
npm run dist:linux       # AppImage and .deb
npm run dist:mac         # .dmg and .zip for arm64 and x64
npm run pack             # unpacked directory only (faster check)
```

Artifacts are written to `release/`. Build each platform on its own OS (or use the GitHub Actions workflow in `.github/workflows/build.yml`). The app icon comes from `build/icon.png` (512 px), generated from `build/icon.svg` with `npx electron scripts/render-icon.cjs`.

## License

MIT. See [LICENSE](LICENSE).
