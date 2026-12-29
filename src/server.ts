import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import packageInfo from '../package.json' with { type: 'json' };
import {
  type CommentaryInput,
  generateOllamaCommentary,
  validateLoopbackUrl,
} from './commentary/ollama';
import { loadHubConfig, validateEngineEntry } from './config';
import { analyse } from './engine';
import { SearchPool } from './engine/worker';
import { LAB_ID, Lab } from './lab/lab';

declare const LAB_HTML: string;
declare const LAB_JS: string;

import { exhibitionMove, generate, inspect, verifiedLines } from './engine/studio';
import {
  listLocalOllamaModels,
  pickWindowsExecutableFile,
  saveHubConfigFile,
  scanEnginesDir,
  testUsiExecutable,
} from './setup-helpers';
import { renderSetupHtml } from './setup-ui';
import { runAlpha } from './usi/alpha';
import { TSUYOURAOU_MICRO, tsuyouraouMicroOptions } from './usi/tsuyouraou';
import { usiAnalyze, usiDeepSearch } from './usi/usi-adapter';
import { type UsiEngineConfig, UsiEngineProcess } from './usi/usi-client';

const DEFAULT_ORIGINS = ['https://sakunokyumei.github.io'];
const LOOPBACK_ORIGIN_RE = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/;
const MAX_BODY_BYTES = 64 * 1024;
const BUILTIN_ID = 'shogicast-alpha';

export interface ModelsHubServerOptions {
  configPath?: string;
  port?: number;
  allowNullOrigin?: boolean;
  allowedOrigins?: string[];
  includeBuiltin?: boolean;
  ollamaModel?: string;
  ollamaUrl?: string;
  engines?: UsiEngineConfig[];
  serverInfo?: { name: string; version: string };
  commentaryHandler?: (req: CommentaryInput, signal: AbortSignal) => Promise<unknown>;
}

export interface ModelsHubInstance {
  server: Server;
  close(): Promise<void>;
}

function parseOriginAllowlist(extra: string[] = []) {
  const envOrigins = (process.env.SHOGICAST_ALLOW_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ORIGINS, ...extra, ...envOrigins]);
}

function isAllowedHost(hostHeader: string | undefined, actualPort: number): boolean {
  if (!hostHeader) return false;
  return (
    hostHeader === `127.0.0.1:${actualPort}` ||
    hostHeader === `localhost:${actualPort}` ||
    hostHeader === `[::1]:${actualPort}`
  );
}

function isAllowedOrigin(
  origin: string | undefined,
  allowlist: Set<string>,
  allowNullOrigin: boolean,
): boolean {
  if (origin === undefined) return true;
  if (origin === 'null') return allowNullOrigin;
  return LOOPBACK_ORIGIN_RE.test(origin) || allowlist.has(origin);
}

function isSameOriginSetup(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (origin === undefined) return true;
  return Boolean(hostHeader && origin === 'http://' + hostHeader);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const declared = req.headers['content-length'];
  if (declared !== undefined && !(Number(declared) <= MAX_BODY_BYTES)) {
    throw Object.assign(new Error('Payload Too Large'), { statusCode: 413 });
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Payload Too Large'), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { statusCode: 400 });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error('JSON object body required'), { statusCode: 400 });
  }
  return parsed as Record<string, unknown>;
}

/**
 * Starts the ShogiCast Model Protocol v1 (shogicast/v1) loopback hub server
 * plus the strict same-origin local setup web UI at GET /.
 */
