# ShogiCast-Runner

A standalone **ShogiCast Model Protocol v1 (`shogicast/v1`)** local model runner and search engine repository for [ShogiCast](https://sakunokyumei.github.io/ShogiCast/) ([GitHub](https://github.com/sakunokyumei/ShogiCast)) under the **MIT License**.

- **`shogicast-alpha` (Built-in, MIT)**: Standalone iterative deepening alpha-beta engine freed from the browser 80 KiB cap with a 1,048,576-entry transposition table and dedicated benchmark harness.
- **Generic BYO USI Bridge (MIT)**: Connects any locally installed USI Shogi engine over standard I/O (`shell: false`, zero bundled third-party binaries or evaluation weights).
- **Optional Ollama Commentary**: Forwards move/evaluation context to a local loopback Ollama instance.

[日本語](./README.md) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md) · [Example Config](./models.example.json)

## License Boundary (BYO Policy)

This repository is strictly **MIT-licensed** with a single runtime dependency (`tsshogi`, MIT). Both MIT license notices are included at the start of the distributed bundles. No third-party binaries (such as GPLv3 engines), NNUE weight files, or LLM weights are bundled or auto-downloaded. Users supply their own legally obtained USI binaries via local configuration (`models.json` or `--usi`).

## Quickstart (1-Click Setup UI)

Requires Node.js `>= 22.12.0`:

```sh
npm ci
npm run build
node dist/server.mjs --open
```

On Windows, extract `shogi-cast-runner.zip` from [GitHub Releases](https://github.com/sakunokyumei/ShogiCast-Runner/releases) and double-click [StartModel.cmd](./StartModel.cmd). It automatically opens `http://127.0.0.1:4175/`, where you can click **ShogiCast を開いて対局・解説する** to launch ShogiCast pre-connected, or add local USI engines and Ollama models visually without editing JSON files.

## CLI Options & Configuration

Copy [models.example.json](./models.example.json) to `models.json`, or pass CLI flags directly:

```sh
node dist/server.mjs --usi /path/to/usi-engine --usi-name "Custom USI" --ollama-model qwen2.5:7b
```

`analyzeMs` sets the main USI search time per position. Its default is 450 ms and the setup page accepts 50–10,000 ms. If a different move was played, the runner also searches the position after that move.

## Development

```sh
npm run check   # typecheck + Biome lint + Vitest + esbuild
npm run bench   # run shogicast-alpha node/NPS benchmark
npm run format  # format code with Biome
```
