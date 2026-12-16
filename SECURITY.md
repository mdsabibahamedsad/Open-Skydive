# Security Policy

## Supported Versions
Security fixes are applied to the latest release on `main`.

## Reporting a Vulnerability
Please report security vulnerabilities responsibly via GitHub Security Advisories or by opening a private report to the maintainers at https://github.com/mdsabibahamedsad/Open-Skydive/security. Do not post exploit details or API keys in public issues.

## Security Design Principles
- **Zero-retention defaults**: Screenshots and audio are processed in memory and are not written to disk unless explicitly enabled by the user.
- **Human-in-the-loop**: Delete, send/submit, payment, shell/terminal, and model-requested confirmations pause at a review gate.
- **Immediate abort**: Double-`Esc` (Windows & in-app) and global stop shortcuts terminate active sessions immediately; physical mouse movement pauses automation.
- **Secret redaction**: API keys and bearer tokens are redacted in logs and masked in renderer IPC payloads.
