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

## クイックスタート（かんたん起動）

Windows なら [Releases](https://github.com/sakunokyumei/ShogiCast-Runner/releases) から `shogi-cast-runner.zip` を展開して **[StartModel.cmd](./StartModel.cmd) をダブルクリックするだけ** で使えます（Node.js 22.12 以降が必要です）。

1. 起動するとブラウザで **かんたん設定画面（`http://127.0.0.1:4175/`）** が開きます。
2. そのまま **「ShogiCast を開いて対局・解説する」** を押すと、`ShogiCast Alpha` に接続された状態で公開アプリが開きます（JSON 編集やコマンド入力は不要です）。
3. 手元の USI 将棋AI（やねうら王・水匠など）や Ollama を追加したい場合も、同じ設定画面から `ファイルを選ぶ` / 自動スキャン / 接続テストで登録し、再起動なしで反映できます。

開発環境からソースで起動する場合：

```sh
npm ci
npm run build
node dist/server.mjs --open
```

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
      "analyzeMs": 450,
      "options": { "Threads": 4, "USI_Hash": 512 }
    }
  ]
}
```

`analyzeMs` は通常解析で最善手を探す時間です。既定は450 msで、設定画面から50〜10,000 msに調整できます。本譜が最善手と異なる局面では、別途、本譜の着手後も探索します。

### つようら王11microを使う

1. [評価関数の配布元](https://yaneurao.fanbox.cc/posts/12761272)から11microを入手して展開します。やねうら王の USI 実行ファイルは `SFNN_ka2_2048_8_64_progress8` 対応版を用意してください。Linux での動作確認には、[やねうら王 c1b80ea](https://github.com/yaneurao/YaneuraOu/tree/c1b80eaa09fe13d5f12b1599d1ae4d53c224de30) を使用しました。
2. Runner の設定画面で実行ファイルを選び、評価関数を「つようら王11micro」に切り替えます。`nn.bin` と `progress.bin` があるフォルダを指定して登録します。
3. Runner が両ファイルの SHA-256、エンジンからの読み込み通知、初期局面の評価値を確認します。ShogiCast のエンジン選択欄に「つようら王11micro」が表示されます。

評価関数はやねうら王プロジェクトによる MIT ライセンスの配布物です。やねうら王本体は GPL-3.0 の別プロセスとして起動します。配布元のライセンス表示は、展開した評価ファイルと一緒に保管してください。 [評価関数のライセンス](https://yaneuraou.yaneu.com/2026/10/14/tsuyou-11-mini-micro-released-under-mit-license/) ・ [やねうら王のライセンス](https://github.com/yaneurao/YaneuraOu/blob/master/LICENSE)

### 方法 B: コマンドライン引数で直接指定する

```sh
node dist/server.mjs --usi ./engines/my-engine/engine.exe --usi-name "My Engine" --ollama-model qwen2.5:7b
```

---

## ShogiCast の「一局を深掘り」と連携する

接続した ShogiCast で「棋譜を解説」からサンプルを読み込み、「一局を深掘り」を開きます。Alpha を有効にすると次の機能が使えます。

- 「AI検討」で着手前後の静的評価を比較します。駒の損得、前進、玉の守り、敵玉への圧力の合計を先手視点で表示します。探索の評価や外部 USI の内部評価とは異なります。
- 「分岐対局」「創作TV」では攻撃型・守備型・駒得優先・初級型を選べます。軽量な1手評価に重みと乱数を加え、駒得優先は取り返しの危険を軽く扱い、初級型は離れた駒の利きを見落とします。実際の棋力を再現するものではありません。
- 「創作TV」では3局を生成します。静的評価が±150を超えて優勢側が入れ替わると5点、王手2点、駒取り1点、詰み20点で集計し、最高点の一局を返します。既定80手、最長160手で、終局や同一局面4回でも停止します。

すべて既存のループバック制限を適用する任意の JSON POST 拡張です。/v1/studio/inspect は sfen と usi から before・after・facts を返します。/v1/studio/move は sfen と style から usi を返します。/v1/studio/generate は black・white と任意の plies を受け取ります。棋風の指定は attack、fortress、greedy、novice のいずれかです。生成は同時に1件までです。/v1/commentary/generate で verifiedOnly を true にすると、合法手を再生して確認した文だけを許可します。

## 開発・検証・ベンチマーク

```sh
npm run check      # typecheck + Biome lint + Vitest + esbuild バンドル
npm run bench      # shogicast-alpha の探索速度ベンチマーク
npm run format     # コード整形
```

## ライセンス

[MIT](./LICENSE) · 盤面・SFEN/USI 処理には `tsshogi`（MIT）を使用しています。配布バンドルの先頭に両方の MIT ライセンス全文を収録しています。
