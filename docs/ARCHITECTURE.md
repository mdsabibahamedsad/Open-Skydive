# Architecture & Decision Records

## ADR-001: Evolve Existing Electron + React + TypeScript Architecture
- **Status**: Accepted
- **Context**: The repository already contains a working, tested Electron 45 + React 19 + TypeScript + Vite 8 application with Windows/macOS/Linux input adapters, continuous luma-diff vision loop, click-through overlay, and `electron-builder` packaging. No Rust toolchain is installed in the current build environment.
- **Decision**: Evolve the existing Electron + React + TypeScript codebase in-place rather than rewriting from scratch in Tauri/Rust, preserving all existing functionality and tests while adding missing safety, capability-reporting, theming, and documentation layers.

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Electron Main Process (src/main/)                                       │
│  ├── index.ts          Windows (Shell, Panel, Overlay), IPC, Shortcuts  │
│  ├── config.ts         ConfigStore (clamped settings, env fallback)     │
│  ├── audit.ts          AuditLogger (redacted local security/action log) │
│  ├── usage.ts          UsageMeter (session cost & budget thresholds)    │
│  ├── storage.ts        SessionStore (opt-in text transcript storage)    │
│  ├── capture.ts        desktopCapturer (in-memory scaled JPEG frames)   │
│  ├── vision/           FrameStream + 16x16 luma diff & heartbeat        │
│  ├── models/           OpenAiCompatibleProvider (OpenAI/Ollama/llama)   │
│  ├── agent/            AgentSession (observe -> decide -> act -> verify)│
│  └── platform/         Capabilities, Input (Win/Mac/Linux), Keywatch    │
└───────────────┬──────────────────────┬───────────────────────┬──────────┘
                │ IPC (preload/shell)  │ IPC (preload/panel)   │ IPC (preload/overlay)
                ▼                      ▼                       ▼
        ┌───────────────┐      ┌───────────────┐      ┌───────────────────┐
        │ Shell Window  │      │ Floating Panel│      │ Click-Through     │
        │ (Chat, Hist,  │      │ (Type/Voice,  │      │ Overlay           │
        │  Settings)    │      │  Stop/Review) │      │ (Drawings, Guides)│
        └───────────────┘      └───────────────┘      └───────────────────┘
```

## Observe → Decide → Act → Verify Loop
1. **Observe**: `FrameStream` captures at `vision.fps` (1–10), computes a 16×16 luma signature, drops unchanged frames, and emits changed frames (or a static heartbeat).
2. **Decide**: `AgentSession` sends the newest frame + conversation + mid-task steering instructions to the configured `ModelProvider`.
3. **Act**: `parseJsonReply` extracts structured actions (`move`, `click`, `drag`, `scroll`, `type`, `press`, `draw`, `guide`, `respond`, `style`, `confirm`, `done`). Risky actions (`delete`, `send`, `payment`, `shell`, `model`) pause at the review gate.
4. **Verify**: The next captured frame reflects the desktop state after execution; physical mouse movement triggers user takeover.
