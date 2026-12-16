# Phase 0 — Repository Audit

## 1. Local Workspace & Remote
- **Local workspace**: `d:\open skydive` (no local `.git` directory).
- **Remote repository**: `https://github.com/mdsabibahamedsad/Open-Skydive.git` (HEAD `d7a8ca5bc7a1fd527c9774b8b2ca824ee0a20237` on `main`).
- **License**: Previously `MIT` in `LICENSE` and `package.json`; updated to `Apache-2.0`.

## 2. Toolchain & Dependencies
- **Node.js**: `v26.8.1`, **npm**: `11.19.0`, **Git**: `2.53.0.windows.1`.
- **Rust / Tauri**: `rustup` is present without an installed toolchain (`no installed toolchains`); `tauri` CLI is not installed.
- **Installed Node Stack**: Electron `^45.7.0`, React `^19.3.1`, TypeScript `^7.0.2`, Vite `^8.4.4`, `electron-builder` `^26.18.0`.

## 3. Existing Codebase Inventory
- **Main Process (`src/main/`)**:
  - `index.ts`: Window lifecycle (Shell, Panel, Overlay), IPC, global shortcuts, review gate, usage meter, `--smoke` check.
  - `agent/`: `agentLoop.ts`, `parse.ts`, `prompt.ts`, `risk.ts`, `state.ts`.
  - `vision/`: `frameDiff.ts` (16×16 luma signature & diff), `frameStream.ts` (adaptive FPS + heartbeat).
  - `models/`: `types.ts`, `openaiCompatible.ts` (OpenAI, Ollama, llama.cpp, custom).
  - `platform/input/`: `windows.ts` (PowerShell `user32.dll`), `macos.ts` (`cliclick`), `linux.ts` (`xdotool` / `ydotool`+`wtype`).
  - `platform/keywatch/`: `windows.ts` (global double-Esc watcher).
- **Preload (`src/preload/`)**: Context-isolated bridges for `shell`, `panel`, `overlay`.
- **Renderer (`src/renderer/`)**: React 19 + Vite multi-page (`shell`, `panel`, `overlay`).
- **Tests (`tests/`)**: `agent.test.ts`, `services.test.ts`, `vision.test.ts` (34 unit tests).

## 4. Gaps Identified
1. **Platform Capability Registry**: No structured runtime report of available/missing OS backends, permissions, and limitations.
2. **Audit Log & Secret Redaction**: No structured local audit trail for tool calls, reviews, and high-consequence actions.
3. **Theme System**: No light/dark/system theme switcher across Shell and Panel.
4. **Permissions & About UI**: Settings lacked dedicated Platform Capabilities / Permissions status and About Open Skydive views.
5. **Governance & Docs**: Missing `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `docs/*` guides.
