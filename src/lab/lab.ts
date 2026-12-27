import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Position } from 'tsshogi';
import packageInfo from '../../package.json' with { type: 'json' };
import { profiles, type Weights } from '../engine/search-board';
import { Lane } from '../engine/worker';
import type { UsiEngineConfig } from '../usi/usi-client';
import { type GameResult, kif, openings, type Plan, type Player, play, titles } from './game';
import { addToBook, type Book, type Candidate, lookup, tally, trainWeights } from './stats';

export const LAB_ID = 'shogicast-lab';
const maxParallel = Math.min(4, Math.max(1, availableParallelism() - 1));
type Batch = { version: string; id: string; created: string; plan: Plan; fingerprint: string };
type Config = { enabled: boolean; engines: UsiEngineConfig[] };
type Input = Record<string, unknown>;
function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw Error('整数で指定してください（' + min + '〜' + max + '）');
  return value;
}
function write(path: string, data: unknown) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  renameSync(tmp, path);
}
function read<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8'));
}
function fingerprint(plan: Plan, cfg: Config) {
  const configs = [plan.a, plan.b].map((p) => {
    if (p.weights) {
      if (!cfg.enabled) throw Error('Alpha が無効です');
      return null;
    }
    const entry = cfg.engines.find((e) => 'usi:' + e.id === p.id);
    if (!entry) throw Error('USIエンジンが見つかりません');
    return entry;
  });
  return createHash('sha256').update(JSON.stringify(configs)).digest('hex');
}
function restoreProfile(path: string) {
  const p = read<Player | null>(path);
  if (p === null) return;
  if (
    !p?.weights ||
    typeof p.name !== 'string' ||
    Object.keys(profiles.standard).some((k) => {
      const value = p.weights![k as keyof Weights];
      return !Number.isInteger(value) || value < -100 || value > 200;
    })
  )
    throw Error('評価設定の形式が不正です');
  return p;
}
export class Lab {
  private root: string;
  private batch?: Batch;
  private results = new Map<number, GameResult>();
  private book: Book = new Map();
  private candidate?: Candidate;
  private activity?: { controller: AbortController; done: Promise<void>; kind: string };
  private progress = new Map<number, number>();
  private error = '';
  private config: () => Config;
  active?: Player;
  constructor(base: string, config: () => Config) {
    this.root = join(base, '.runner-lab');
    this.config = config;
    try {
      if (existsSync(this.profilePath)) this.active = restoreProfile(this.profilePath);
      const id = this.history()[0]?.id;
      if (id) this.select(id);
    } catch (e) {
      this.error = String(e);
    }
  }
  private get profilePath() {
    return join(this.root, 'active.json');
  }
  get busy() {
    return !!this.activity;
  }
  private history() {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root)
      .filter(
        (id) => /^\d{13}-[a-f0-9-]{36}$/.test(id) && existsSync(join(this.root, id, 'plan.json')),
      )
      .sort()
      .reverse()
      .map((id) => ({ id, date: new Date(Number(id.slice(0, 13))).toISOString() }));
  }
  private select(id: unknown) {
    if (typeof id !== 'string' || !this.history().some((b) => b.id === id))
      throw Error('対抗戦が見つかりません');
    const dir = join(this.root, id);
    const batch = read<Batch>(join(dir, 'plan.json'));
    if (batch.id !== id) throw Error('保存データのIDが不正です');
    integer(batch.plan.pairs, 1, 500);
    const results = new Map<number, GameResult>();
    const book: Book = new Map();
    for (let i = 0; i < batch.plan.pairs * 2; i++) {
      const path = join(dir, i + '.json');
      if (!existsSync(path)) continue;
      const result = read<GameResult>(path);
      if (result.index !== i) throw Error('保存した対局番号が不正です');
      addToBook(book, result);
      results.set(i, result);
    }
    const file = join(dir, 'candidate.json');
    this.candidate = existsSync(file) ? read<Candidate>(file) : undefined;
    this.batch = batch;
    this.results = results;
    this.book = book;
    this.error = '';
  }
  private options() {
    const cfg = this.config();
    const players: Player[] = cfg.enabled
      ? (Object.keys(profiles) as (keyof typeof profiles)[]).map((id) => ({
          id,
          name: 'Alpha · ' + titles[id],
          weights: profiles[id],
        }))
      : [];
    if (cfg.enabled && this.candidate)
      players.push({
        id: 'candidate',
        name: '学習候補 ' + new Date(this.batch!.created).toLocaleString('ja-JP'),
        weights: this.candidate.weights,
      });
    if (cfg.enabled && this.active) players.push({ ...this.active, id: 'active' });
    for (const c of cfg.engines) players.push({ id: 'usi:' + c.id, name: c.name });
    return players;
  }
  private player(id: unknown) {
    const player = this.options().find((p) => p.id === id);
    if (!player) throw Error('AIを選択してください');
    return player;
  }
  private games() {
    return [...this.results.values()].sort((a, b) => a.index - b.index);
  }
  state() {
    const games = this.games();
    return {
      players: this.options(),
      maxParallel,
      openings: openings.map(([title]) => title),
      history: this.history(),
      batch: this.batch,
      active: this.active,
      candidate: this.candidate,
      error: this.error,
      activity: this.activity?.kind,
      progress: [...this.progress],
      score: tally(games),
      byOpening: openings.map(([name], i) => ({
        name,
        ...tally(games.filter((g) => g.opening === i)),
      })),
      results: games.map(({ moves, ...r }) => ({ ...r, plies: moves.length })),
      positions: this.book.size,
    };
  }
  export(id: string, index: number) {
    if (!this.batch || this.batch.id !== id) throw Error('対抗戦を選び直してください');
    if (index === -1)
      return JSON.stringify(
        {
          batch: this.batch,
          games: this.games(),
          candidate: this.candidate,
          book: Object.fromEntries(
            [...this.book.keys()].map((key) => [key, lookup(this.book, key)]),
          ),
        },
        null,
        2,
      );
    const g = this.results.get(index);
    if (!g) throw Error('この対局は完了していません');
    return kif(this.batch.plan, g);
  }
  private launch(kind: string, run: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    this.error = '';
    const done = Promise.resolve()
      .then(() => run(controller.signal))
      .catch((e) => {
        if (!controller.signal.aborted) this.error = String(e);
      })
      .finally(() => {
        this.activity = undefined;
        this.progress.clear();
      });
    this.activity = { controller, done, kind };
  }
  async stop() {
    const task = this.activity;
    task?.controller.abort();
    await task?.done;
  }
  async action(action: string, input: Input) {
    if (action === 'lookup') {
      const pos = new Position();
      const moves = String(input.moves ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (moves.length > 24) throw Error('24手までを指定してください');
      for (const u of moves) {
        const move = pos.createMoveByUSI(u);
        if (!move || move.usi !== u || !pos.doMove(move)) throw Error('不正な手順です');
      }
      return { moves, rows: lookup(this.book, pos.sfen) };
    }
    if (action === 'stop') {
      if (input.id !== this.batch?.id) throw Error('対象の対抗戦が変わっています');
      await this.stop();
      return this.state();
    }
    if (this.busy) throw Error('処理中です。完了を待つか中断してください');
    if (action === 'select') this.select(input.id);
    else if (action === 'activate') {
      const player = input.player === null ? undefined : this.player(input.player);
      if (player && !player.weights) throw Error('Alpha の棋風を選んでください');
      mkdirSync(this.root, { recursive: true });
      write(this.profilePath, player ?? null);
      this.active = player;
      this.error = '';
    } else if (action === 'train') {
      const batch = this.batch;
      if (
        !batch ||
        input.id !== batch.id ||
        this.results.size !== batch.plan.pairs * 2 ||
        !this.config().enabled
      )
        throw Error('Alpha 有効時に完了した対抗戦を選んでください');
      this.launch('training', async (signal) => {
        const candidate = await trainWeights(this.games(), signal);
        signal.throwIfAborted();
        write(join(this.root, batch.id, 'candidate.json'), candidate);
        this.candidate = candidate;
      });
    } else if (action === 'start' || action === 'resume') {
      const cfg = this.config();
      if (action === 'start') {
        const plan: Plan = {
          a: this.player(input.a),
          b: this.player(input.b),
          pairs: integer(input.pairs, 1, 500),
          ms: integer(input.ms, 20, 10000),
          parallel: integer(input.parallel, 1, maxParallel),
          limit: integer(input.limit, 16, 320),
          opening: integer(input.opening, -1, openings.length - 1),
          seed: integer(input.seed, 0, 999999),
        };
        const id = Date.now() + '-' + randomUUID();
        const batch = {
          id,
          version: packageInfo.version,
          created: new Date().toISOString(),
          plan,
          fingerprint: fingerprint(plan, cfg),
        };
        mkdirSync(join(this.root, id), { recursive: true });
        write(join(this.root, id, 'plan.json'), batch);
        this.select(id);
      }
      const current = this.batch;
      if (!current || (action === 'resume' && input.id !== current.id))
        throw Error('再開する対抗戦を選んでください');
      if (current.version !== packageInfo.version)
        throw Error('Runner のバージョンが異なります。新しい対抗戦を開始してください');
      if (this.results.size === current.plan.pairs * 2) throw Error('この対抗戦は完了しています');
      if (fingerprint(current.plan, cfg) !== current.fingerprint)
        throw Error('USI設定が変わっています。新しい対抗戦を開始してください');
      this.launch('playing', (signal) => this.run(current, cfg.engines, signal));
    } else throw Error('Unknown action');
    return this.state();
  }
  private async run(batch: Batch, configs: UsiEngineConfig[], signal: AbortSignal) {
    const { plan, id } = batch;
    let next = 0;
    const failed = new AbortController();
    const combined = AbortSignal.any([signal, failed.signal]);
    const loop = async () => {
      const lane = new Lane();
      try {
        while (next < plan.pairs * 2) {
          combined.throwIfAborted();
          const index = next++;
          if (this.results.has(index)) continue;
          const result = await play(plan, index, lane, configs, combined, (ply) =>
            this.progress.set(index, ply),
          );
          combined.throwIfAborted();
          write(join(this.root, id, index + '.json'), result);
          this.results.set(index, result);
          addToBook(this.book, result);
          this.progress.delete(index);
        }
      } catch (e) {
        if (!failed.signal.aborted) failed.abort(e);
      } finally {
        lane.close();
      }
    };
    await Promise.all(Array.from({ length: Math.min(plan.parallel, maxParallel) }, loop));
    if (failed.signal.aborted) throw failed.signal.reason;
  }
}
