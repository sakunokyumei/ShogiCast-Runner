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

## Engine lab

Open **AI開発室** at `/setup/lab` for automated paired games, self-play, opening statistics and evaluation tuning. Use ShogiCast for human play, replay, spectating and commentary. Export KIF for ShogiCast or JSON for analysis. The same-origin lab can use Alpha or registered USI engines. It creates up to four parallel games, with a separate process per external engine seat. Limit USI threads and hash size accordingly.

- Choose standard, attack, fortress or ranging rook, or select the same player twice for self-play. The eight starting lines rotate in pairs with reversed colors. Limits are 1–500 pairs, 20–10,000 ms per move and 16–320 plies. Draws count half. Games reaching the ply limit without a result are excluded from scores. Opening counts include scripted moves up to ply 24. The 27-point declaration is automatic.
- Finished games are saved in `.runner-lab/` beside the config. Resume replays unfinished games from their starting lines. Use the same Runner version and USI configuration. Engine binaries are not fingerprinted. Timed results may vary.
- A finished batch with at least six decisive games of at least 16 plies across three starting families can train bounded logistic weights for king guard, pressure, reserves and rook placement. One family is held out. Lower prediction error does not guarantee stronger play. Compare the candidate against standard in a fresh batch. Return to the source batch to select it again.
- Explicitly enable a profile to expose a separate `shogicast-lab` engine to ShogiCast. Reconnect to refresh the list. Default Alpha stays available. No automatic deployment.
- Run `node dist/server.mjs --alpha-usi` for a standalone stdin/stdout engine without HTTP. The USI option `Style` supports `standard`, `attack`, `fortress` and `ranging`. Timed search, depth up to 20, infinite search and stop are supported. No ponder, MultiPV or dedicated mate solver.

## CLI Options & Configuration

Copy [models.example.json](./models.example.json) to `models.json`, or pass CLI flags directly:

```sh
node dist/server.mjs --usi /path/to/usi-engine --usi-name "Custom USI" --ollama-model qwen2.5:7b
```

`analyzeMs` sets the main USI search time per position. Its default is 450 ms and the setup page accepts 50–10,000 ms. If a different move was played, the runner also searches the position after that move.

### TsuyouraOu 11 micro

Extract the [11 micro weights](https://yaneurao.fanbox.cc/posts/12761272) and obtain a YaneuraOu USI executable built for `SFNN_ka2_2048_8_64_progress8`. In the setup page, select the executable, choose **つようら王11micro**, and enter the directory containing `nn.bin` and `progress.bin`. The runner verifies the hashes, checks that the engine loads both files, and searches the starting position before registering the engine.

The YaneuraOu project distributes the weights under the MIT license. The GPL-3.0 engine runs as a separate local process. Keep the upstream license notice alongside the extracted weights. [Weight license announcement](https://yaneuraou.yaneu.com/2026/10/14/tsuyou-11-mini-micro-released-under-mit-license/) · [Engine license](https://github.com/yaneurao/YaneuraOu/blob/master/LICENSE)

## Development

```sh
npm run check   # typecheck + Biome lint + Vitest + esbuild
npm run bench   # run shogicast-alpha node/NPS benchmark
npm run format  # format code with Biome
```

## Story Studio

The optional studio endpoints provide static score components, four lightweight play styles and bounded exhibition generation for ShogiCast. Verified-only commentary accepts sentences reproduced from a legal move. No additional models or dependencies are required.
