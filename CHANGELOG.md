# Changelog

All notable changes to **ShogiCast-Runner** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-17

### Added
- **Standalone MIT Search Engine `shogicast-alpha` (`src/engine/`)**:
  - Freed from ShogiCast's browser 80 KiB cap with a 1,048,576-entry transposition table (`TT_SIZE = 1 << 20`), side-separated killer/countermove/history heuristics, and PVS/NMP/RFP/LMR search.
  - Added benchmark harness (`scripts/bench.mjs` via `npm run bench`).
- **Generic BYO USI Engine Bridge (`src/usi/usi-client.ts`, `src/usi/usi-adapter.ts`)**:
  - Spawns user-supplied local USI executables directly over stdin/stdout (`shell: false`, zero bundled third-party binaries or evaluation weights) with newline-injection validation, serialized search queue, `AbortSignal` → `stop` cancellation, Sente/Gote score & mate conversion, and actual-move loss calculation.
- **ShogiCast Model Protocol v1 Hub (`src/server.ts`, `src/config.ts`, `src/commentary/ollama.ts`)**:
  - Implements `shogicast/v1` endpoints (`/v1/models`, `/v1/engine/analyze`, NDJSON/SSE `/v1/engine/deep-search`, and optional loopback Ollama `/v1/commentary/generate`).
  - Supports `models.json` configuration (`models.example.json`), CLI flags (`--usi`, `--ollama-model`), and Windows 1-click launcher `StartModel.cmd`.
- **Tests, Security & CI**:
  - Added `tests/engine.test.ts`, `tests/usi-and-server.test.ts`, and `tests/fixtures/mock-usi.mjs`, plus GitHub Actions CI & automated tag Release workflows.

### Security
- Loopback-only HTTP bind (`127.0.0.1`), exact `Host` validation, explicit `Origin` allowlist + CORS / Private Network Access headers (`Origin: null` denied by default), 64 KiB body limit, `shell: false` local-only USI config, and loopback-only Ollama URL guard.
