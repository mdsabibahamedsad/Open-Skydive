# Privacy Policy & Controls

- **Zero-retention by default**: Screen frames and microphone audio stay in memory only and are discarded immediately after processing.
- **Opt-in transcript**: `saveTranscript` is off by default; when enabled, only text messages are stored in `sessions.json`.
- **Opt-in debug frame**: `saveFrames` is off by default.
- **Opt-in audit log**: `saveAuditLog` is off by default; when enabled, entries are secret-redacted before writing to `audit.log.jsonl`.
- **Local models**: Supports Ollama and `llama.cpp` server on `127.0.0.1` so screen data never leaves your machine.
