# Security Architecture

1. **Context Isolation**: All Electron renderer windows (`shell`, `panel`, `overlay`) run with `contextIsolation: true`, `nodeIntegration: false`, and strict preload bridges (`src/preload/`).
2. **API Key Protection**: Keys are stored in the local `config.json` (or read from `OPENAI_API_KEY` env var without writing to disk) and masked (`••••••••`) in all IPC snapshots sent to renderers.
3. **Secret Redaction**: `redactSecrets()` in `src/main/audit.ts` strips `sk-*` keys, `Bearer` tokens, and `API_KEY=`/`SECRET=`/`TOKEN=` assignments from audit logs.
4. **Human-in-the-Loop Risk Gate**: `src/main/agent/risk.ts` classifies Delete, Send/Submit, Payment, Shell/Terminal, and Model-requested confirmations, pausing execution at the review gate.
5. **User Priority & Abort**: Physical mouse movement pauses the agent automatically; `Esc Esc` and the global stop shortcut terminate the session immediately.