export function createModelsHubServer(options: ModelsHubServerOptions = {}): ModelsHubInstance {
  const configPath = resolve(options.configPath ?? resolve(process.cwd(), 'models.json'));
  const baseDir = dirname(configPath);
  const port = options.port ?? 4175;
  const allowNullOrigin = Boolean(options.allowNullOrigin);
  const allowlist = parseOriginAllowlist(options.allowedOrigins);
  const serverInfo = options.serverInfo ?? {
    name: 'ShogiCast-Runner Hub',
    version: packageInfo.version,
  };

  let includeBuiltin = options.includeBuiltin !== false;
  let generating = false;
  let lastCatalogRead: number | undefined;
  let engineConfigs: UsiEngineConfig[] = [];
  let usiEngines = new Map<string, UsiEngineProcess>();
  let ollamaModel: string | undefined;
  let ollamaUrl: string | undefined;
  let commentary: ((req: CommentaryInput, signal: AbortSignal) => Promise<unknown>) | undefined;
  let models: Array<{
    id: string;
    name: string;
    capabilities: string[];
    description?: string;
  }> = [];

  const searches = new SearchPool(2);
  const lab = new Lab(baseDir, () => ({ enabled: includeBuiltin, engines: engineConfigs }));
  const labEnabled = () => includeBuiltin && lab.active && !usiEngines.has(LAB_ID);
  const catalog = () =>
    labEnabled()
      ? [...models, { id: LAB_ID, name: 'Lab · ' + lab.active!.name, capabilities: ['engine'] }]
      : models;

  async function applyConfig(cfg: {
    includeBuiltin: boolean;
    engines: UsiEngineConfig[];
    ollamaModel?: string;
    ollamaUrl?: string;
  }) {
    const prevEngines = [...usiEngines.values()];
    const nextMap = new Map<string, UsiEngineProcess>();
    for (const entry of cfg.engines) {
      if (entry.id === BUILTIN_ID) {
        throw new Error(`Reserved engine id cannot be overridden: ${BUILTIN_ID}`);
      }
      if (nextMap.has(entry.id)) {
        throw new Error(`Duplicate engine id: ${entry.id}`);
      }
      nextMap.set(entry.id, new UsiEngineProcess(entry));
    }

    const nextOllamaModel = cfg.ollamaModel?.trim() || undefined;
    const nextOllamaUrl = nextOllamaModel
      ? validateLoopbackUrl(cfg.ollamaUrl ?? 'http://127.0.0.1:11434')
      : undefined;

    includeBuiltin = cfg.includeBuiltin;
    engineConfigs = cfg.engines.map((e) => ({ ...e }));
    usiEngines = nextMap;
    ollamaModel = nextOllamaModel;
    ollamaUrl = nextOllamaUrl;
    commentary =
      options.commentaryHandler ??
      (nextOllamaUrl && nextOllamaModel
        ? (req: CommentaryInput, sig: AbortSignal) =>
            generateOllamaCommentary(nextOllamaUrl, nextOllamaModel, req, sig)
        : undefined);

    models = [
      ...(includeBuiltin
        ? [
            {
              id: BUILTIN_ID,
              name: 'ShogiCast Alpha (Standalone 1M TT)',
              capabilities: ['engine'],
              description: 'Standalone MIT search engine (no browser 80 KiB limit)',
            },
          ]
        : []),
      ...[...usiEngines.values()].map((e) => ({
        id: e.id,
        name: e.name,
        capabilities: ['engine'],
        description: 'External BYO USI engine',
      })),
      ...(ollamaModel
        ? [
            {
              id: 'ollama:' + ollamaModel,
              name: 'Ollama · ' + ollamaModel,
              capabilities: ['commentary'],
            },
          ]
        : []),
    ];

    await Promise.all(prevEngines.map((proc) => proc.close().catch(() => {})));
  }

  void applyConfig({
    includeBuiltin,
    engines: options.engines ?? [],
    ollamaModel: options.ollamaModel,
    ollamaUrl: options.ollamaUrl,
  });

  const resolveEngineId = (requested: unknown): string | null => {
    if (typeof requested === 'string' && requested.trim()) {
      const id = requested.trim();
      if (id === LAB_ID && labEnabled()) return id;
      if (id === BUILTIN_ID && includeBuiltin) return BUILTIN_ID;
      if (usiEngines.has(id)) return id;
      return null;
    }
    if (includeBuiltin) return BUILTIN_ID;
    return usiEngines.keys().next().value ?? null;
  };

  const server = createServer(async (req, res) => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    if (!isAllowedHost(req.headers.host, actualPort)) {
      res.writeHead(403).end();
      return;
    }

    const path = (req.url || '/').split('?')[0];
    const origin = req.headers.origin;

    // Setup routes are strictly same-origin and never expose cross-origin CORS.
    if (path === '/' || path.startsWith('/setup/')) {
      if (!isSameOriginSetup(origin, req.headers.host)) {
        res.writeHead(403).end();
        return;
      }
      const sendLocalJson = (code: number, data: unknown) => {
        res.writeHead(code, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(data));
      };
      if (req.method === 'GET' && path === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(renderSetupHtml(actualPort));
        return;
      }
      if (req.method === 'GET' && path.startsWith('/setup/lab')) {
        if (path === '/setup/lab' || path === '/setup/lab.js') {
          const js = path.endsWith('.js');
          res.writeHead(200, {
            'Content-Type': (js ? 'text/javascript' : 'text/html') + '; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
          });
          res.end(js ? LAB_JS : LAB_HTML);
          return;
        }
        if (path === '/setup/lab/state') {
          try {
            sendLocalJson(200, lab.state());
          } catch {
            sendLocalJson(500, { error: '保存先を確認してください' });
          }
          return;
        }
        const match = /^\/setup\/lab\/([a-f0-9-]+)\/(results.json|[0-9]+\.kif)$/.exec(path);
        if (match) {
          try {
            const json = match[2] === 'results.json';
            const data = lab.export(match[1], json ? -1 : Number.parseInt(match[2], 10));
            res.writeHead(200, {
              'Content-Type': (json ? 'application/json' : 'text/plain') + '; charset=utf-8',
              'Content-Disposition': 'attachment; filename="runner-' + match[2] + '"',
              'Cache-Control': 'no-store',
            });
            res.end(data);
          } catch {
            sendLocalJson(404, { error: 'Not found' });
          }
          return;
        }
      }
      if (req.method === 'GET' && path === '/setup/connection') {
        sendLocalJson(200, {
          secondsAgo:
            lastCatalogRead === undefined
              ? null
              : Math.floor((Date.now() - lastCatalogRead) / 1000),
        });
        return;
      }
      if (req.method === 'GET' && path === '/setup/state') {
        sendLocalJson(200, {
          platform: process.platform,
          configPath,
          includeBuiltin,
          engines: engineConfigs,
          ollama: ollamaModel ? { url: ollamaUrl, model: ollamaModel } : undefined,
          models: catalog(),
        });
        return;
      }
      if (req.method === 'GET' && path === '/setup/scan-engines') {
        sendLocalJson(200, { paths: scanEnginesDir(baseDir) });
        return;
      }
      if (req.method === 'GET' && path === '/setup/ollama-models') {
        sendLocalJson(200, await listLocalOllamaModels(ollamaUrl));
        return;
      }
      if (req.method !== 'POST') {
        sendLocalJson(404, { error: 'Not Found' });
        return;
      }
      let setupBody: Record<string, unknown>;
      try {
        setupBody = await readJsonBody(req);
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode || 400;
        sendLocalJson(code, { error: err instanceof Error ? err.message : 'Bad Request' });
        return;
      }
      try {
        if (path.startsWith('/setup/lab/')) {
          if (req.headers['content-type']?.split(';')[0] !== 'application/json')
            return sendLocalJson(415, { error: 'JSON required' });
          if (path === '/setup/lab/activate' && usiEngines.has(LAB_ID) && setupBody.player !== null)
            throw Error('USI ID shogicast-lab が使用中です');
          sendLocalJson(200, await lab.action(path.slice('/setup/lab/'.length), setupBody));
          return;
        }
        if (path === '/setup/pick-file') {
          sendLocalJson(200, { path: await pickWindowsExecutableFile() });
          return;
        }
        if (path === '/setup/test-engine') {
          const opts =
            setupBody.options &&
            typeof setupBody.options === 'object' &&
            !Array.isArray(setupBody.options)
              ? (setupBody.options as Record<string, string | number | boolean>)
              : undefined;
          if (setupBody.preset === TSUYOURAOU_MICRO) {
            const preset = await tsuyouraouMicroOptions(setupBody.evalDir);
            const options = { ...opts, ...preset };
            const result = await testUsiExecutable(
              String(setupBody.path ?? ''),
              undefined,
              options,
              preset.EvalDir,
            );
            sendLocalJson(200, result.ok ? { ...result, options } : result);
            return;
          }
          sendLocalJson(
            200,
            await testUsiExecutable(String(setupBody.path ?? ''), undefined, opts),
          );
          return;
        }
        if (path === '/setup/save') {
          if (lab.busy) throw Error('対抗戦・学習の中断後に設定を変更してください');
          const nextEngines = Array.isArray(setupBody.engines)
            ? setupBody.engines.map((entry, idx) => validateEngineEntry(entry, idx))
            : engineConfigs;
          const rawOllama =
            setupBody.ollama &&
            typeof setupBody.ollama === 'object' &&
            !Array.isArray(setupBody.ollama)
              ? (setupBody.ollama as { url?: string; model?: string })
              : undefined;
          const nextBuiltin =
            typeof setupBody.includeBuiltin === 'boolean'
              ? setupBody.includeBuiltin
              : includeBuiltin;
          const saved = saveHubConfigFile(configPath, {
            port: actualPort,
            includeBuiltin: nextBuiltin,
            allowNullOrigin,
            engines: nextEngines,
            ...(rawOllama?.model ? { ollama: rawOllama } : {}),
          });
          await applyConfig({
            includeBuiltin: saved.includeBuiltin !== false,
            engines: saved.engines ?? [],
            ollamaModel: saved.ollama?.model,
            ollamaUrl: saved.ollama?.url,
          });
          sendLocalJson(200, { ok: true, models: catalog() });
          return;
        }
        sendLocalJson(404, { error: 'Not Found' });
      } catch (err) {
        sendLocalJson(400, { error: err instanceof Error ? err.message : 'Bad Request' });
      }
      return;
    }

    if (!isAllowedOrigin(origin, allowlist, allowNullOrigin)) {
      res.writeHead(403).end();
      return;
    }

    const cors: Record<string, string> = {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    };
    if (origin !== undefined) {
      cors['Access-Control-Allow-Origin'] = origin;
      cors.Vary = 'Origin';
    }
    if (req.headers['access-control-request-private-network'] === 'true') {
      cors['Access-Control-Allow-Private-Network'] = 'true';
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }

    const sendJson = (code: number, data: unknown) => {
      res.writeHead(code, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };

    if (req.method === 'GET' && path === '/v1/models') {
      if (origin !== undefined) lastCatalogRead = Date.now();
      sendJson(200, { protocol: 'shogicast/v1', server: serverInfo, models: catalog() });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(404, { error: 'Not Found' });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 400;
      sendJson(code, { error: err instanceof Error ? err.message : 'Bad Request' });
      return;
    }

    const controller = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      if (path.startsWith('/v1/studio/') && !includeBuiltin)
        return sendJson(404, { error: 'Alpha disabled' });
      if (path === '/v1/studio/move') {
        try {
          sendJson(200, exhibitionMove(body.sfen, body.style));
        } catch {
          sendJson(400, { error: 'Invalid position or style' });
        }
        return;
      }
      if (path === '/v1/studio/generate') {
        if (generating) return sendJson(429, { error: 'Generation busy' });
        generating = true;
        try {
          sendJson(200, await generate(body, controller.signal));
        } catch {
          if (!controller.signal.aborted) sendJson(400, { error: 'Invalid generation request' });
        } finally {
          generating = false;
        }
        return;
      }
      if (path === '/v1/studio/inspect') {
        try {
          sendJson(200, inspect(body.sfen, body.usi));
        } catch {
          sendJson(400, { error: 'Invalid move' });
        }
        return;
      }
      if (path === '/v1/engine/analyze') {
        if (typeof body.sfen !== 'string' || typeof body.usi !== 'string') {
          sendJson(400, { error: 'sfen and usi strings are required' });
          return;
        }
        const engineId = resolveEngineId(body.model);
        if (!engineId) {
          sendJson(404, { error: 'Unknown engine model: ' + String(body.model ?? '') });
          return;
        }
        if (engineId === BUILTIN_ID) {
          sendJson(200, analyse(body.sfen, body.usi));
          return;
        }
        if (engineId === LAB_ID && labEnabled()) {
          if (searches.full) return sendJson(429, { error: 'Search queue full' });
          const value = await searches.run(
            { sfen: body.sfen, played: body.usi, ms: 300, weights: lab.active!.weights },
            controller.signal,
          );
          if (!value) return sendJson(503, { error: 'Search timeout' });
          sendJson(200, value);
          return;
        }
        const result = await usiAnalyze(
          usiEngines.get(engineId)!,
          body.sfen,
          body.usi,
          controller.signal,
        );
        sendJson(200, result);
        return;
      }

      if (path === '/v1/engine/deep-search') {
        if (typeof body.sfen !== 'string' || typeof body.usi !== 'string') {
          sendJson(400, { error: 'sfen and usi strings are required' });
          return;
        }
        const engineId = resolveEngineId(body.model);
        if (!engineId) {
          sendJson(404, { error: 'Unknown engine model: ' + String(body.model ?? '') });
          return;
        }
        if ((engineId === BUILTIN_ID || (engineId === LAB_ID && labEnabled())) && searches.full)
          return sendJson(429, { error: 'Search queue full' });
        const budgetMs =
          typeof body.budgetMs === 'number' && Number.isFinite(body.budgetMs)
            ? Math.max(100, Math.min(120000, body.budgetMs))
            : 1500;
        const sse = String(req.headers.accept || '').includes('text/event-stream');
        res.writeHead(200, {
          ...cors,
          'Content-Type': sse
            ? 'text/event-stream; charset=utf-8'
            : 'application/x-ndjson; charset=utf-8',
        });
        const emit = (result: unknown) => {
          if (!result || res.destroyed || controller.signal.aborted) return;
          res.write(sse ? `data: ${JSON.stringify(result)}\n\n` : `${JSON.stringify(result)}\n`);
        };
        if (engineId === BUILTIN_ID || (engineId === LAB_ID && labEnabled())) {
          await searches.run(
            {
              sfen: body.sfen,
              played: body.usi,
              ms: budgetMs,
              weights: engineId === LAB_ID ? lab.active!.weights : undefined,
            },
            controller.signal,
            emit,
          );
        } else {
          await usiDeepSearch(
            usiEngines.get(engineId)!,
            body.sfen,
            body.usi,
            budgetMs,
            emit,
            controller.signal,
          );
        }
        if (!res.destroyed) res.end();
        return;
      }

      if (path === '/v1/commentary/generate') {
        if (!commentary) {
          sendJson(404, { error: 'No commentary model configured' });
          return;
        }
        if (body.verifiedOnly === true) {
          let facts: string[];
          try {
            facts = inspect(body.sfen, body.usi).facts;
          } catch {
            return sendJson(400, { error: 'Invalid move' });
          }
          const output = await commentary(
            { positionFacts: facts, move: facts[0] },
            controller.signal,
          );
          return sendJson(200, verifiedLines(facts, output));
        }
        const out = await commentary(body as CommentaryInput, controller.signal);
        sendJson(200, out);
        return;
      }

      sendJson(404, { error: 'Not Found' });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(500, { error: err instanceof Error ? err.message : 'Internal Error' });
      } else if (!res.destroyed) {
        res.end();
      }
    }
  });

  server.listen(port, '127.0.0.1');

  return {
    server,
    async close() {
      searches.close();
      await lab.stop();
      await Promise.all([...usiEngines.values()].map((e) => e.close()));
      if (server.listening) {
        await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      }
    },
  };
}

