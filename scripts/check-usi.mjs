import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createModelsHubServer } from '../dist/server.mjs';

// Use the release artifact on both sides of the USI bridge, with no external engine required.
const dir = mkdtempSync(join(tmpdir(), 'shogicast-smoke-'));
const engine = {
  id: 'process',
  name: 'Alpha USI',
  path: process.execPath,
  args: [resolve('dist/server.mjs'), '--alpha-usi'],
  options: { Style: 'ranging' },
  analyzeMs: 100,
};
const hub = createModelsHubServer({
  port: 0,
  configPath: join(dir, 'models.json'),
  engines: [engine],
});
try {
  await once(hub.server, 'listening');
  const origin = 'http://127.0.0.1:' + hub.server.address().port;
  async function request(path, body) {
    const res = await fetch(
      origin + path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: origin },
            body: JSON.stringify(body),
          }
        : {},
    );
    const result = await res.json();
    assert.ok(res.ok, result.error);
    return result;
  }
  const analysis = await request('/v1/engine/analyze', {
    model: 'process',
    sfen: '4k4/9/4P4/9/9/9/9/9/4K4 b G 1',
    usi: 'G*5b',
  });
  assert.equal(analysis.best, 'G*5b');
  assert.equal(analysis.mate, true);
  const normal = await request('/v1/engine/analyze', {
    model: 'process',
    sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
    usi: '7g7f',
  });
  assert.equal(normal.actualLine[0], '7g7f');
  assert.equal(normal.pv[0], normal.best);
  assert.ok(Number.isFinite(normal.score));
  let state = await request('/setup/lab/start', {
    a: 'standard',
    b: 'usi:process',
    pairs: 1,
    ms: 50,
    limit: 18,
    parallel: 1,
    seed: 0,
    opening: 4,
  });
  for (let i = 0; state.activity && i < 200; i++) {
    await wait(100);
    state = await request('/setup/lab/state');
  }
  assert.equal(state.error, '');
  assert.equal(state.results.length, 2);
  const archive = await request('/setup/lab/' + state.batch.id + '/results.json');
  assert.equal(archive.games.length, 2);
  assert.ok(archive.games.every((g) => g.moves.length === 18 || g.reason === 'mate'));
  console.log('Bundled Alpha USI: mate analysis and paired tournament passed');
} finally {
  await hub.close();
  rmSync(dir, { recursive: true, force: true });
}
