import { setImmediate } from 'node:timers/promises';
import { Position } from 'tsshogi';
import { profiles, SearchBoard, type Weights } from '../engine/search-board';
import { type GameResult, openings } from './game';

export function tally(games: GameResult[]) {
  let wins = 0,
    losses = 0,
    draws = 0,
    limits = 0;
  for (const g of games) {
    if (g.reason === 'limit') limits++;
    else if (!g.winner) draws++;
    else if (g.winner === (g.index % 2 ? 'white' : 'black')) wins++;
    else losses++;
  }
  const n = wins + losses + draws;
  return {
    wins,
    losses,
    draws,
    limits,
    rate: n ? Math.round((1000 * (wins + draws / 2)) / n) / 10 : null,
  };
}

type Count = { move: string; wins: number; losses: number; draws: number; limits: number };
export type Book = Map<string, Map<string, Count>>;
export const positionKey = (sfen: string) => sfen.split(' ').slice(0, 3).join(' ');
export function addToBook(book: Book, g: GameResult) {
  const pos = new Position();
  for (const [i, move] of g.moves.slice(0, 24).entries()) {
    const key = positionKey(pos.sfen);
    let choices = book.get(key);
    if (!choices) book.set(key, (choices = new Map()));
    const row = choices.get(move) ?? { move, wins: 0, losses: 0, draws: 0, limits: 0 };
    if (g.reason === 'limit') row.limits++;
    else if (!g.winner) row.draws++;
    else if (g.winner === (i % 2 ? 'white' : 'black')) row.wins++;
    else row.losses++;
    choices.set(move, row);
    const m = pos.createMoveByUSI(move);
    if (!m || !pos.doMove(m)) throw Error('保存した序盤が不正です');
  }
}
export function lookup(book: Book, sfen: string) {
  const entries = [...(book.get(positionKey(sfen))?.values() ?? [])];
  const visits = (r: Count) => r.wins + r.losses + r.draws + r.limits;
  return entries.sort((a, b) => visits(b) - visits(a));
}
const keys = ['guard', 'pressure', 'reserve', 'ranging'] as const;
type Sample = { base: number; x: Weights; y: number };
function predict(row: Sample, w: Weights) {
  const z = row.base + keys.reduce((sum, k) => sum + (row.x[k] * w[k]) / 100, 0);
  return 1 / (1 + Math.exp(-z / 600));
}
function loss(rows: Sample[], w: Weights) {
  return rows.reduce((s, row) => s + (predict(row, w) - row.y) ** 2, 0) / rows.length;
}

// Fit only bounded positional adjustments. Split whole opening families,
// never individual positions of the same pair, for the out-of-sample score.
export async function trainWeights(games: GameResult[], signal: AbortSignal) {
  const decisive = games.filter((g) => g.winner && g.moves.length >= 16);
  const families = new Set(decisive.map((g) => g.opening));
  if (decisive.length < 6 || families.size < 3)
    throw Error('16手以上の決着局が6局以上、開始戦型が3種類以上必要です');
  const holdout = Math.max(...families);
  const train: Sample[] = [],
    test: Sample[] = [];
  for (const g of decisive) {
    await setImmediate(undefined, { signal });
    const pos = new Position();
    for (const [i, u] of g.moves.entries()) {
      const m = pos.createMoveByUSI(u);
      if (!m || !pos.doMove(m)) throw Error('保存棋譜が不正です');
      if (i < 11 || i % 4 !== 3 || i >= g.moves.length - 2) continue;
      const b = new SearchBoard(pos);
      const x = { ...profiles.standard };
      b.evaluate(x);
      (g.opening === holdout ? test : train).push({
        x,
        base: b.baseEval,
        y: g.winner === 'black' ? 1 : 0,
      });
    }
  }
  const w = { ...profiles.standard };
  for (let epoch = 0; epoch < 60; epoch++) {
    await setImmediate(undefined, { signal });
    const grad = { guard: 0, pressure: 0, reserve: 0, ranging: 0 };
    for (const row of train) {
      const error = row.y - predict(row, w);
      for (const k of keys) grad[k] += (error * row.x[k]) / 600;
    }
    for (const k of keys) {
      const next = w[k] + (60 * grad[k]) / train.length - 0.018 * (w[k] - profiles.standard[k]);
      w[k] = Math.max(k === 'ranging' ? -80 : 40, Math.min(k === 'ranging' ? 80 : 180, next));
    }
  }
  for (const k of keys) w[k] = Math.round(w[k]);
  return {
    weights: w,
    decisive: decisive.length,
    training: train.length,
    validation: test.length,
    holdout: openings[holdout][0],
    before: loss(test, profiles.standard),
    after: loss(test, w),
  };
}
export type Candidate = Awaited<ReturnType<typeof trainWeights>>;
