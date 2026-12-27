# Security Policy

## Security Boundaries

- **Loopback-Only HTTP**: `createModelsHubServer` binds strictly to `127.0.0.1` and enforces an exact `Host` header match (`127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`). Do not expose this server to a LAN or public internet via reverse proxies.
- **Same-Origin Setup Isolation**: The local setup UI (`GET /` and `/setup/*`) enforces strict same-origin (`Origin` must match `http://<Host>` when present, rejecting all cross-origin sites including GitHub Pages with `403`) and never emits CORS headers on setup routes.
- **Explicit Origin Allowlist + PNA**: Protocol routes (`/v1/*`) only accept `https://sakunokyumei.github.io`, local `http://` loopback origins, and configured `SHOGICAST_ALLOW_ORIGINS`. Requests with `Origin: null` (`file://`) are rejected (`403`) unless `--allow-null-origin` is explicitly set. Chrome/Edge Private Network Access preflights (`Access-Control-Request-Private-Network: true`) are answered cleanly.
- **USI Subprocess Safety**:
  - Engine paths are configured through local setup, `models.json` or CLI `--usi`. Tournament requests select registered IDs only. The same-origin lab stores game records and evaluation weights in `.runner-lab/`. Treat this directory as local user data.
  - Child processes are spawned directly (`shell: false`), and all USI strings (`position`, `setoption`) reject control characters (`\r`, `\n`, `\0`) to prevent command injection.
- **Ollama URL Guard**: External LLM commentary URLs are restricted strictly to credential-free `http://` loopback addresses.

## Reporting a Vulnerability

Do not open public issues with exploit payloads, credentials, or personal paths. Report privately via GitHub Security Advisories if enabled on the repository.
