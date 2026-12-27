import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Record as Game, importKIF, Move, Position } from 'tsshogi';
import { afterEach, expect, it } from 'vitest';
import { deepSearch, listLegalMoves } from '../src/engine';
import { captureGain, ILLEGAL, profiles, SearchBoard, usi } from '../src/engine/search-board';
import { Lane, SearchPool } from '../src/engine/worker';
import {
  type GameResult,
  openingAt,
  openings,
  outcome,
  type Plan,
  play,
  players,
} from '../src/lab/game';
import { LAB_ID, Lab } from '../src/lab/lab';
import { addToBook, type Book, lookup, tally, trainWeights } from '../src/lab/stats';
import { createModelsHubServer } from '../src/server';

const initial = new Position().sfen;
const config = () => ({ enabled: true, engines: [] });
const options = {
  a: 'attack',
  b: 'fortress',
  ms: 20,
  limit: 16,
  pairs: 1,
  parallel: 1,
  opening: 4,
  seed: 0,
};
const plan: Plan = {
  ...options,
  a: { id: 'attack', name: 'A', weights: profiles.attack },
  b: { id: 'fortress', name: 'B', weights: profiles.fortress },
};
const dirs: string[] = [];
function temp() {
  const path = mkdtempSync(join(tmpdir(), 'runner-arena-'));
  dirs.push(path);
  return path;
}
afterEach(() => {
  for (const path of dirs.splice(0)) rmSync(path, { recursive: true, force: true });
});
async function idle(lab: Lab) {
  for (let i = 0; i < 200 && lab.busy; i++) await delay(15);
  expect(lab.busy).toBe(false);
  expect(lab.state().error).toBe('');
}
it('searches without a played move, finds a forced mate and keeps a legal static fallback', () => {
  const p = Position.newBySFEN('4k4/9/4P4/9/9/9/9/9/4K4 b G 1')!;
  const r = deepSearch(p.sfen, null, 1000, undefined, 2);
  expect(r?.mate).toBe(true);
  expect(deepSearch(p.sfen, null, 0)?.mate).toBe(true);
  expect(r?.missedMate).toBe(false);
  expect(r?.loss).toBe(0);
  const fallback = deepSearch(initial, null, 0)!;
  expect(fallback.depth).toBe(0);
  const pos = new Position();
  expect(pos.doMove(pos.createMoveByUSI(fallback.best)!)).toBe(true);
  expect(captureGain(9)).toBe(650);
});
it('uses symmetric profile terms and restores them on undo', () => {
  for (const profile of Object.values(profiles)) {
    const board = new SearchBoard(new Position(), profile);
    expect(board.evaluate()).toBe(0);
    for (const m of board.moves()) {
      const cap = board.make(m);
      if (cap !== ILLEGAL) board.undo(m, cap);
      expect(board.evaluate()).toBe(0);
    }
  }
  const pos = new Position();
  pos.doMove(pos.createMoveByUSI('2h6h')!);
  expect(new SearchBoard(pos, profiles.ranging).evaluate()).toBeLessThan(
    new SearchBoard(pos).evaluate(),
  );
});
it('matches legal move generation and incremental evaluation through captures, drops and promotions', () => {
  const pos = new Position();
  const board = new SearchBoard(pos, profiles.ranging);
  let seed = 2147;
  let drops = 0,
    captures = 0,
    promotions = 0;
  for (let ply = 0; ply < 100; ply++) {
    const legal = listLegalMoves(pos)
      .map((m) => m.usi)
      .sort();
    const encoded = new Map<string, number>();
    const before = board.key();
    for (const move of board.moves()) {
      const cap = board.make(move);
      if (cap === ILLEGAL) continue;
      encoded.set(usi(move), move);
      board.undo(move, cap);
    }
    expect(board.key()).toBe(before);
    expect([...encoded.keys()].sort()).toEqual(legal);
    if (!legal.length) break;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const tactical = legal.filter(
      (u) => u.endsWith('+') || pos.createMoveByUSI(u)!.capturedPieceType,
    );
    const choices = tactical.length ? tactical : legal;
    const choice = choices[seed % choices.length];
    const m = pos.createMoveByUSI(choice)!;
    if (m.capturedPieceType) captures++;
    if (m.promote) promotions++;
    if (choice.includes('*')) drops++;
    expect(pos.doMove(m)).toBe(true);
    expect(board.make(encoded.get(choice)!)).not.toBe(ILLEGAL);
    const rebuilt = new SearchBoard(pos, profiles.ranging);
    expect([board.key(), board.hashHi, board.hashLo, board.evaluate(), board.inCheck()]).toEqual([
      rebuilt.key(),
      rebuilt.hashHi,
      rebuilt.hashLo,
      rebuilt.evaluate(),
      pos.checked,
    ]);
  }
  expect(Math.min(drops, captures, promotions)).toBeGreaterThan(0);
});
it('schedules legal paired positions, alternates players, and adjudicates fourfold repetition', () => {
  for (const [i, [, line]] of openings.entries()) {
    const p = new Position();
    for (const u of line.split(' ').filter(Boolean))
      expect(p.doMove(p.createMoveByUSI(u)!)).toBe(true);
    for (const j of [i * 2, i * 2 + 1]) expect(openingAt({ ...plan, opening: -1 }, j)).toBe(i);
  }
  expect(players(plan, 1)).toEqual([plan.b, plan.a]);
  const game = Game.newByUSI('position startpos moves ' + '5i5h 5a5b 5h5i 5b5a '.repeat(3).trim());
  if (game instanceof Error) throw game;
  expect(outcome(game)).toEqual({ winner: null, reason: 'repetition' });
});
it('penalizes the perpetual checker instead of drawing', () => {
  const pos = Position.newBySFEN('4k4/9/5R3/9/9/9/9/9/4K4 b - 1')!;
  const game = new Game(pos);
  for (const u of '4c5c 5a4a 5c4c 4a5a '.repeat(3).trim().split(' ')) {
    const move = game.position.createMoveByUSI(u)!;
    expect(game.position.isValidMove(move)).toBe(true);
    expect(game.append(move)).toBe(true);
  }
  expect(outcome(game)).toEqual({ winner: 'white', reason: 'perpetual' });
});
it('restores activation independently from the batch without enabling disabled Alpha', async () => {
  const dir = temp();
  const lab = new Lab(dir, config);
  await lab.action('activate', { player: 'fortress' });
  const after = new Lab(dir, config);
  expect(after.active?.weights).toEqual(profiles.fortress);
  const disabled = new Lab(dir, () => ({ enabled: false, engines: [] }));
  expect(disabled.state().players).toEqual([]);
  await expect(disabled.action('start', options)).rejects.toThrow();
  await after.action('activate', { player: null });
  expect(new Lab(dir, config).active).toBeUndefined();
});
it('refuses to resume after external engine settings change', async () => {
  const engine = {
    id: 'mock',
    name: 'Mock',
    path: process.execPath,
    args: [resolve('tests/fixtures/mock-usi.mjs'), 'resign'],
  };
  const dir = temp();
  const cfg = () => ({ enabled: true, engines: [engine] });
  const lab = new Lab(dir, cfg);
  await lab.action('start', { ...options, a: 'usi:mock' });
  await lab.stop();
  const id = lab.state().batch!.id;
  engine.args[1] = 'illegal';
  await expect(new Lab(dir, cfg).action('resume', { id })).rejects.toThrow('USI設定');
});
it('cancels a running and a queued search and recovers its lane', async () => {
  const pool = new SearchPool(1);
  const c = new AbortController();
  const job = { sfen: initial, played: '7g7f', ms: 5000 };
  try {
    const first = pool.run(job, c.signal),
      second = pool.run(job, c.signal);
    c.abort();
    expect((await Promise.allSettled([first, second])).map((r) => r.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(
      (await pool.run({ ...job, ms: 100, played: null }, new AbortController().signal))?.best,
    ).toBeTruthy();
  } finally {
    pool.close();
  }
});
it('rejects invalid plans, stops, resumes across restarts and exports replayable KIF', async () => {
  const dir = temp();
  const lab = new Lab(dir, config);
  for (const override of [
    { a: 'bad' },
    { parallel: 100 },
    { pairs: 1001 },
    { ms: 1 },
    { limit: NaN },
    { opening: 10 },
  ])
    await expect(lab.action('start', { ...options, ...override })).rejects.toThrow();
  await lab.action('start', options);
  const id = lab.state().batch!.id;
  await expect(lab.action('start', options)).rejects.toThrow();
  await lab.stop();
  const next = new Lab(dir, config);
  await next.action('resume', { id });
  await idle(next);
  const restored = new Lab(dir, config);
  expect(restored.state().results.map((r) => r.index)).toEqual([0, 1]);
  const data = JSON.parse(restored.export(id, -1));
  expect(data.games).toHaveLength(2);
  expect(data.book[initial.split(' ').slice(0, 3).join(' ')][0].move).toBe('7g7f');
  const kif = importKIF(restored.export(id, 0));
  if (kif instanceof Error) throw kif;
  expect(kif.moves.map((n) => (n.move instanceof Move ? n.move.usi : '')).filter(Boolean)).toEqual(
    data.games[0].moves,
  );
  await expect(restored.action('select', { id: '../' })).rejects.toThrow();
  await expect(restored.action('lookup', { moves: '7g7d' })).rejects.toThrow();
});
it('checks USI game moves, treats resignation as a loss and rejects engine faults', async () => {
  const engine = {
    id: 'mock',
    name: 'mock',
    path: process.execPath,
    args: [resolve('tests/fixtures/mock-usi.mjs'), 'resign'],
  };
  const lane = new Lane();
  const match = { ...plan, a: { id: 'usi:mock', name: 'mock' }, opening: 0 };
  const run = () => play(match, 0, lane, [engine], new AbortController().signal, () => {});
  try {
    expect(await run()).toMatchObject({ winner: 'white', reason: 'resign', moves: [] });
    engine.args[1] = 'illegal';
    await expect(run()).rejects.toThrow('不正な手');
  } finally {
    lane.close();
  }
});
const line =
  '7g7f 3c3d 2g2f 8c8d 2f2e 8d8e 8h2b+ 3a2b 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f 2d2c+ 4a3b 2c2b 3b2b'.split(
    ' ',
  );
function sample(index: number): GameResult {
  return {
    index,
    moves: line,
    opening: Math.floor(index / 2),
    winner: 'black',
    reason: 'resign',
    nodes: 0,
    elapsed: 0,
    fallbacks: 0,
  };
}
it('scores from A or the side to move, separating incomplete games', () => {
  const games: GameResult[] = [
    sample(0),
    sample(1),
    { ...sample(2), winner: null, reason: 'limit' },
    { ...sample(3), winner: null, reason: 'repetition' },
  ];
  expect(tally(games)).toEqual({ wins: 1, losses: 1, draws: 1, limits: 1, rate: 50 });
  const book: Book = new Map();
  for (const g of games) addToBook(book, g);
  const p = new Position();
  p.doMove(p.createMoveByUSI('7g7f')!);
  expect(lookup(book, p.sfen)[0]).toEqual({
    move: '3c3d',
    wins: 0,
    losses: 2,
    draws: 1,
    limits: 1,
  });
});
it('holds out a whole opening family, fits bounded weights without mutating defaults', async () => {
  const signal = new AbortController().signal;
  const data = Array.from({ length: 6 }, (_, i) => sample(i));
  await expect(trainWeights(data.slice(0, 4), signal)).rejects.toThrow();
  const r = await trainWeights(data, signal);
  expect(r.holdout).toBe(openings[2][0]);
  expect(r.training).toBe(2 * r.validation);
  expect(r.weights).not.toEqual(profiles.standard);
  expect(profiles.standard.guard).toBe(100);
  await expect(trainWeights(data, AbortSignal.abort())).rejects.toThrow();
});
it('protects lab routes, publishes only an opt-in model and streams worker analysis', async () => {
  const hub = createModelsHubServer({ port: 0, configPath: join(temp(), 'models.json') });
  try {
    await once(hub.server, 'listening');
    const base = 'http://127.0.0.1:' + (hub.server.address() as AddressInfo).port;
    const post = (path: string, data: object, origin = base) =>
      fetch(base + path, {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { Origin: origin, 'Content-Type': 'application/json' },
      });
    expect(
      (
        await fetch(base + '/setup/lab/state', {
          headers: { Origin: 'https://sakunokyumei.github.io' },
        })
      ).status,
    ).toBe(403);
    expect((await post('/setup/lab/start', options, 'https://example.org')).status).toBe(403);
    expect(await (await fetch(base + '/setup/lab')).text()).toContain('自動対抗戦');
    expect(await (await fetch(base + '/setup/lab.js')).text()).toContain('/setup/lab/');
    const model = { model: LAB_ID, sfen: initial, usi: '7g7f', budgetMs: 300 };
    expect((await post('/v1/engine/analyze', model)).status).toBe(404);
    expect((await post('/setup/lab/activate', { player: 'ranging' })).status).toBe(200);
    expect(await (await fetch(base + '/v1/models')).text()).toContain(LAB_ID);
    const res = await post('/v1/engine/deep-search', model);
    expect(JSON.parse((await res.text()).trim().split('\n')[0]).actualLine[0]).toBe('7g7f');
    expect((await post('/v1/engine/analyze', model)).status).toBe(200);
    await post('/setup/lab/activate', { player: null });
    expect(await (await fetch(base + '/v1/models')).text()).not.toContain(LAB_ID);
  } finally {
    await hub.close();
  }
});
