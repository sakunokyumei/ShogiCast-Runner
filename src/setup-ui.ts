import { TSUYOURAOU_MICRO } from './usi/tsuyouraou';
import { DEFAULT_ANALYZE_MS } from './usi/usi-client';

export function renderSetupHtml(port: number): string {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <title>ShogiCast-Runner｜かんたん接続・AI設定</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f5f3ed; --surface: #ffffff; --fg: #1c1917; --muted: #57534e;
      --border: #d6d3cd; --accent: #126353; --soft: rgba(18, 99, 83, 0.1);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0f141e; --surface: #182030; --fg: #f3f4f6; --muted: #9ca3af;
        --border: #2d3748; --accent: #34d399; --soft: rgba(52, 211, 153, 0.14);
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px 14px 48px; font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", system-ui, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.6; }
    main { max-width: 780px; margin: 0 auto; display: grid; gap: 16px; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    h1 { margin: 0; font-size: 1.3rem; }
    h2 { margin: 0 0 8px; font-size: 1.05rem; }
    p { margin: 0 0 10px; font-size: .88rem; color: var(--muted); }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px; display: grid; gap: 10px; }
    .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: var(--soft); color: var(--accent); font-size: .78rem; font-weight: 700; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
    label { display: block; font-size: .82rem; font-weight: 700; }
    input, select { width: 100%; margin-top: 4px; font: inherit; font-size: .86rem; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font: inherit; font-size: .86rem; font-weight: 700; padding: 9px 14px; border-radius: 9px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer; text-decoration: none; }
    .btn.primary { background: #126353; border-color: #126353; color: #fff; }
    .btn:disabled { opacity: .5; cursor: default; }
    .chip { font: inherit; font-size: .78rem; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer; text-align: left; overflow-wrap: anywhere; }
    ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
    li.item { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); font-size: .84rem; }
    .toast { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); background: #1e293b; color: #f8fafc; padding: 10px 16px; border-radius: 10px; font-size: .84rem; font-weight: 700; border-left: 4px solid #34d399; z-index: 10; }
    .ok { color: var(--accent); font-weight: 700; font-size: .84rem; }
    .err { color: #dc2626; font-weight: 700; font-size: .84rem; }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <h1>ShogiCast-Runner かんたん設定</h1>
        <p style="margin:2px 0 0;">Runner が起動している間、ShogiCast からローカル将棋AIを利用できます。</p>
      </div>
      <span class="pill" id="hub-status">起動中</span>
    </header>

    <section class="card">
      <h2>① 将棋AIを使う・育てる</h2>
      <p id="connection" role="status">ShogiCast からの通信を確認中…</p>
      <p>すでに ShogiCast を開いている場合は、そのタブに戻って「ローカルモデル」から接続できます。接続先は <code id="endpoint"></code> です。</p>
      <p>対局・観戦・実況は ShogiCast へ。自動対抗戦や学習は Runner の AI開発室で実行します。</p>
      <div class="row">
        <a class="btn primary" id="open-shogicast" target="_blank" rel="noopener" href="https://sakunokyumei.github.io/ShogiCast/?model-server=http://127.0.0.1:${port}">♟️ ShogiCast を開いて対局・解説する</a>
        <button type="button" class="btn" id="copy-endpoint">接続先をコピー</button>
      </div>
      <a class="btn" href="/setup/lab" target="_blank" rel="noopener">AI開発室を開く　自動対抗戦・定跡統計・評価学習</a>
      <ul id="active-models"></ul>
      <details><summary>棋譜を使って AI を比較するには</summary>
      <p>ShogiCast の「棋譜を解説」でサンプルを開き、「一局を深掘り」を選びます。「AI検討」では登録したエンジンの第一候補を比較できます。Alpha 有効時は「創作TV」で棋風を選び、創作対局を放送できます。</p></details>
    </section>

    <section class="card">
      <h2>② 手元の将棋AIを追加する（任意・BYO方式）</h2>
      <p>やねうら王・水匠など各自で用意した USI エンジンを <code>engines</code> フォルダに入れるか、「ファイルを選ぶ」から登録できます。</p>
      <div class="row">
        <button type="button" class="btn" id="scan-btn">engines フォルダを再スキャン</button>
        <span id="scan-note" style="font-size:.8rem;color:var(--muted);"></span>
      </div>
      <div class="row" id="scan-list"></div>
      <label>USI 実行ファイルの場所
        <div class="row" style="margin-top:4px;">
          <input id="eng-path" style="flex:1;min-width:220px;margin-top:0;" placeholder="./engines/example/engine.exe">
          <button type="button" class="btn" id="pick-btn" hidden>ファイルを選ぶ…</button>
        </div>
      </label>
      <label>評価関数
        <select id="eng-preset">
          <option value="">USI エンジンの既定</option>
          <option value="${TSUYOURAOU_MICRO}">つようら王11micro</option>
        </select>
      </label>
      <div id="eng-eval" hidden>
        <p><a href="https://yaneurao.fanbox.cc/posts/12761272" target="_blank" rel="noopener">配布元</a>から11micro の評価ファイルを入手し、<code>SFNN_ka2_2048_8_64_progress8</code> 対応のやねうら王を選んでください。</p>
        <label>nn.bin と progress.bin が入ったフォルダ
          <input id="eng-eval-dir" placeholder="./engines/tsuyouraou-11micro/eval">
        </label>
      </div>
      <div class="row">
        <button type="button" class="btn" id="test-btn">接続テスト（名前を自動取得）</button>
        <span id="test-msg"></span>
      </div>
      <div class="grid2">
        <label>表示名<input id="eng-name" placeholder="例：水匠・やねうら王"></label>
        <label>スレッド数 (Threads)
          <select id="eng-threads"><option value="1">1</option><option value="2">2</option><option value="4" selected>4</option><option value="8">8</option></select>
        </label>
        <label>メモリ (USI_Hash MB)
          <select id="eng-hash"><option value="128">128</option><option value="256">256</option><option value="512" selected>512</option><option value="1024">1024</option></select>
        </label>
        <label>1局面の通常解析時間 (ms)
          <input id="eng-time" type="number" min="50" max="10000" required value="${DEFAULT_ANALYZE_MS}">
        </label>
      </div>
      <div class="row">
        <button type="button" class="btn primary" id="add-btn">この将棋AIを追加して反映</button>
      </div>
      <h3 style="margin:6px 0 0;font-size:.9rem;">登録済みの外部エンジン</h3>
      <ul id="eng-list"></ul>
    </section>

    <section class="card">
      <h2>③ Ollama でローカルAI実況を使う（任意）</h2>
      <p>手元で <a href="https://ollama.com" target="_blank" rel="noopener">Ollama</a> を起動している場合、大盤解説の掛け合い生成に使えます。</p>
      <div class="row">
        <span id="ollama-badge" class="pill">確認中…</span>
        <button type="button" class="btn" id="ollama-refresh">再検出</button>
      </div>
      <label>解説に使うモデル
        <select id="ollama-select"><option value="">使わない（ShogiCast内蔵解説を使う）</option></select>
      </label>
      <div class="row">
        <button type="button" class="btn primary" id="ollama-save">実況設定を保存して反映</button>
      </div>
    </section>
  </main>
  <div id="toast" class="toast" hidden role="status"></div>
  <script>
    const byId = (id) => document.getElementById(id);
    let state = { engines: [], models: [], ollama: {} };
    let toastTimer = 0;

    byId('open-shogicast').href =
      'https://sakunokyumei.github.io/ShogiCast/?model-server=' + encodeURIComponent(location.origin);
    byId('endpoint').textContent = location.origin;
    byId('copy-endpoint').onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.origin);
        toast('接続先をコピーしました');
      } catch {
        toast('接続先を選択してコピーしてください：' + location.origin);
      }
    };

    let checking = false;
    async function checkConnection() {
      if (document.hidden || checking) return;
      checking = true;
      const line = byId('connection');
      try {
        const { secondsAgo } = await api('/setup/connection', { signal: AbortSignal.timeout(4000) });
        if (byId('hub-status').textContent === '応答なし') await loadState();
        line.textContent = secondsAgo === null
          ? '接続待ち · 初回はブラウザでローカルネットワークへのアクセスを許可してください。'
          : secondsAgo < 35 ? 'ブラウザからのモデル一覧の取得を確認しました。'
          : '最後のモデル一覧の取得から ' + secondsAgo + ' 秒経過。ShogiCast のタブに戻ると接続を確認できます。';
      } catch {
        byId('hub-status').textContent = '応答なし';
        line.textContent = 'Runner と通信できません。StartModel.cmd の起動を確認してください。';
      } finally {
        checking = false;
      }
    }
    void checkConnection();
    setInterval(checkConnection, 5000);
    document.addEventListener('visibilitychange', checkConnection);

    function toast(msg) {
      const el = byId('toast');
      el.textContent = msg;
      el.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (el.hidden = true), 4500);
    }

    async function api(path, options) {
      const res = await fetch(path, {
        ...options,
        headers: options && options.body ? { 'Content-Type': 'application/json' } : undefined,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      return data;
    }

    function renderState() {
      byId('hub-status').textContent = '稼働中 · モデル ' + state.models.length + ' 件';
      byId('pick-btn').hidden = state.platform !== 'win32';

      const activeUl = byId('active-models');
      activeUl.replaceChildren();
      for (const m of state.models) {
        const li = document.createElement('li');
        li.className = 'item';
        const left = document.createElement('strong');
        left.textContent = m.name;
        const right = document.createElement('span');
        right.textContent = m.capabilities.join(' / ');
        li.append(left, right);
        activeUl.append(li);
      }

      const engUl = byId('eng-list');
      engUl.replaceChildren();
      if (!state.engines.length) {
        const li = document.createElement('li');
        li.textContent = 'まだ登録されていません（ShogiCast Alpha で遊べます）';
        li.style.fontSize = '.82rem';
        engUl.append(li);
      } else {
        state.engines.forEach((e, idx) => {
          const li = document.createElement('li');
          li.className = 'item';
          const info = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = e.name + ' ';
          const path = document.createElement('small');
          path.textContent = e.path;
          info.append(title, document.createElement('br'), path);
          const timeLabel = document.createElement('label');
          timeLabel.textContent = '通常解析時間 (ms)';
          const time = document.createElement('input');
          time.type = 'number';
          time.min = '50';
          time.max = '10000';
          time.required = true;
          time.value = Math.max(50, Math.min(10000, Math.round(e.analyzeMs ?? ${DEFAULT_ANALYZE_MS})));
          timeLabel.append(time);
          const save = document.createElement('button');
          save.type = 'button';
          save.className = 'btn';
          save.textContent = '解析時間を保存';
          save.onclick = async () => {
            if (!time.reportValidity()) return;
            try {
              const next = state.engines.map((item, i) => i === idx ? { ...item, analyzeMs: time.valueAsNumber } : item);
              await saveConfig({ engines: next });
              toast('通常解析時間を保存しました。');
            } catch (err) {
              toast(err.message);
            }
          };
          info.append(timeLabel, save);
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'btn';
          del.textContent = '削除';
          del.onclick = async () => {
            const next = state.engines.filter((_, i) => i !== idx);
            await saveConfig({ engines: next });
            toast('エンジンを削除しました。');
          };
          li.append(info, del);
          engUl.append(li);
        });
      }
    }

    async function saveConfig(patch) {
      const payload = {
        engines: patch.engines !== undefined ? patch.engines : state.engines,
        ollama: patch.ollama !== undefined ? patch.ollama : state.ollama,
      };
      await api('/setup/save', { method: 'POST', body: JSON.stringify(payload) });
      await loadState();
    }

    async function loadState() {
      state = await api('/setup/state');
      renderState();
    }

    async function scanEngines() {
      const data = await api('/setup/scan-engines');
      const box = byId('scan-list');
      box.replaceChildren();
      byId('scan-note').textContent = data.paths.length
        ? data.paths.length + ' 件見つかりました（クリックで入力）'
        : 'engines フォルダに実行ファイルが見つかりませんでした';
      for (const p of data.paths) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.textContent = p;
        btn.onclick = () => {
          byId('eng-path').value = p;
          if (!byId('eng-preset').value && !byId('eng-name').value.trim()) {
            const base = p.split(/[\\\\/]/).pop() || '';
            byId('eng-name').value = base.replace(/\\.[^.]+$/, '');
          }
        };
        box.append(btn);
      }
    }

    async function refreshOllama() {
      const data = await api('/setup/ollama-models');
      const badge = byId('ollama-badge');
      badge.textContent = data.reachable
        ? '起動中（' + data.models.length + ' モデル検出）'
        : '未起動（' + data.origin + '）';
      const sel = byId('ollama-select');
      const current = state.ollama && state.ollama.model ? state.ollama.model : '';
      sel.replaceChildren();
      sel.append(new Option('使わない（ShogiCast内蔵解説を使う）', ''));
      for (const name of data.models) {
        sel.append(new Option(name, name));
      }
      if (current && !data.models.includes(current)) {
        sel.append(new Option(current + '（設定済み）', current));
      }
      sel.value = current;
    }

    byId('pick-btn').onclick = async () => {
      const data = await api('/setup/pick-file', { method: 'POST', body: '{}' });
      if (data.path) {
        byId('eng-path').value = data.path;
        if (!byId('eng-preset').value || byId('eng-eval-dir').value.trim()) byId('test-btn').click();
      }
    };

    byId('scan-btn').onclick = () => void scanEngines();
    byId('ollama-refresh').onclick = () => void refreshOllama();

    byId('eng-preset').onchange = () => {
      byId('eng-eval').hidden = !byId('eng-preset').value;
      byId('test-msg').textContent = '';
    };

    function engineOptions() {
      return { Threads: Number(byId('eng-threads').value), USI_Hash: Number(byId('eng-hash').value) };
    }

    function testEngine(path, preset, options) {
      return api('/setup/test-engine', {
        method: 'POST',
        body: JSON.stringify(preset ? { path, preset, options, evalDir: byId('eng-eval-dir').value } : { path }),
      });
    }

    byId('test-btn').onclick = async () => {
      const path = byId('eng-path').value.trim();
      const preset = byId('eng-preset').value;
      const msg = byId('test-msg');
      msg.className = '';
      msg.textContent = 'テスト中…';
      try {
        const res = await testEngine(path, preset, engineOptions());
        if (res.ok) {
          msg.className = 'ok';
          msg.textContent = '接続OK: ' + (preset ? 'つようら王11micro（評価値 ' + res.score + '）' : res.idName || 'USI 応答確認');
          if (res.idName && !byId('eng-name').value.trim()) {
            byId('eng-name').value = preset ? 'つようら王11micro' : res.idName;
          }
        } else {
          msg.className = 'err';
          msg.textContent = res.error || '接続失敗';
        }
      } catch (err) {
        msg.className = 'err';
        msg.textContent = err.message;
      }
    };

    byId('add-btn').onclick = async () => {
      const path = byId('eng-path').value.trim();
      if (!path) {
        toast('実行ファイルの場所を入力または選択してください。');
        return;
      }
      const base = (path.split(/[\\\\/]/).pop() || 'usi-engine').replace(/\\.[^.]+$/, '');
      const preset = byId('eng-preset').value;
      const name = byId('eng-name').value.trim() || (preset ? 'つようら王11micro' : base);
      let options = engineOptions();
      const time = byId('eng-time');
      if (!time.reportValidity()) return;
      const analyzeMs = time.valueAsNumber;
      const slug = preset || (base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'usi').replace(/^-|-$/g, '');
      const used = new Set(state.engines.map((e) => e.id));
      let id = slug || 'usi';
      let n = 2;
      while (used.has(id) || id === 'shogicast-alpha') id = (slug || 'usi') + '-' + n++;

      byId('add-btn').disabled = true;
      try {
        if (preset) {
          const result = await testEngine(path, preset, options);
          if (!result.ok) throw new Error(result.error);
          options = result.options;
        }
        await saveConfig({
          engines: [
            ...state.engines,
            { id, name, path, analyzeMs, options },
          ],
        });
        byId('eng-path').value = '';
        byId('eng-name').value = '';
        byId('test-msg').textContent = '';
        toast('「' + name + '」を追加し、すぐ使えるように反映しました！');
      } catch (err) {
        toast(err.message);
      } finally {
        byId('add-btn').disabled = false;
      }
    };

    byId('ollama-save').onclick = async () => {
      const model = byId('ollama-select').value;
      try {
        await saveConfig({ ollama: model ? { url: 'http://127.0.0.1:11434', model } : undefined });
        toast(model ? '解説モデル「' + model + '」を反映しました！' : '内蔵解説に戻しました。');
      } catch (err) {
        toast(err.message);
      }
    };

    void loadState().then(() => Promise.all([scanEngines(), refreshOllama()]));
  </script>
</body>
</html>`;
}
