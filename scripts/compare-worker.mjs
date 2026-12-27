import { parentPort, workerData } from 'node:worker_threads';
import { deepSearch as previous } from 'alpha-v03';
import { Position } from 'tsshogi';
import { deepSearch as current, listLegalMoves } from '../src/engine/index.ts';
import { play } from '../src/lab/game.ts';

async function compare() {
  const { id, pairs, ms, parallel } = workerData;
  // Distinct seat markers route each request to the corresponding engine.
  const plan = {
    a: { weights: {} },
    b: { weights: {} },
    opening: -1,
    seed: 0,
    limit: 200,
    pairs,
    ms,
    parallel,
  };
  for (let k = id; k < pairs; k += parallel) {
    for (const index of [2 * k, 2 * k + 1]) {
      const timeouts = [0, 0],
        depths = [0, 0],
        counts = [0, 0];
      const lane = {
        search: ({ sfen, weights }) => {
          const i = weights === plan.a.weights ? 0 : 1;
          // v0.3.0 needs a played move. Supply the same deterministic reference
          // and the same legal fallback to both versions for every position.
          const reference = listLegalMoves(Position.newBySFEN(sfen))[0].usi;
          const r = (i ? previous : current)(sfen, reference, ms);
          counts[i]++;
          if (!r) timeouts[i]++;
          else depths[i] += r.depth;
          return r ?? { best: reference, nodes: 0, depth: 0 };
        },
      };
      const game = await play(plan, index, lane, [], new AbortController().signal, () => {});
      parentPort.postMessage({ ...game, timeouts, depths, counts });
    }
  }
}
void compare();
