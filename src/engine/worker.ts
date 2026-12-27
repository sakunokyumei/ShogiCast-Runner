import { Worker } from 'node:worker_threads';
import type { DeepResult } from './deep-search';
import type { Job } from './search-worker';

declare const SEARCH_WORKER: string;
type Reply = { progress?: DeepResult; error?: string; result?: DeepResult };

// A lane owns its TT and runs at most one synchronous search. Cancelling
// destroys only this lane, including the previous request's pending messages.
export class Lane {
  private worker?: Worker;
  private cancel?: () => void;
  async search(job: Job, signal: AbortSignal, emit?: (result: DeepResult) => void) {
    signal.throwIfAborted();
    if (this.cancel) throw Error('Lane busy');
    const worker = (this.worker ??= new Worker(SEARCH_WORKER, { eval: true }));
    return new Promise<DeepResult | undefined>((resolve, reject) => {
      const cleanup = () => {
        worker.off('message', onMessage);
        worker.off('error', fail);
        worker.off('exit', exit);
        signal.removeEventListener('abort', abort);
        this.cancel = undefined;
      };
      const fail = (err: Error) => {
        cleanup();
        this.worker = undefined;
        void worker.terminate();
        reject(err);
      };
      const exit = () => fail(Error('Search worker stopped'));
      const abort = () => fail(new DOMException('Aborted', 'AbortError'));
      const onMessage = (reply: Reply) => {
        if (reply.progress) {
          emit?.(reply.progress);
          return;
        }
        cleanup();
        if (reply.error) reject(Error(reply.error));
        else resolve(reply.result);
      };
      this.cancel = abort;
      worker.on('message', onMessage).once('error', fail).once('exit', exit);
      signal.addEventListener('abort', abort, { once: true });
      worker.postMessage({ ...job, stream: !!emit });
    });
  }
  close() {
    this.cancel?.();
    void this.worker?.terminate();
    this.worker = undefined;
  }
}

export class SearchPool {
  private free: Lane[];
  private lanes: Lane[];
  private queue: (() => void)[] = [];
  private closed = false;
  constructor(count: number) {
    this.lanes = Array.from({ length: count }, () => new Lane());
    this.free = this.lanes.slice();
  }
  get full() {
    return this.closed || this.queue.length >= 12;
  }
  run(job: Job, signal: AbortSignal, emit?: (result: DeepResult) => void) {
    if (this.full) throw Error('Search queue full');
    signal.throwIfAborted();
    return new Promise<DeepResult | undefined>((resolve, reject) => {
      const abort = () => {
        const i = this.queue.indexOf(start);
        if (i >= 0) this.queue.splice(i, 1);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const start = () => {
        signal.removeEventListener('abort', abort);
        if (this.closed) return abort();
        const lane = this.free.pop()!;
        lane
          .search(job, signal, emit)
          .then(resolve, reject)
          .finally(() => {
            this.free.push(lane);
            this.queue.shift()?.();
          });
      };
      if (this.free.length) start();
      else {
        this.queue.push(start);
        signal.addEventListener('abort', abort, { once: true });
      }
    });
  }
  close() {
    this.closed = true;
    for (const start of this.queue.splice(0)) start();
    for (const l of this.lanes) l.close();
  }
}
