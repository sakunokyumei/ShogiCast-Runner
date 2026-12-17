# ShogiCast-Runner

A standalone **ShogiCast Model Protocol v1 (`shogicast/v1`)** local model runner and search engine repository for [ShogiCast](https://sakunokyumei.github.io/ShogiCast/) ([GitHub](https://github.com/sakunokyumei/ShogiCast)) under the **MIT License**.

- **`shogicast-alpha` (Built-in, MIT)**: Standalone iterative deepening alpha-beta engine freed from the browser 80 KiB cap with a 1,048,576-entry transposition table and dedicated benchmark harness.
- **Generic BYO USI Bridge (MIT)**: Connects any locally installed USI Shogi engine over standard I/O (`shell: false`, zero bundled third-party binaries or evaluation weights).
- **Optional Ollama Commentary**: Forwards move/evaluation context to a local loopback Ollama instance.

[日本語](./README.md) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md) · [Example Config](./models.example.json)

## License Boundary (BYO Policy)

This repository is strictly **MIT-licensed** with a single runtime dependency (`tsshogi`, MIT). No third-party binaries (such as GPLv3 engines), NNUE weight files, or LLM weights are bundled or auto-downloaded. Users supply their own legally obtained USI binaries via local configuration (`models.json` or `--usi`).

## Quickstart

Requires Node.js `>= 22.12.0`:

```sh
npm ci
npm run build
npm start
```

On Windows, you can launch [StartModel.cmd](./StartModel.cmd) (also included in [GitHub Releases](https://github.com/sakunokyumei/ShogiCast-Runner/releases)). Then open https://sakunokyumei.github.io/ShogiCast/ in Chrome or Edge, click **ローカルモデル**, and connect to `http://127.0.0.1:4175`.

## CLI Options & Configuration

Copy [models.example.json](./models.example.json) to `models.json`, or pass CLI flags directly:

```sh
node dist/server.mjs --usi /path/to/usi-engine --usi-name "Custom USI" --ollama-model qwen2.5:7b
```

## Development

```sh
npm run check   # typecheck + Biome lint + Vitest + esbuild
npm run bench   # run shogicast-alpha node/NPS benchmark
npm run format  # format code with Biome
```
