# Development Guide

## Scripts
- `npm run build`: Compile `src/main` (`tsc`), `src/renderer` (`vite`), and copy PowerShell assets.
- `npm run typecheck`: Strict TypeScript check for main and renderer.
- `npm test`: Compile and run unit tests (`node --test`).
- `npm run smoke`: Launch Electron in `--smoke` mode and verify Shell, Panel, and Overlay render cleanly.
- `npm run verify`: Run `typecheck`, `test`, and `smoke` in sequence.
- `npm run dist:win` / `dist:linux` / `dist:mac`: Package installers via `electron-builder`.

## Troubleshooting
- **PowerShell execution on Windows**: Bundled `.ps1` scripts are copied to `dist/main/platform/...` by `scripts/copy-assets.mjs`. Always run `npm run build` before `electron .`.
- **`Ctrl+Space` conflict**: Change the panel shortcut in Settings if your IME or desktop environment reserves `Ctrl+Space`.
