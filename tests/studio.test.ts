import { Position } from 'tsshogi';
import { expect, it } from 'vitest';
import { generate, inspect, verifiedLines } from '../src/engine/studio';

it('explains a move and admits only replayed facts', () => {
  const p = new Position();
  const { before, after, facts } = inspect(p.sfen, '7g7f');
  expect(before.total).toBe(0);
  expect(after.total).toBe(7);
  expect(() => inspect(p.sfen, '7g7d')).toThrow();
  expect(
    verifiedLines(facts, {
      lines: [{ text: '詰みです。' }, { text: facts[0], speechText: '詰み' }],
    }).lines,
  ).toEqual([{ role: 'commentator', text: facts[0] }]);
});
it('replays bounded exhibitions and supports cancellation', async () => {
  const opts = { black: 'attack', white: 'novice', plies: 12 };
  const game = await generate(opts, new AbortController().signal, () => 0.4);
  const pos = new Position();
  expect(game.moves).toHaveLength(12);
  for (const usi of game.moves) expect(pos.doMove(pos.createMoveByUSI(usi)!)).toBe(true);
  await expect(generate(opts, AbortSignal.abort())).rejects.toThrow();
  await expect(
    generate({ ...opts, black: 'constructor' }, new AbortController().signal),
  ).rejects.toThrow();
});

import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createModelsHubServer } from '../src/server';

it('keeps studio actions inside the model server trust boundary', async () => {
  const hub = createModelsHubServer({
    port: 0,
    commentaryHandler: async () => ({ lines: [{ text: '詰みです。' }] }),
  });
  try {
    await once(hub.server, 'listening');
    const p = new Position();
    const base = 'http://127.0.0.1:' + (hub.server.address() as AddressInfo).port;
    const post = (path: string, data: unknown, origin = base) =>
      fetch(base + '/v1/' + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    const data = { sfen: p.sfen, style: 'novice', usi: '7g7f' };
    expect((await post('studio/move', data, 'https://example.org')).status).toBe(403);
    const result = (await (await post('studio/move', data)).json()) as { usi: string };
    expect(p.isValidMove(p.createMoveByUSI(result.usi)!)).toBe(true);
    expect((await post('studio/inspect', { ...data, usi: '7g7f\n' })).status).toBe(400);
    const commentary = await post('commentary/generate', { ...data, verifiedOnly: true });
    expect(await commentary.text()).not.toContain('詰み');
  } finally {
    await hub.close();
  }
});
