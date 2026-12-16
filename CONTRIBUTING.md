# Contributing to Open Skydive

Thank you for contributing to Open Skydive!

## Development Setup
1. Install Node.js 20+ (tested on Node 26) and npm.
2. Clone the repository and install dependencies:
   ```bash
   git clone https://github.com/mdsabibahamedsad/Open-Skydive.git
   cd Open-Skydive
   npm install
   ```
3. Run the verification suite before and after your changes:
   ```bash
   npm run verify
   ```

## Guidelines
- Keep TypeScript strict (`npm run typecheck` must pass with 0 errors).
- Add or update unit tests in `tests/` for any behavioral change.
- Never commit API keys, tokens, or user data.
- Document any OS-specific behavior or limitations in `docs/PLATFORM_SUPPORT.md`.
- All contributions are licensed under the **Apache License 2.0**.
