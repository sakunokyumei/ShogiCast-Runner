import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Color } from 'tsshogi';
import { afterEach, describe, expect, it } from 'vitest';
import { createModelsHubServer, type ModelsHubInstance } from '../src/server';
import { usiScoreToSente } from '../src/usi/usi-adapter';
import { sanitizeUsiLine, UsiEngineProcess } from '../src/usi/usi-client';

const START_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
const MOCK_USI_PATH = resolve(process.cwd(), 'tests/fixtures/mock-usi.mjs');

const hubs: ModelsHubInstance[] = [];
const procs: UsiEngineProcess[] = [];

afterEach(async () => {
  while (procs.length) {
    await procs.pop()!.close();
  }
  while (hubs.length) {
    await hubs.pop()!.close();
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
});
