import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Color } from 'tsshogi';
import { afterEach, describe, expect, it } from 'vitest';
import { createModelsHubServer, type ModelsHubInstance } from '../src/server';
import { usiAnalyze, usiScoreToSente } from '../src/usi/usi-adapter';
import { parseUsiInfoLine, sanitizeUsiLine, UsiEngineProcess } from '../src/usi/usi-client';

const START_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
const MOCK_USI_PATH = resolve(process.cwd(), 'tests/fixtures/mock-usi.mjs');

const hubs: ModelsHubInstance[] = [];
const procs: UsiEngineProcess[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  while (procs.length) {
    await procs.pop()!.close();
  }
  while (hubs.length) {
    await hubs.pop()!.close();
  }
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('BYO USI engine process & adapter', () => {
  it('converts USI centipawn & mate scores into Sente perspective', () => {
    expect(usiScoreToSente({ type: 'cp', value: 120 }, Color.BLACK)).toEqual({ score: 120 });
    expect(usiScoreToSente({ type: 'cp', value: 120 }, Color.WHITE)).toEqual({ score: -120 });
    expect(usiScoreToSente({ type: 'mate', value: 3 }, Color.BLACK)).toEqual({
      score: 29997,
      mateDistance: 3,
    });
    expect(usiScoreToSente({ type: 'mate', value: 3 }, Color.WHITE)).toEqual({
      score: -29997,
      mateDistance: 3,
    });
    expect(usiScoreToSente({ type: 'mate', value: -2 }, Color.WHITE)).toEqual({
      score: 29998,
      mateDistance: -2,
    });
  });

  it('rejects newline injection and speaks real USI handshake + abort cleanly', async () => {
    expect(() => sanitizeUsiLine('foo\nquit', 'option')).toThrow();

    const engine = new UsiEngineProcess({
      id: 'mock',
      name: 'Mock USI',
      path: process.execPath,
      args: [MOCK_USI_PATH],
      options: { Threads: 2 },
    });
    procs.push(engine);

    await engine.ensureReady();
    expect(engine.engineMeta.name).toBe('Mock USI Engine');

    const ctrl = new AbortController();
    const aborted = engine.search(
      `position sfen ${START_SFEN}`,
      800,
      (info) => {
        if ((info.depth ?? 0) >= 3) ctrl.abort();
      },
      ctrl.signal,
    );
    await expect(aborted).rejects.toThrow(/Abort/);

    // Subsequent serialized search works cleanly even right after stop cancellation
    const afterAbort = await engine.search(`position sfen ${START_SFEN}`, 80);
    expect(afterAbort.bestmove).toBe('7g7f');
    expect(afterAbort.info?.depth).toBeGreaterThanOrEqual(3);
  });

  it('keeps the exact principal score through bounds, other candidates, and progress lines', async () => {
    expect(parseUsiInfoLine('info depth 8 multipv 2 score mate - upperbound pv 7g7f')).toEqual({
      depth: 8,
      multipv: 2,
      score: { type: 'mate', value: -1, bound: 'upperbound' },
      pv: ['7g7f'],
    });
    expect(parseUsiInfoLine('info depth 9 string score cp 400')).toEqual({ depth: 9 });
    const engine = new UsiEngineProcess({
      id: 'noisy',
      name: 'Noisy USI',
      path: process.execPath,
      args: [MOCK_USI_PATH, 'changed-pv'],
    });
    procs.push(engine);
    expect(engine.analyzeMs).toBe(450);
    const depths: number[] = [];
    const outcome = await engine.search(`position sfen ${START_SFEN}`, 60, (info) =>
      depths.push(info.depth!),
    );
    expect(depths).toEqual([3, 6, 7]);
    expect(outcome.info).toMatchObject({
      depth: 6,
      score: { type: 'cp', value: 85 },
      pv: ['7g7f', '3c3d'],
    });
  });

  it('does not invent a zero evaluation when the engine only supplies bounds', async () => {
    const engine = new UsiEngineProcess({
      id: 'bounds-only',
      name: 'Bounds-only USI',
      path: process.execPath,
      args: [MOCK_USI_PATH, 'no-exact'],
      analyzeMs: 60,
    });
    procs.push(engine);
    await expect(usiAnalyze(engine, START_SFEN, '7g7f')).rejects.toThrow('no exact score');
  });
});

describe('ShogiCast-Runner HTTP hub', () => {
  it('serves built-in + BYO USI models and enforces CORS/PNA/Host/Origin security', async () => {
    const hub = createModelsHubServer({
      port: 0,
      engines: [
        {
          id: 'mock-usi',
          name: 'Mock USI Engine',
          path: process.execPath,
          args: [MOCK_USI_PATH],
          analyzeMs: 60,
        },
      ],
    });
    hubs.push(hub);
    if (!hub.server.listening) await once(hub.server, 'listening');
    const port = (hub.server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Discovery lists both built-in shogicast-alpha and BYO USI engine
    const modelsRes = await fetch(base + '/v1/models');
    expect(modelsRes.status).toBe(200);
    const modelsBody = (await modelsRes.json()) as {
      protocol: string;
      models: Array<{ id: string }>;
    };
    expect(modelsBody.protocol).toBe('shogicast/v1');
    expect(modelsBody.models.map((m) => m.id)).toEqual(['shogicast-alpha', 'mock-usi']);

    // GitHub Pages HTTPS origin preflight + PNA
    const preflight = await fetch(base + '/v1/engine/analyze', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://sakunokyumei.github.io',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(
      'https://sakunokyumei.github.io',
    );
    expect(preflight.headers.get('access-control-allow-private-network')).toBe('true');

    // Disallowed origins & spoofed Host rejected
    expect(
      (await fetch(base + '/v1/models', { headers: { Origin: 'https://evil.example' } })).status,
    ).toBe(403);
    expect((await fetch(base + '/v1/models', { headers: { Origin: 'null' } })).status).toBe(403);
    const spoofHostStatus = await new Promise<number>((resolveStatus, reject) => {
      const req = httpRequest(
        {
          hostname: '127.0.0.1',
          port,
          path: '/v1/models',
          method: 'GET',
          headers: { Host: 'evil.example:' + port },
        },
        (res) => {
          res.resume();
          resolveStatus(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(spoofHostStatus).toBe(403);

    // Built-in engine analyze
    const alphaRes = await fetch(base + '/v1/engine/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'shogicast-alpha', sfen: START_SFEN, usi: '7g7f' }),
    });
    expect(alphaRes.status).toBe(200);
    const alphaData = (await alphaRes.json()) as { best: string };
    expect(alphaData.best).toMatch(/^[1-9][a-i][1-9][a-i]\+?$/);

    // BYO USI engine analyze (probing alternative move -> calculates exact loss!)
    const usiAnalyzeRes = await fetch(base + '/v1/engine/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'mock-usi', sfen: START_SFEN, usi: '2g2f' }),
    });
    expect(usiAnalyzeRes.status).toBe(200);
    const usiData = (await usiAnalyzeRes.json()) as {
      best: string;
      score: number;
      loss: number;
      actualLine: string[];
    };
    expect(usiData.best).toBe('7g7f');
    expect(usiData.score).toBe(40);
    expect(usiData.loss).toBe(45);
    expect(usiData.actualLine[0]).toBe('2g2f');

    // BYO USI streaming deep-search (NDJSON)
    const deepRes = await fetch(base + '/v1/engine/deep-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({ model: 'mock-usi', sfen: START_SFEN, usi: '7g7f', budgetMs: 150 }),
    });
    expect(deepRes.status).toBe(200);
    const lines = (await deepRes.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { depth: number; best: string });
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.at(-1)?.best).toBe('7g7f');
    expect(lines.at(-1)?.depth).toBe(6);
  });

  it('forwards position facts to Ollama and accepts older commentary requests', async () => {
    const received: Array<{ recentMoves: string[]; positionFacts: string[] }> = [];
    const ollama = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { messages } = JSON.parse(body) as { messages: Array<{ content: string }> };
      received.push(JSON.parse(messages[1].content.split('\n')[1]));
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              lines: [{ role: 'commentator', text: '角道が開きました。' }],
            }),
          },
        }),
      );
    }).listen(0, '127.0.0.1');
    await once(ollama, 'listening');
    try {
      const hub = createModelsHubServer({
        port: 0,
        ollamaModel: 'test',
        ollamaUrl: 'http://127.0.0.1:' + (ollama.address() as AddressInfo).port,
      });
      hubs.push(hub);
      if (!hub.server.listening) await once(hub.server, 'listening');
      const url =
        'http://127.0.0.1:' +
        (hub.server.address() as AddressInfo).port +
        '/v1/commentary/generate';
      const context = { recentMoves: ['☗７六歩'], positionFacts: ['角道が開きました。'] };
      for (const fields of [{}, context]) {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'ollama:test', ply: 2, move: '☖３四歩', ...fields }),
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          lines: [{ role: 'commentator', text: '角道が開きました。' }],
        });
      }
      expect(received).toEqual([
        expect.objectContaining({ recentMoves: [], positionFacts: [] }),
        expect.objectContaining(context),
      ]);
    } finally {
      await new Promise<void>((done) => ollama.close(() => done()));
    }
  });

  it('rejects missing or modified TsuyouraOu weights before starting an engine', async () => {
    const evalDir = mkdtempSync(join(tmpdir(), 'sc-runner-eval-'));
    tempDirs.push(evalDir);
    const hub = createModelsHubServer({ port: 0 });
    hubs.push(hub);
    if (!hub.server.listening) await once(hub.server, 'listening');
    const base = `http://127.0.0.1:${(hub.server.address() as AddressInfo).port}`;
    const testPreset = () =>
      fetch(base + '/setup/test-engine', {
        method: 'POST',
        headers: { Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preset: 'tsuyouraou-11micro',
          evalDir,
          path: 'never-start-this-engine',
        }),
      });

    const missing = await testPreset();
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: expect.stringContaining('nn.bin') });

    // A file of the right size still has to match the published digest.
    writeFileSync(join(evalDir, 'nn.bin'), Buffer.alloc(3864610));
    const modified = await testPreset();
    expect(modified.status).toBe(400);
    expect(await modified.json()).toMatchObject({ error: expect.stringContaining('SHA-256') });
    const state = await fetch(base + '/setup/state').then((res) => res.json());
    expect(state).toMatchObject({ engines: [] });
  });

  it('serves same-origin setup UI, isolates /setup/* from CORS, and hot-reloads saved config', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sc-runner-setup-'));
    tempDirs.push(tempDir);
    const configPath = join(tempDir, 'models.json');
    const launcherPath =
      process.platform === 'win32' ? join(tempDir, 'mock-usi.cmd') : join(tempDir, 'mock-usi.sh');

    if (process.platform === 'win32') {
      writeFileSync(launcherPath, `@"${process.execPath}" "${MOCK_USI_PATH}"\r\n`, 'utf8');
    } else {
      writeFileSync(
        launcherPath,
        `#!/bin/sh\nexec "${process.execPath}" "${MOCK_USI_PATH}"\n`,
        'utf8',
      );
      chmodSync(launcherPath, 0o755);
    }

    const hub = createModelsHubServer({ port: 0, configPath });
    hubs.push(hub);
    if (!hub.server.listening) await once(hub.server, 'listening');
    const port = (hub.server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Setup HTML UI renders cleanly
    const htmlRes = await fetch(base + '/');
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(await htmlRes.text()).toContain('ShogiCast-Runner かんたん設定');
    const connection = () => fetch(base + '/setup/connection').then((res) => res.json());
    expect(await connection()).toEqual({ secondsAgo: null });
    const headers = { Origin: 'https://sakunokyumei.github.io' };
    expect((await fetch(base + '/setup/connection', { headers })).status).toBe(403);
    await fetch(base + '/v1/models', { headers: { Origin: 'https://evil.example' } });
    expect(await connection()).toEqual({ secondsAgo: null });
    await fetch(base + '/v1/models', { headers });
    expect(await connection()).toEqual({ secondsAgo: expect.any(Number) });

    // Cross-origin /setup/* requests MUST be rejected (even from allowed GitHub Pages origin)
    expect(
      (
        await fetch(base + '/setup/state', {
          headers: { Origin: 'https://sakunokyumei.github.io' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(base + '/setup/save', {
          method: 'POST',
          headers: {
            Origin: 'https://evil.example',
            'Content-Type': 'application/json',
          },
          body: '{}',
        })
      ).status,
    ).toBe(403);

    // On Windows .cmd requires cmd.exe unless invoked via mock-usi.mjs directly,
    // so verify test-engine on POSIX launcher and save/hot-reload on both OSes.
    if (process.platform !== 'win32') {
      const testRes = await fetch(base + '/setup/test-engine', {
        method: 'POST',
        headers: { Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: launcherPath }),
      });
      expect(testRes.status).toBe(200);
      const tested = (await testRes.json()) as { ok: boolean; idName?: string };
      expect(tested.ok).toBe(true);
      expect(tested.idName).toBe('Mock USI Engine');
    }

    // Save hot-reloads models.json and updates GET /v1/models immediately without restart
    const saveRes = await fetch(base + '/setup/save', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        includeBuiltin: true,
        engines: [
          {
            id: 'hot-usi',
            name: 'Hot Reloaded USI',
            path: process.execPath,
            args: [MOCK_USI_PATH],
          },
        ],
      }),
    });
    expect(saveRes.status).toBe(200);
    const savedFile = JSON.parse(readFileSync(configPath, 'utf8')) as {
      engines: Array<{ id: string }>;
    };
    expect(savedFile.engines.map((e) => e.id)).toEqual(['hot-usi']);

    const afterModels = (await (await fetch(base + '/v1/models')).json()) as {
      models: Array<{ id: string }>;
    };
    expect(afterModels.models.map((m) => m.id)).toEqual(['shogicast-alpha', 'hot-usi']);
  });
});
