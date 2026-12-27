import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';

const baseline = '57dee2d71fa9364bcae3d42353dc9a5ade9145a7';
const pairs = Number(process.argv[2] ?? 32);
const ms = Number(process.argv[3] ?? 50);
if (
  !Number.isInteger(pairs) ||
  pairs < 1 ||
  pairs > 500 ||
  !Number.isInteger(ms) ||
  ms < 20 ||
  ms > 10000
)
  throw Error('Usage: npm run compare -- [pairs:1..500] [ms:20..10000]');
const parallel = Math.min(4, pairs, Math.max(1, availableParallelism() - 1));
const tmp = mkdtempSync(join(tmpdir(), 'runner-v03-'));
function compile() {
  try {
    // Read only the tagged release's engine code, without touching the working tree.
    for (const module of ['index', 'moves', 'analysis', 'deep-search', 'search-board']) {
      const name = module + '.ts';
      writeFileSync(
        join(tmp, name),
        execFileSync('git', ['show', baseline + ':src/engine/' + name], { windowsHide: true }),
      );
    }
    return buildSync({
      entryPoints: ['scripts/compare-worker.mjs'],
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      bundle: true,
      write: false,
      nodePaths: [resolve('node_modules')],
      alias: { 'alpha-v03': join(tmp, 'index.ts') },
    }).outputFiles[0].text;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
const source = compile();
const games = [];
const workers = [];
try {
  await Promise.all(
    Array.from(
      { length: parallel },
      (_, id) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(source, {
            eval: true,
            workerData: { id, pairs, ms, parallel },
          });
          workers.push(worker);
          worker.on('error', reject);
          worker.on('message', (game) => {
            games.push(game);
            if (games.length % 8 === 0) console.log(games.length + ' / ' + pairs * 2);
          });
          worker.on('exit', (code) => (code ? reject(Error('Worker exited ' + code)) : resolve()));
        }),
    ),
  );
} finally {
  await Promise.all(workers.map((worker) => worker.terminate()));
}
games.sort((a, b) => a.index - b.index);
if (games.length !== pairs * 2) throw Error('Incomplete benchmark');
const score = { wins: 0, losses: 0, draws: 0, limits: 0 };
const sides = ['worktree', 'v0.3.0'].map((name, i) => ({
  name,
  moves: games.reduce((n, g) => n + g.counts[i], 0),
  timeouts: games.reduce((n, g) => n + g.timeouts[i], 0),
}));
for (const game of games) {
  if (game.reason === 'limit') score.limits++;
  else if (!game.winner) score.draws++;
  else if (game.winner === (game.index % 2 ? 'white' : 'black')) score.wins++;
  else score.losses++;
}
mkdirSync('dist', { recursive: true });
const out = 'dist/comparison-' + Date.now() + '.json';
writeFileSync(
  out,
  JSON.stringify({ baseline, pairs, ms, parallel, limit: 200, score, sides, games }, null, 2),
);
console.log({ score, sides, out });