const helpText = `node dist/server.mjs [options]
ShogiCast-Runner (shogicast/v1) ローカルモデルランナーを起動します。

  -p, --port <n>          待ち受けポート番号 (既定: 4175)
  -c, --config <path>     設定ファイルパス (既定: ./models.json があれば読込)
      --alpha-usi         Alpha 単独の USI モード（HTTP サーバーなし）
      --usi <path>        BYO USI エンジンの実行ファイルパス
      --usi-name <name>   --usi の表示名
      --ollama-model <m>  ローカル Ollama モデルで解説を生成
      --ollama-url <u>    Ollama 接続先 (ループバックのみ、既定: http://127.0.0.1:11434)
      --no-builtin        内蔵 MIT エンジン (shogicast-alpha) を無効化
      --allow-null-origin file:// 単体HTMLからの Origin: null 接続を許可
      --open              起動後にブラウザでかんたん設定画面を開く
  -h, --help              このヘルプを表示`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--alpha-usi') runAlpha();
  else await startHub();
}

async function startHub() {
  const cfg = loadHubConfig();
  if (cfg.help) {
    console.log(helpText);
    process.exit(0);
  }
  const hub = createModelsHubServer(cfg);
  await once(hub.server, 'listening');
  const addr = hub.server.address();
  const actual = typeof addr === 'object' && addr ? addr.port : cfg.port;
  const setupUrl = `http://127.0.0.1:${actual}/`;
  console.log(`ShogiCast-Runner listening on ${setupUrl}`);
  console.log(
    `Connect ShogiCast Web: https://sakunokyumei.github.io/ShogiCast/?model-server=http://127.0.0.1:${actual}`,
  );
  console.log(`Registered engines: ${cfg.engines.length} (built-in: ${cfg.includeBuiltin})`);

  if (cfg.open && process.platform === 'win32') {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', setupUrl], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    }).on('error', () => console.log(setupUrl));
  }

  const shutdown = () => {
    void hub.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
