# Changelog

All notable changes to **ShogiCast-Runner** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-30

### ShogiCast との接続
- かんたん設定画面で、ブラウザからのモデル一覧の取得状況を確認できます。Runner が応答しなくなったときも画面上でお知らせします。
- 「接続先をコピー」で、ポートを変更した場合も開いている ShogiCast にアドレスを貼り付けられます。
- ShogiCast v1.9.0 で棋譜を開いている場合は、そのタブに戻って「ローカルモデル」から接続してください。接続後はタブに戻るとモデル一覧が自動更新されます。

## [0.4.0] - 2026-12-27

- Added a local engine lab for paired self-play and BYO USI matches, parallel game workers, persistent history, restartable batches, KIF and JSON exports, and opening statistics.
- Added four evaluation profiles and bounded outcome-based fitting with a held-out opening family. Profiles can be enabled as a separate ShogiCast engine.
- Moved Alpha deep search off the HTTP thread. Updated capture pruning, root move search and short-clock fallback. Added standalone USI mode and a packaged engine integration check.
- Kept replay, user play and commentary presentation in ShogiCast. Existing shogicast/v1 clients require no frontend changes.

## [0.3.0] - 2026-12-25

### Added

- Alpha の静的評価内訳、4種類の棋風による分岐対局と創作棋譜生成、盤面から再構成できる文に限定した外部実況に対応しました。ShogiCast の「一局を深掘り」から利用できます。
- 設定画面でつようら王11microを登録できます。評価ファイルの SHA-256、エンジンによる読み込み、初期局面の評価値を登録前に確認します。

### Changed

- 外部 USI エンジンの通常解析時間は既定で450 msです。設定画面からエンジンごとに調整できます。
- 開発用の TypeScript と Vitest、CI・配布で使う GitHub Actions を更新しました。

### Fixed

- 外部 USI エンジンが途中経過、上下界、複数候補を出しても、最終手と対応する主候補の確定評価を使います。

## [0.2.1] - 2026-12-17

### Changed

- Ollama の実況は、ShogiCast から渡された盤面の事実と直近の指し手を使って解説を生成します。従来のリクエストでも利用できます。
- 配布バンドルに ShogiCast-Runner と tsshogi の MIT ライセンス全文を収録しました。

## [0.2.0] - 2026-12-17

### Added
- **非エンジニア向け「かんたん設定画面（Web UI）」（`src/setup-ui.ts`, `src/setup-helpers.ts`, `src/server.ts`）**：
  - `StartModel.cmd`（`--open`）を起動するとブラウザで `http://127.0.0.1:4175/` が自動で開き、①「ShogiCast を開いて対局・解説する」ボタン（接続済み URL）、② `engines/` フォルダ自動スキャン・Windows「ファイルを選ぶ」ダイアログ・接続テスト＆名前自動取得・Threads / USI_Hash プルダウン選択、③ Ollama モデル自動検出＆保存が画面操作だけで完結します。
  - 設定の追加・削除・変更時に `models.json` へ保存してサーバー再起動なしで即時ホットリロードします。

### Security
- セットアップ画面および `/setup/*` API に対して厳格な同一オリジン検査（`Origin` が自ポートのループバックと一致しない場合は `https://sakunokyumei.github.io` 由来を含めすべて `403`、CORS ヘッダ非付与）を適用し、外部サイトから設定画面を操作できないよう隔離しました。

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
