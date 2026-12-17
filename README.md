# ShogiCast-Runner

**ShogiCast**（https://sakunokyumei.github.io/ShogiCast/ / [GitHub](https://github.com/sakunokyumei/ShogiCast)）に接続して使える、**`shogicast/v1` プロトコル準拠のローカルモデルランナー＆自作探索エンジン** リポジトリです（MIT OSS）。

- **自作エンジン `shogicast-alpha`（同梱・MIT）**: ブラウザ版 80 KiB の容量制約から独立させ、置換表を 1,048,576 エントリへ拡張したスタンドアロン探索エンジン。
- **汎用 BYO USI ブリッジ（同梱・MIT）**: お手元の USI 将棋エンジンを標準入出力経由で接続（他者のバイナリや評価関数ファイルは一切同梱しません）。
- **ローカル LLM 解説連携（任意）**: ローカルで起動中の Ollama に接続して日本語大盤解説の掛け合いを生成。

[English](./README.en.md) · [変更履歴](./CHANGELOG.md) · [コントリビューション](./CONTRIBUTING.md) · [セキュリティ](./SECURITY.md) · [行動規範](./CODE_OF_CONDUCT.md) · [設定サンプル](./models.example.json)

---

## ライセンス境界と安全性（BYO 方針）

このリポジトリ本体は **MIT License** で公開されており、実行時依存も `tsshogi`（MIT）のみです。

- やねうら王（GPLv3）や水匠の評価関数ファイル（再配布条件あり）など、第三者のエンジンバイナリ・評価関数・LLM モデルは **一切同梱・自動ダウンロードしません**。
- 利用者ご自身が正規の配布元から取得・導入した USI エンジンを、`models.json` や `--usi` オプションでローカルパス指定して標準の USI インターフェース越しに呼び出す **BYO（Bring Your Own Engine）設計** です。

---

## クイックスタート

Node.js **22.12 以降**が必要です。

```sh
npm ci
npm run build
npm start
```

Windows ではビルド後に [StartModel.cmd](./StartModel.cmd) をダブルクリックするだけで起動できます（[Releases](https://github.com/sakunokyumei/ShogiCast-Runner/releases) から配布アーカイブを展開してそのまま実行することも可能です）。

1. `npm start`（既定 `http://127.0.0.1:4175`）を起動します。
2. [ShogiCast](https://sakunokyumei.github.io/ShogiCast/) を Chrome / Edge で開き、右上の **「ローカルモデル」** から `http://127.0.0.1:4175` に接続します（コンソールに表示される `?model-server=...` リンクからの 1 クリック接続にも対応）。
3. 「対局する」や「一局解説」で `ShogiCast Alpha` や登録した USI エンジンをそのまま選べます。

---

## 手元の USI エンジンや Ollama を繋ぐ

### 方法 A: `models.json` を作る

[models.example.json](./models.example.json) をコピーして `models.json` を作成します（`models.json` と `engines/` は `.gitignore` 済みです）。

```json
{
  "port": 4175,
  "ollama": { "url": "http://127.0.0.1:11434", "model": "qwen2.5:7b" },
  "engines": [
    {
      "id": "my-usi",
      "name": "My USI Engine",
      "path": "./engines/my-engine/engine.exe",
      "analyzeMs": 300,
      "options": { "Threads": 4, "USI_Hash": 512 }
    }
  ]
}
```

### 方法 B: コマンドライン引数で直接指定する

```sh
node dist/server.mjs --usi ./engines/my-engine/engine.exe --usi-name "My Engine" --ollama-model qwen2.5:7b
```

---

## 開発・検証・ベンチマーク

```sh
npm run check      # typecheck + Biome lint + Vitest + esbuild バンドル
npm run bench      # shogicast-alpha の探索速度ベンチマーク
npm run format     # コード整形
```

## ライセンス

[MIT](./LICENSE) · 盤面・SFEN/USI 処理には `tsshogi`（MIT）を使用しています。
