import { Position } from 'tsshogi';
import { expect, it } from 'vitest';
import { AlphaSession, clockBudget, readPosition } from '../src/usi/alpha';

it('validates USI positions and allocates only the mover clock', () => {
  const pos = new Position();
  const line = '7g7f 3c3d';
  expect(readPosition('position sfen ' + pos.sfen + ' moves ' + line).sfen).toBe(
    readPosition('position startpos moves ' + line).sfen,
  );
  expect(() => readPosition('position startpos moves 7g7d')).toThrow();
  expect(() => readPosition('position bogus')).toThrow();
  const words = 'go btime 30000 wtime 200 binc 500 winc 3000'.split(' ');
  expect(clockBudget(words, true)).toBeGreaterThan(500);
  expect(clockBudget(words, false)).toBeLessThanOrEqual(200);
  expect(clockBudget(['go', 'movetime', '25'], false)).toBe(25);
});
it('reports a single legal move on stop and reports mate from White perspective', async () => {
  const log: string[] = [];
  const s = new AlphaSession((line) => log.push(line));
  try {
    for (const cmd of ['usi', 'isready', 'position startpos', 'go infinite', 'stop', 'stop'])
      s.handle(cmd);
    expect(log.filter((l) => l.startsWith('bestmove'))).toHaveLength(1);
    const pos = new Position();
    expect(pos.doMove(pos.createMoveByUSI(log.at(-1)!.split(' ')[1])!)).toBe(true);
    s.handle('position sfen 4k4/9/9/9/9/9/4p4/9/4K4 w g 1');
    s.handle('go depth 2');
    await expect.poll(() => log.at(-1), { timeout: 3000 }).toBe('bestmove G*5h');
    expect(log.some((l) => l.includes('score mate 1 pv G*5h'))).toBe(true);
    s.handle('position startpos moves 7g7d');
    s.handle('go movetime 50');
    expect(log.at(-1)).toBe('bestmove resign');
  } finally {
    s.close();
  }
});
