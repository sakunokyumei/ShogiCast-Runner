# Security Policy

## Security Boundaries

- **Loopback-Only HTTP**: `createModelsHubServer` binds strictly to `127.0.0.1` and enforces an exact `Host` header match (`127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`). Do not expose this server to a LAN or public internet via reverse proxies.
- **Explicit Origin Allowlist + PNA**: Only `https://sakunokyumei.github.io`, local `http://` loopback origins, and configured `SHOGICAST_ALLOW_ORIGINS` are accepted. Requests with `Origin: null` (`file://`) are rejected (`403`) unless `--allow-null-origin` is explicitly set. Chrome/Edge Private Network Access preflights (`Access-Control-Request-Private-Network: true`) are answered cleanly.
- **USI Subprocess Safety**:
  - Engine executables are only configured locally via `models.json` or CLI `--usi` (never accepted from HTTP requests).
  - Child processes are spawned directly (`shell: false`), and all USI strings (`position`, `setoption`) reject control characters (`\r`, `\n`, `\0`) to prevent command injection.
- **Ollama URL Guard**: External LLM commentary URLs are restricted strictly to credential-free `http://` loopback addresses.

## Reporting a Vulnerability

Do not open public issues with exploit payloads, credentials, or personal paths. Report privately via GitHub Security Advisories if enabled on the repository.
