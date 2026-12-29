# ShogiCast-Runner

**ShogiCast**（https://sakunokyumei.github.io/ShogiCast/ / [GitHub](https://github.com/sakunokyumei/ShogiCast)）に接続して使える、**`shogicast/v1` プロトコル準拠のローカルモデルランナー＆自作探索エンジン** リポジトリです（MIT OSS）。

- **AI開発室**　自動対抗戦、自己対局、戦型別の成績、序盤の定跡統計、評価関数の学習をローカルで実行。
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

すでに ShogiCast を開いている場合は、元のタブの「ローカルモデル」から接続できます。ポートを変更した場合は Runner の「接続先をコピー」を使ってください。設定画面にはブラウザが最後にモデル一覧を要求した時刻からの経過が表示されます。ShogiCast が背面にある間は確認が止まるので、接続状態は ShogiCast のタブに戻って確認してください。

開発環境からソースで起動する場合：

```sh
npm ci
npm run build
node dist/server.mjs --open
```

---

## AI開発室で対局と学習を回す

**Runner** はエンジンの実行・比較・学習を担当します。**ShogiCast** は人との対局、盤面の再生、観戦、実況解説を担当します。AI開発室では棋譜を KIF として渡し、評価設定は `shogicast/v1` の独立したモデルとして渡せます。

1. 設定画面から「AI開発室を開く」を押します。既定のアドレスは [http://127.0.0.1:4175/setup/lab](http://127.0.0.1:4175/setup/lab) です。
2. 最初は A を「標準」、B を「攻撃型」、開始局面を「全戦型を順番に巡回」、対戦ペア数を **8** にすると、全8戦型を先後交代で16局試せます。同じAIを両方に指定すると自己対局になります。外部USIも登録後に選べます。
3. 対局ごとの KIF を保存し、ShogiCast の「棋譜を解説」で開けます。JSONには対局条件、各局のUSI手順、結果、定跡統計、学習済みなら候補も含まれます。定跡統計は対抗戦ごとに最初の24手を対象とし、盤面・手番・持ち駒が同じ局面をまとめます。固定の開始手順も含むため、出現数はAIの選好とは限りません。
4. 完了後、16手以上の決着局が6局以上かつ開始戦型が3種類以上なら「候補を学習」を押せます。学習元の履歴を選び、Aに学習候補、Bに標準を指定して新しい対戦で検証します。学習元を開き直せば候補を再選択できます。
5. 使いたい棋風や学習候補を「モデルを追加・更新」で有効にします。ShogiCast のタブに戻ると `shogicast-lab` が選べます。表示されない場合は「接続 / 更新」を押してください。通常解析は300 ms、深読みは指定予算で探索します。「解除」で元の構成に戻せます。標準の `shogicast-alpha` は上書きされません。USIのIDが `shogicast-lab` と重なる場合は追加できません。

### 計測条件

- 1回の対抗戦は1〜500ペア、1手20〜10,000 ms、開始手順を含め16〜320手。上限に達した未決着局は得点率と学習から除外します。引分は0.5点です。詰み・合法手なし・投了・同一局面4回・連続王手の千日手・27点法の入玉宣言条件を判定し、宣言可能なら自動で勝ちとします。USIの不正な着手や通信エラーでは対抗戦を中断し、勝敗を付けません。
- Alpha の棋風は玉の守り、敵玉への圧力、持ち駒の使いやすさ、自陣の飛車位置に対する重みで変化します。振り飛車党も必ず飛車を振るわけではありません。時間切れで深さ1を完了できない場合は、1手詰めを優先した静的評価で代替手を選びます。対抗戦は実時間制であり、同じ条件でも結果は変わります。
- 学習は12手目から4手ごとに終局直前を除いて抽出し、駒価値と位置評価を固定して勝敗を予測するロジスティック回帰で4つの重みを調整します。開始戦型のうち一覧で最後の対象戦型を丸ごと検証用に残し、平均二乗誤差を表示します。予測精度と対局の勝率は別に評価してください。
- 同時対局は利用可能CPU数から1を引いた数を目安に1〜4局。外部USIは各局・各陣営に専用プロセスを起動するため、エンジン側の Threads とハッシュメモリに注意してください。ShogiCast の深読み用には別に最大2つの探索ワーカーがあります。
- 設定ファイル横の `.runner-lab/` に対局単位で保存します。中断・再起動後は履歴を選んで「未完了局を再開」を押すと未完了局を最初から指し直します。対局途中の局面は保存しません。Runnerのバージョンや対象USIの登録内容を変更した場合は、新規対抗戦を開始してください。外部エンジンのファイル自体の変更は検知しません。実行中の設定変更は中断後に行ってください。

### Alpha を単独の USI エンジンとして使う

```sh
node dist/server.mjs --alpha-usi
```

HTTP サーバーを起動せず、標準入出力で動作します。引数を設定できるGUIでは実行ファイルに Node.js、引数に `dist/server.mjs` の絶対パスと `--alpha-usi` を指定します。起動後の入力例です。

```text
usi
setoption name Style value ranging
isready
usinewgame
position startpos moves 7g7f 3c3d
go movetime 1000
```

`Style` は `standard` / `attack` / `fortress` / `ranging`。通常の `go`、持ち時間・秒読み・加算、`depth`（最大20）、`infinite` と `stop`、`quit` に対応します。詰将棋専用探索、先読み（ponder）、MultiPV は未対応です。学習候補の利用は HTTP の Lab モデル経由です。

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
npm run check      # 型・静的検査、単体テスト、ビルド、別プロセスでのAlpha USI接続テスト
npm run bench      # shogicast-alpha の探索速度ベンチマーク
npm run compare -- 32 50   # v0.3.0との先後交代32ペア、1手50 ms
npm run format     # コード整形
```

比較には v0.3.0 のコミット `57dee2d` を含むローカルGit履歴が必要です。作業ツリーを切り替えずに両版の深読みを比較し、各局の着手・完了深度の合計・結果が得られなかった回数を `dist/comparison-*.json` に残します。旧版に本譜の指定が必要なため両版に同じ列挙順の先頭の合法手を入力し、探索未完了時にもその手を使います。通常の対抗戦とは異なる、深読みAPI用の比較条件です。

## ライセンス

[MIT](./LICENSE) · 盤面・SFEN/USI 処理には `tsshogi`（MIT）を使用しています。配布バンドルの先頭に両方の MIT ライセンス全文を収録しています。
