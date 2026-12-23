# Security Policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private reporting form instead:
<https://github.com/Shadojus/open-holidays-calendar/security/advisories/new>

## Scope and design

- No runtime dependencies in the Node.js and Python packages.
- No secrets, accounts, file writes or shell commands at runtime. The MCP server speaks stdio only and opens no port.
- The REST server binds to `127.0.0.1` by default.
- Network access happens only when live mode is requested, only over HTTPS and only to an allowlist of public holiday sources. Redirects, response time and response size are limited.
- The package is distributed through this repository only. It is not published on npm or PyPI.
