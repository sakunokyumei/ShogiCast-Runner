import { parentPort } from 'node:worker_threads';
import { deepSearch } from './deep-search';
import type { Weights } from './search-board';

export type Job = {
  sfen: string;
  played: string | null;
  ms: number;
  depth?: number;
  weights?: Weights;
  stream?: boolean;
};
const port = parentPort!;
port.on('message', (job: Job) => {
  try {
    const result = deepSearch(
      job.sfen,
      job.played,
      job.ms,
      job.stream ? (progress) => port.postMessage({ progress }) : undefined,
      job.depth ?? 20,
      job.weights,
    );
    port.postMessage({ result });
  } catch (e) {
    port.postMessage({ error: String(e) });
  }
});
