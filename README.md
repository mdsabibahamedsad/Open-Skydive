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

## Key Features

- **Live Screen Vision Loop** — Captures the desktop at configurable FPS (1–10), scales frames, drops unchanged frames via 16×16 luma diff detection, and sends heartbeat frames on static screens. Frames stay in memory by default.
- **Voice & Text Steering** — Type in the main workspace or top floating panel, or switch to **Voice mode** (`Ctrl+D`) and speak. Interrupt or redirect mid-task anytime; the newest instruction wins. Optional spoken replies.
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
| **Ollama (local)** | `http://127.0.0.1:11434/v1` | `qwen2.5vl:7b` | Not needed |
| **llama.cpp server (local)** | `http://127.0.0.1:8080/v1` | `local-model` | Not needed |
| **Custom OpenAI-compatible** | Your endpoint | Your model | Optional |

Example with a local Ollama model:

```bash
ollama pull qwen2.5vl:7b
ollama serve
```

---

## Keyboard Shortcuts

| Action | Default |
| --- | --- |
| Show / focus the top floating panel | `Ctrl+Space` |
| Stop active task from anywhere | `Ctrl+Alt+X` (`Cmd+Alt+X` on macOS) |
| Switch between Type and Voice mode | `Ctrl+D` (inside panel) |
| Emergency abort | `Esc` twice |
| Approve pending review | `Enter` (inside panel when input is unfocused) |

---

## Platform Notes & Permissions

- **Windows 10/11**: Works out of the box using Electron `desktopCapturer`, PowerShell `user32.dll` (`SendInput` / `SetCursorPos`), and the global double-`Esc` watcher.
- **macOS**: Requires **Screen Recording**, **Accessibility**, and **Microphone** permissions in *System Settings → Privacy & Security*, plus `cliclick` (`brew install cliclick`). Unsigned builds can be opened via right-click → **Open** or `xattr -dr com.apple.quarantine "/Applications/Open Skydive.app"`.
- **Linux**:
  - **X11**: Install `xdotool` (`sudo apt install xdotool`).
  - **Wayland**: Install `ydotool` and `wtype` (`sudo apt install ydotool wtype`) and run `ydotoold` with `/dev/uinput` access. Global shortcuts and overlay positioning depend on the compositor.

See [docs/PLATFORM_SUPPORT.md](docs/PLATFORM_SUPPORT.md) for the full capability matrix.

---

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
