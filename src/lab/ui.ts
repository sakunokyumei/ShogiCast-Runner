/// <reference lib="dom" />

import type { GameResult } from './game';
import type { Lab } from './lab';
import type { lookup } from './stats';

type State = ReturnType<Lab['state']>;
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const value = (id: string) => input(id).value;
const set = (id: string, text: string | number) => {
  el(id).textContent = String(text);
};
const disable = (id: string, state: boolean) => {
  input(id).disabled = state;
};
const pct = (n: number | null) => (n === null ? '—' : n + '%');
const reasons: Record<GameResult['reason'], string> = {
  mate: '詰み',
  resign: '投了',
  limit: '上限',
  repetition: '千日手',
  perpetual: '連続王手',
  declare: '入玉',
  noMoves: '手なし',
};
let current: State | undefined,
  watch = 0,
  waiting = false,
  lookupId = 0;
function row(...values: (number | string | HTMLElement)[]) {
  const tr = document.createElement('tr');
  for (const v of values) {
    const td = document.createElement('td');
    td.append(typeof v === 'number' ? String(v) : v);
    tr.append(td);
  }
  return tr;
}
function select(id: string, options: string[][], preferred?: string) {
  const sel = el(id) as HTMLSelectElement;
  const old = sel.value;
  if (sel.dataset.list !== JSON.stringify(options)) {
    sel.dataset.list = JSON.stringify(options);
    sel.replaceChildren(...options.map(([key, title]) => new Option(title, key)));
  }
  const choice = preferred ?? old;
  if (options.some(([key]) => key === choice)) sel.value = choice;
}
function estimate() {
  disable('seed', value('opening') !== '-1');
  const games = 2 * Number(value('pairs'));
  const seconds =
    (games * Number(value('ms')) * Number(value('limit'))) /
    1000 /
    Math.max(1, Number(value('parallel')));
  set(
    'estimate',
    games +
      '局 · 全局が手数上限に達した場合の探索時間は約' +
      Math.ceil(seconds / 60) +
      '分。起動時間は別途かかります。',
  );
}
for (const id of ['pairs', 'ms', 'limit', 'parallel', 'opening']) input(id).oninput = estimate;
async function api<T>(path: string, body?: object): Promise<T> {
  const r = await fetch(
    '/setup/lab/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
async function book(moves: string) {
  const id = ++lookupId;
  input('path').value = moves;
  try {
    const data = await api<{ moves: string[]; rows: ReturnType<typeof lookup> }>('lookup', {
      moves,
    });
    if (id !== lookupId) return;
    el('book').replaceChildren(
      ...data.rows.map((r) => {
        const b = document.createElement('button');
        b.textContent = r.move;
        b.onclick = () => book([...data.moves, r.move].join(' '));
        return row(b, r.wins, r.losses, r.draws, r.limits);
      }),
    );
    set('bookStatus', data.moves.length + '手目まで · ' + data.rows.length + '候補');
  } catch (e) {
    if (id === lookupId) {
      el('book').replaceChildren();
      set('bookStatus', String(e));
    }
  }
}
el('lookup').onclick = () => book(value('path'));
el('up').onclick = () => book(value('path').trim().split(/\s+/).slice(0, -1).join(' '));
el('root').onclick = () => book('');
input('path').oninput = () => {
  lookupId++;
  el('book').replaceChildren();
  set('bookStatus', '照会を押してください');
};
function render(s: State) {
  const first = !current;
  const changed = current?.batch?.id !== s.batch?.id;
  const refresh = changed || first || current?.results.length !== s.results.length;
  current = s;
  const { batch, activity, score, results, candidate } = s;
  const plan = batch?.plan;
  const total = plan ? plan.pairs * 2 : 0;
  const busy = !!activity;
  const done = !!batch && results.length === total;
  const players = s.players.map((p) => [p.id, p.name]);
  select('a', players, first ? 'standard' : undefined);
  select('b', players, first ? 'attack' : undefined);
  select(
    'profile',
    s.players.filter((p) => p.weights && p.id !== 'active').map((p) => [p.id, p.name]),
  );
  const choices = s.openings.map((name, i) => [String(i), name]);
  select('opening', [['-1', '全戦型を順番に巡回'], ...choices]);
  select('seed', choices);
  select(
    'parallel',
    Array.from({ length: s.maxParallel }, (_, i) => [String(i + 1), String(i + 1)]),
    first ? String(Math.min(2, s.maxParallel)) : undefined,
  );
  select(
    'history',
    s.history.length
      ? s.history.map((h) => [h.id, new Date(h.date).toLocaleString('ja-JP')])
      : [['', '履歴なし']],
    batch?.id,
  );
  estimate();
  disable('start', busy || !players.length);
  disable('activate', busy || !value('profile'));
  disable('disable', busy || !s.active);
  disable('history', busy || !batch);
  disable('stop', !busy);
  disable('resume', busy || done || !batch);
  disable(
    'train',
    busy ||
      !done ||
      !value('profile') ||
      results.filter((r) => r.winner && r.plies >= 16).length < 6 ||
      new Set(results.filter((r) => r.winner && r.plies >= 16).map((r) => r.opening)).size < 3,
  );
  set('notice', s.error);
  set(
    'phase',
    activity === 'training'
      ? '学習中'
      : busy
        ? '対局中'
        : done
          ? '完了'
          : batch
            ? '中断中'
            : '待機中',
  );
  set(
    'match',
    plan ? 'A　' + plan.a.name + '　対　B　' + plan.b.name : 'AIを選んで対抗戦を開始してください',
  );
  set('count', results.length + ' / ' + total + ' 局');
  const bar = el('bar') as HTMLProgressElement;
  bar.max = total || 1;
  bar.value = results.length;
  set(
    'live',
    plan
      ? [
          plan.ms + ' ms/手',
          plan.limit + '手上限',
          plan.parallel + '並列',
          ...s.progress.map(([i, n]) => '第' + (i + 1) + '局 ' + n + '手'),
        ].join(' · ')
      : '',
  );
  for (const k of ['wins', 'losses', 'draws'] as const) set(k, score[k]);
  set('rate', pct(score.rate));
  const nodes = results.reduce((n, r) => n + r.nodes, 0);
  const fallback = results.reduce((n, r) => n + r.fallbacks, 0);
  set(
    'summary',
    '上限到達 ' +
      score.limits +
      '局 · Alpha 完了深度までの探索 ' +
      nodes.toLocaleString() +
      ' ノード · 時間切れ代替手 ' +
      fallback +
      '回',
  );
  const link = el('export') as HTMLAnchorElement;
  link.hidden = !batch;
  const base = '/setup/lab/' + batch?.id + '/';
  link.href = base + 'results.json';
  set('active', s.active ? '追加設定　' + s.active.name : '追加モデルなし');
  set('positions', '序盤の定跡統計　' + s.positions + ' 局面');
  if (refresh) {
    el('stats').replaceChildren(
      ...s.byOpening.map((r) => row(r.name, r.wins, r.losses, r.draws, r.limits, pct(r.rate))),
    );
    el('games').replaceChildren(
      ...results
        .slice()
        .reverse()
        .map((r) => {
          const a = document.createElement('a');
          a.href = base + r.index + '.kif';
          a.textContent = 'KIF';
          const black = r.index % 2 ? 'B' : 'A',
            white = r.index % 2 ? 'A' : 'B';
          return row(
            r.index + 1,
            black,
            s.openings[r.opening],
            r.winner ? (r.winner === 'black' ? black : white) : '—',
            reasons[r.reason],
            r.plies,
            (r.elapsed / 1000).toFixed(1),
            a,
          );
        }),
    );
    if (changed || document.activeElement !== input('path'))
      void book(changed ? '' : value('path'));
  }
  if (candidate) {
    const c = candidate,
      w = c.weights;
    set(
      'metrics',
      '学習 ' +
        c.training +
        '局面 · 検証 ' +
        c.holdout +
        ' ' +
        c.validation +
        '局面。勝敗予測の平均二乗誤差（小さいほど良好） ' +
        c.before.toFixed(5) +
        ' → ' +
        c.after.toFixed(5) +
        '。' +
        (c.after >= c.before ? '検証では改善なし。' : '棋力向上は別対戦で検証してください。') +
        ' 守り ' +
        w.guard +
        ' / 攻め ' +
        w.pressure +
        ' / 持ち駒 ' +
        w.reserve +
        ' / 飛車位置 ' +
        w.ranging,
    );
  } else
    set(
      'metrics',
      '現在の決着局のうち16手以上は ' +
        results.filter((r) => r.winner && r.plies >= 16).length +
        '局です。',
    );
}
async function request(path = 'state', body?: object) {
  if (waiting) {
    if (path !== 'state') window.setTimeout(() => request(path, body), 100);
    return;
  }
  waiting = true;
  window.clearTimeout(watch);
  try {
    render(await api<State>(path, body));
  } catch (e) {
    set('notice', String(e));
    if (current?.batch) input('history').value = current.batch.id;
  } finally {
    waiting = false;
    if (current?.activity || !current) watch = window.setTimeout(() => request(), 750);
  }
}
el('start').onclick = () =>
  request('start', {
    a: value('a'),
    b: value('b'),
    pairs: +value('pairs'),
    parallel: +value('parallel'),
    limit: +value('limit'),
    ms: +value('ms'),
    opening: +value('opening'),
    seed: +value('seed'),
  });
for (const id of ['stop', 'resume', 'train'])
  el(id).onclick = () => request(id, { id: current?.batch?.id });
input('history').onchange = () => request('select', { id: value('history') });
el('activate').onclick = () => request('activate', { player: value('profile') });
el('disable').onclick = () => request('activate', { player: null });
void request();
