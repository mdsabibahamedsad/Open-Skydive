# Open Skydive

**Open Skydive** is an open-source (**Apache-2.0**), cross-platform AI desktop computer-use and visual co-pilot for **Windows, macOS, and Linux**. It watches your screen in a continuous vision loop, listens to your voice and text, draws guides and annotations on top of your apps, and operates the mouse and keyboard in real time—while keeping you in control at every step.

Works with **OpenAI** vision/audio models, any **OpenAI-compatible** endpoint, and **local models** via **Ollama** or **`llama.cpp` server**.

---

## Download Apps (Windows, macOS, Linux)

Prebuilt installers and packages are built automatically via GitHub Actions for all three platforms:

| Platform | Package Formats | Download |
| --- | --- | --- |
| **Windows (10/11, x64)** | Installer (`Open Skydive Setup 2.0.0.exe`) & Portable (`Open Skydive 2.0.0.exe`) | [Download for Windows](https://github.com/mdsabibahamedsad/Open-Skydive/releases/latest) |
| **macOS (Apple Silicon / Intel)** | Disk Image (`.dmg`) & Archive (`.zip`) | [Download for macOS](https://github.com/mdsabibahamedsad/Open-Skydive/releases/latest) |
| **Linux (X11 / Wayland)** | AppImage (`.AppImage`) & Debian/Ubuntu (`.deb`) | [Download for Linux](https://github.com/mdsabibahamedsad/Open-Skydive/releases/latest) |

> **Tip:** You can also download the latest CI build artifacts directly from the [GitHub Actions](https://github.com/mdsabibahamedsad/Open-Skydive/actions) tab.

---

## Screenshots

### Main Workspace
![Open Skydive Workspace](docs/screenshots/workspace.png)

### Top Floating Assistant Panel (Expanded & Collapsed)
![Floating Panel Expanded](docs/screenshots/panel-expanded.png)

![Floating Panel Collapsed](docs/screenshots/panel-collapsed.png)

### Settings, Vision & Safety Controls
![Settings Dialog](docs/screenshots/settings.png)

---

## How Open Skydive Works

Inspired by OpenAI Skydive ([official announcement](https://openai.com/index/meet-skydive/) and live demos: [Demo 1](https://www.youtube.com/live/suIHOhNhgao?si=iAJG0jzknTMs6Mvd) · [Demo 2](https://youtu.be/PTuBIC_1tmc?si=odW_CWLULXcnwlKy)), Open Skydive replaces slow, turn-by-turn screenshot loops with a **continuous real-time observation & action loop**:

1. **User Input (Voice & Text)**: Give natural-language instructions by typing or speaking (`Ctrl+D` switches between Type and Voice mid-session). You can steer, correct, or interrupt at any moment—the newest instruction wins.
2. **Continuous Live Screen Vision**: `FrameStream` captures the desktop at 1–10 FPS, computes a 16×16 luma diff in memory, drops unchanged frames, and streams changed frames (plus a static heartbeat) to the vision model.
3. **Safety & Review Gate**: High-consequence actions (Delete keys/actions, Enter/Send, Payments, Shell/Terminal commands, and model-requested confirmations) pause for timed or manual user review. Moving your physical mouse immediately pauses automation (**User Takeover**), and `Esc` twice or `Ctrl+Alt+X` / `Cmd+Alt+X` aborts at once.
4. **Desktop Action & Glass Annotations**: Executes real mouse/keyboard actions (`Slow`, `Default`, `Fastest`) or draws click-through circles, arrows, highlights, and numbered step-by-step guides directly over your apps.
5. **Continuous Feedback**: Fresh frames keep arriving between actions so the agent sees the live result of every step and adjusts immediately.

---

## Key Features

- **Live Screen Vision Loop** — Captures the desktop at configurable FPS (1–10), scales frames, drops unchanged frames via 16×16 luma diff detection, and sends heartbeat frames on static screens. Frames stay in memory by default.
- **Voice & Text Steering** — Type in the main workspace or top floating panel, or switch to **Voice mode** (`Ctrl+D`) and speak. Voice mode has **Continuous** capture and **Push to talk** (hold the microphone button or hold `Space`), a microphone device picker, an input level meter, and spoken commands like "click the blue button instead", "slow down", "speed up", "pause", and "stop". Optional spoken replies have a mute button and stop at once when you speak or type. Interrupt or redirect mid-task anytime; the newest instruction wins.
- **Click-Through Visual Overlay ("Glass Annotations")** — Full-screen transparent overlay that draws circles, rectangles, arrows, text labels, numbered step-by-step guides, and timed on-screen responses. Colors, background opacity, and font size are customizable in Settings or by asking the agent.
- **Real Desktop Mouse & Keyboard Control** — Smooth cursor movement (`Slow`, `Default`, `Fastest`), click, double-click, right-click, drag, scroll, typing, and key combinations. Moving your physical mouse automatically pauses the agent (**User Takeover**) and resumes when you stop.
- **Safety & Human-in-the-Loop Reviews** —
  - Instant abort via **Stop** button, global stop shortcut (`Ctrl+Alt+X` / `Cmd+Alt+X`), or **Double-Esc** (`Esc` twice).
  - Timed confirmation pauses for **Delete** keys/actions, **Send/Submit** (`Enter`), **Payments**, **Shell/Terminal** commands, and **Model-requested confirmations**.
  - Local redacted **Security & Audit Log** (`audit.log.jsonl`, opt-in persistence) and **Platform Capability Registry** in Settings.
- **Light, Dark & System Themes** — One-click theme switcher in the sidebar footer and Settings.
- **Privacy First** — Zero retention by default: screenshots and microphone audio are never saved to disk unless explicitly enabled.

---

## Quick Start (From Source)

Requirements: **Node.js 20+** (tested on Node 22 & 26) and **npm**.

```bash
git clone https://github.com/mdsabibahamedsad/Open-Skydive.git
cd Open-Skydive
npm install
npm start
```

### Model Setup

Open **Settings** (gear icon in the bottom-left) and choose a provider:

| Provider | Base URL | Default Model | API Key |
| --- | --- | --- | --- |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o` | Required (or `OPENAI_API_KEY` env) |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `openai/gpt-4o` | Required |
| **Groq** | `https://api.groq.com/openai/v1` | `meta-llama/llama-4-scout-17b-16e-instruct` | Required |
| **Together AI** | `https://api.together.xyz/v1` | `meta-llama/Llama-3.2-11B-Vision-Instruct-Turbo` | Required |
| **Fireworks AI** | `https://api.fireworks.ai/inference/v1` | `accounts/fireworks/models/llama-v3p2-11b-vision-instruct` | Required |
| **Mistral AI** | `https://api.mistral.ai/v1` | `pixtral-12b-2409` | Required |
| **xAI (Grok)** | `https://api.x.ai/v1` | `grok-2-vision-1212` | Required |
| **Google Gemini (OpenAI-compatible)** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.0-flash` | Required |
| **Ollama (local)** | `http://127.0.0.1:11434/v1` | `qwen2.5vl:7b` | Not needed |
| **llama.cpp server (local)** | `http://127.0.0.1:8080/v1` | `local-model` | Not needed |
| **LM Studio (local)** | `http://127.0.0.1:1234/v1` | `local-model` | Not needed |
| **Custom OpenAI-compatible** | Your endpoint | Your model | Optional |

Example with a local Ollama model:

```bash
ollama pull qwen2.5vl:7b
ollama serve
```

When you open Settings, the app checks your CPU, memory, and NVIDIA GPU, suggests a vision model for your computer, and can download it through Ollama with a progress bar. Local servers expose `/v1/models` for health and model-list checks. If a local server is offline, the error says which server to start. For slow CPU or low-VRAM setups, lower FPS, scale, max width, JPEG quality, and "Recent frames per turn" in Settings. Image format can be JPEG (smaller, faster) or PNG (lossless, larger).

---

## Keyboard Shortcuts

| Action | Default |
| --- | --- |
| Show / focus the top floating panel | `Ctrl+Space` |
| Stop active task from anywhere | `Ctrl+Alt+X` (`Cmd+Alt+X` on macOS) |
| Switch between Type and Voice mode | `Ctrl+D` (inside panel) |
| Emergency abort | `Esc` twice (within 500 ms) |
| Approve pending review | `Enter` (inside panel when input is unfocused) |
| Push-to-talk (Voice mode) | Hold `Space` (when input is unfocused) |

---

## System & Permissions Check

Settings has a **System & Permissions Check** view. It detects the OS and display server (`Windows`, `macOS`, `Linux X11`, `Linux Wayland`) and checks screen capture, mouse and keyboard control, global shortcuts, the double-`Esc` watcher, the microphone, and the reachability of your configured model endpoint and local Ollama (`http://localhost:11434`). Each failed check shows short remediation steps.

- **macOS:** turn on Screen Recording and Accessibility for Open Skydive (or Terminal during development) in System Settings → Privacy & Security, then quit and reopen the app. Install `cliclick` with `brew install cliclick`.
- **Linux Wayland:** install `xdg-desktop-portal`, a portal backend, and PipeWire, then accept the screen-share prompt. For input, install `ydotool` and `wtype`, start `ydotoold`, and allow `/dev/uinput`. GNOME often blocks `wtype`; use an X11 session with `xdotool` for full control.
- **Linux X11:** `sudo apt install xdotool`, and make sure `DISPLAY` is set in the session that started the app.
- **Windows:** keep the target app in the foreground and at the same privilege level (UAC blocks input to elevated windows). Use the same display scaling on all monitors. Allow desktop apps in Microphone privacy settings for voice.
- **Local servers:** start `ollama serve` or `llama-server` before a task. Use **Run check again** after you fix a problem.

## Platform Notes & Permissions

- **Windows 10/11**: Works out of the box using Electron `desktopCapturer`, PowerShell `user32.dll` (`SendInput` / `SetCursorPos`), and the global double-`Esc` watcher.
- **macOS**: Requires **Screen Recording**, **Accessibility**, and **Microphone** permissions in *System Settings → Privacy & Security*, plus `cliclick` (`brew install cliclick`). Unsigned builds can be opened via right-click → **Open** or `xattr -dr com.apple.quarantine "/Applications/Open Skydive.app"`.
- **Linux**:
  - **X11**: Install `xdotool` (`sudo apt install xdotool`).
  - **Wayland**: Install `ydotool` and `wtype` (`sudo apt install ydotool wtype`) and run `ydotoold` with `/dev/uinput` access. Global shortcuts and overlay positioning depend on the compositor.

See [docs/PLATFORM_SUPPORT.md](docs/PLATFORM_SUPPORT.md) for the full capability matrix.

---

## Build & Automated Releases

```bash
npm run lint             # type checks for main, renderer, and tests
npm run typecheck
npm test
npm run build            # main + renderer + PowerShell assets
npm run verify           # typecheck + tests + smoke
npm run dist:win         # Windows installer and portable exe
npm run dist:linux       # Linux AppImage and deb
npm run dist:mac         # macOS dmg and zip (arm64 + x64)
```

`.github/workflows/build.yml` builds on every push and pull request. `.github/workflows/release.yml` runs lint, typecheck, and unit tests, then packages **Windows x64**, **Linux x64 and arm64** (AppImage and deb), and **macOS arm64 and x64** (dmg and zip). Push a tag like `v2.0.1` (or run the workflow by hand) to upload the artifacts and publish a GitHub release.

## Documentation

- [Architecture & ADRs](docs/ARCHITECTURE.md)
- [Installation Guide](docs/INSTALLATION.md)
- [Development Guide](docs/DEVELOPMENT.md)
- [Platform Support & Limitations](docs/PLATFORM_SUPPORT.md)
- [Privacy Policy & Controls](docs/PRIVACY.md)
- [Security Architecture](docs/SECURITY.md)
- [Provider Development](docs/PROVIDER_DEVELOPMENT.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md) · [Security Policy](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

---

## License

Licensed under the **Apache License 2.0**. See [LICENSE](LICENSE) for details.
