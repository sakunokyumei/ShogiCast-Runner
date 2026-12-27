import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { dirname } from 'node:path';

export interface UsiScore {
  type: 'cp' | 'mate';
  value: number;
  bound?: 'lowerbound' | 'upperbound';
}

export interface UsiInfo {
  depth?: number;
  seldepth?: number;
  nodes?: number;
  time?: number;
  multipv?: number;
  score?: UsiScore;
  pv?: string[];
}

export interface UsiSearchOutcome {
  bestmove: string;
  ponder?: string;
  info?: UsiInfo;
  elapsed: number;
}

export interface UsiEngineConfig {
  id: string;
  name: string;
  path: string;
  args?: string[];
  cwd?: string;
  options?: Record<string, string | number | boolean>;
  analyzeMs?: number;
}

export const DEFAULT_ANALYZE_MS = 450;

export function sanitizeUsiLine(value: string, label: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Invalid control characters in USI ${label}`);
  }
  return value;
}

export function parseUsiInfoLine(line: string): UsiInfo | null {
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'info' || tokens[1] === 'string') return null;
  const info: UsiInfo = {};
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'string') break;
    if (t === 'depth' && i + 1 < tokens.length) {
      const n = Number(tokens[++i]);
      if (Number.isFinite(n)) info.depth = n;
    } else if (t === 'seldepth' && i + 1 < tokens.length) {
      const n = Number(tokens[++i]);
      if (Number.isFinite(n)) info.seldepth = n;
    } else if (t === 'nodes' && i + 1 < tokens.length) {
      const n = Number(tokens[++i]);
      if (Number.isFinite(n)) info.nodes = n;
    } else if (t === 'time' && i + 1 < tokens.length) {
      const n = Number(tokens[++i]);
      if (Number.isFinite(n)) info.time = n;
    } else if (t === 'multipv' && i + 1 < tokens.length) {
      const n = Number(tokens[++i]);
      if (Number.isInteger(n) && n > 0) info.multipv = n;
    } else if (t === 'score' && i + 2 < tokens.length) {
      const kind = tokens[++i];
      const rawVal = tokens[++i];
      if (kind === 'cp') {
        const n = Number(rawVal);
        if (Number.isFinite(n)) info.score = { type: 'cp', value: n };
      } else if (kind === 'mate') {
        if (rawVal === '+') info.score = { type: 'mate', value: 1 };
        else if (rawVal === '-') info.score = { type: 'mate', value: -1 };
        else {
          const n = Number(rawVal);
          if (Number.isFinite(n)) info.score = { type: 'mate', value: n };
        }
      }
      const bound = tokens[i + 1];
      if (info.score && (bound === 'lowerbound' || bound === 'upperbound')) {
        info.score.bound = bound;
        i++;
      }
    } else if (t === 'pv') {
      info.pv = tokens.slice(i + 1).filter(Boolean);
      break;
    }
  }
  return info.depth !== undefined || info.score !== undefined || info.pv?.length ? info : null;
}

/**
 * Manages one local BYO USI child process over stdin/stdout with serialized searches
 * and newline-injection guards. Never invokes a shell.
 */
export class UsiEngineProcess {
  readonly id: string;
  readonly name: string;
  readonly analyzeMs: number;
  readonly #config: UsiEngineConfig;

  #proc: ChildProcessWithoutNullStreams | null = null;
  #readyPromise: Promise<void> | null = null;
  #tail: Promise<unknown> = Promise.resolve();
  #buffer = '';
  #lineListeners = new Set<(line: string) => void>();
  #exitListeners = new Set<(err: Error) => void>();
  #engineMeta: { name?: string; author?: string } = {};

  constructor(config: UsiEngineConfig) {
    this.id = config.id;
    this.name = config.name;
    this.analyzeMs = Math.max(
      50,
      Math.min(10000, Math.round(config.analyzeMs ?? DEFAULT_ANALYZE_MS)),
    );
    this.#config = config;
  }

  get engineMeta() {
    return this.#engineMeta;
  }

  #send(line: string) {
    const clean = sanitizeUsiLine(line, 'command');
    if (!this.#proc?.stdin.writable) {
      throw new Error(`USI engine ${this.id} process is not writable`);
    }
    this.#proc.stdin.write(clean + '\n');
  }

  #resetProcess(reason: Error) {
    this.#proc = null;
    this.#readyPromise = null;
    this.#buffer = '';
    for (const notify of this.#exitListeners) notify(reason);
    this.#exitListeners.clear();
    this.#lineListeners.clear();
  }

  #waitForLine(match: (line: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`USI engine ${this.id} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      const onLine = (line: string) => {
        if (match(line)) {
          cleanup();
          resolve(line);
        }
      };
      const onExit = (err: Error) => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.#lineListeners.delete(onLine);
        this.#exitListeners.delete(onExit);
      };
      this.#lineListeners.add(onLine);
      this.#exitListeners.add(onExit);
    });
  }

  #spawnProcess() {
    if (this.#proc) return;
    const proc = spawn(this.#config.path, this.#config.args ?? [], {
      cwd: this.#config.cwd ?? dirname(this.#config.path),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.#proc = proc;
    this.#buffer = '';

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => {
      this.#buffer += chunk;
      let idx = this.#buffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.#buffer.slice(0, idx).replace(/\r$/, '');
        this.#buffer = this.#buffer.slice(idx + 1);
        for (const fn of [...this.#lineListeners]) fn(line);
        idx = this.#buffer.indexOf('\n');
      }
    });
    // A child exiting during stop/quit may close stdin before the write completes.
    proc.stdin.on('error', () => {
      if (this.#proc === proc) proc.kill();
    });
    proc.stderr.resume();
    proc.on('error', (err) => {
      if (this.#proc === proc) {
        this.#resetProcess(err instanceof Error ? err : new Error(String(err)));
      }
    });
    proc.on('close', (code) => {
      if (this.#proc === proc) {
        this.#resetProcess(new Error(`USI engine ${this.id} exited (code ${code ?? 'unknown'})`));
      }
    });
  }

  async ensureReady(onReadyInfo?: (line: string) => void): Promise<void> {
    if (this.#readyPromise) return this.#readyPromise;
    this.#readyPromise = (async () => {
      try {
        this.#spawnProcess();
        const metaWaiter = (line: string) => {
          if (line.startsWith('id name ')) this.#engineMeta.name = line.slice(8).trim();
          else if (line.startsWith('id author ')) this.#engineMeta.author = line.slice(10).trim();
          return line.trim() === 'usiok';
        };
        // Child stdout events run on a later turn. Only install a waiter
        // after a successful synchronous write, since abort can close stdin.
        this.#send('usi');
        await this.#waitForLine(metaWaiter, 10000);

        if (this.#config.options) {
          for (const [key, val] of Object.entries(this.#config.options)) {
            const cleanKey = sanitizeUsiLine(key, 'option name');
            const cleanVal = sanitizeUsiLine(String(val), 'option value');
            this.#send(`setoption name ${cleanKey} value ${cleanVal}`);
          }
        }
        this.#send('isready');
        await this.#waitForLine((line) => {
          if (line.startsWith('info string ')) onReadyInfo?.(line);
          return line.trim() === 'readyok';
        }, 15000);
      } catch (err) {
        await this.close().catch(() => {});
        throw err;
      }
    })();
    return this.#readyPromise;
  }

  // Dedicated tournament process, called once before its first search.
  async newGame() {
    await this.ensureReady();
    this.#send('usinewgame');
  }

  search(
    positionCmd: string,
    movetimeMs: number,
    onInfo?: (info: UsiInfo) => void,
    signal?: AbortSignal,
  ): Promise<UsiSearchOutcome> {
    const cleanPos = sanitizeUsiLine(positionCmd, 'position');
    const cleanMs = Math.max(20, Math.min(120000, Math.round(movetimeMs)));

    return new Promise((resolveCaller, rejectCaller) => {
      if (signal?.aborted) {
        rejectCaller(new DOMException('Aborted', 'AbortError'));
        return;
      }

      let callerSettled = false;
      const runSerialized = async () => {
        if (signal?.aborted) {
          if (!callerSettled) {
            callerSettled = true;
            rejectCaller(new DOMException('Aborted', 'AbortError'));
          }
          return;
        }
        await this.ensureReady();
        if (signal?.aborted) {
          if (!callerSettled) {
            callerSettled = true;
            rejectCaller(new DOMException('Aborted', 'AbortError'));
          }
          return;
        }

        const started = performance.now();
        const scoredLines = new Map<string, UsiInfo>();
        let scoreWithoutPv: UsiInfo | undefined;
        let stopSent = false;

        const onLine = (line: string) => {
          if (line.startsWith('info ')) {
            const parsed = parseUsiInfoLine(line);
            if (!parsed?.score || parsed.score.bound || (parsed.multipv ?? 1) !== 1) return;
            const move = parsed.pv?.[0];
            if (move) {
              scoredLines.set(move, parsed);
              if (!stopSent && !callerSettled) onInfo?.(parsed);
            } else {
              scoreWithoutPv = parsed;
            }
          }
        };
        this.#lineListeners.add(onLine);

        const onAbort = () => {
          if (!stopSent) {
            stopSent = true;
            try {
              this.#send('stop');
            } catch {
              /* ignore if exited */
            }
          }
          if (!callerSettled) {
            callerSettled = true;
            rejectCaller(new DOMException('Aborted', 'AbortError'));
          }
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        try {
          this.#send(cleanPos);
          this.#send(`go movetime ${cleanMs}`);
          const bestLine = await this.#waitForLine(
            (line) => line.startsWith('bestmove '),
            cleanMs + 10000,
          );
          const parts = bestLine.trim().split(/\s+/);
          const bestmove = parts[1] ?? '';
          const ponder = parts[2] === 'ponder' ? parts[3] : undefined;
          const latestInfo =
            scoredLines.get(bestmove) ?? (scoredLines.size ? undefined : scoreWithoutPv);
          const outcome: UsiSearchOutcome = {
            bestmove,
            ...(ponder ? { ponder } : {}),
            ...(latestInfo ? { info: latestInfo } : {}),
            elapsed: Math.round(performance.now() - started),
          };
          if (!callerSettled) {
            callerSettled = true;
            resolveCaller(outcome);
          }
        } catch (err) {
          if (stopSent) {
            // Engine failed to answer `stop` in time; reset cleanly for the next request.
            await this.close().catch(() => {});
          }
          if (!callerSettled) {
            callerSettled = true;
            rejectCaller(err);
          }
        } finally {
          signal?.removeEventListener('abort', onAbort);
          this.#lineListeners.delete(onLine);
        }
      };

      this.#tail = this.#tail.then(runSerialized, runSerialized).catch((err) => {
        if (!callerSettled) {
          callerSettled = true;
          rejectCaller(err);
        }
      });
    });
  }

  async close(): Promise<void> {
    const proc = this.#proc;
    this.#readyPromise = null;
    if (!proc) return;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(killTimer);
        resolve();
      };
      const killTimer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          /* ignore */
        }
        finish();
      }, 1000);
      proc.once('close', finish);
      try {
        if (proc.stdin.writable) proc.stdin.end('quit\n');
      } catch {
        try {
          proc.kill();
        } catch {
          /* ignore */
        }
        finish();
      }
    });
    if (this.#proc === proc) {
      this.#resetProcess(new Error('Closed'));
    }
  }
}
