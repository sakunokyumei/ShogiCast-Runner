import { describe, expect, it } from 'vitest';
import { analyse, deepSearch } from '../src/engine';

const START_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

describe('shogicast-alpha standalone engine', () => {
  it('computes legal analysis and mate-in-1 detection', () => {
    const start = analyse(START_SFEN, '7g7f');
    expect(start.best).toMatch(/^[1-9][a-i][1-9][a-i]\+?$/);
    expect(start.bestText.length).toBeGreaterThan(0);

    const mateEv = analyse('4k4/9/4P4/9/9/9/9/9/4K4 b G 1', 'G*5b');
    expect(mateEv.mate).toBe(true);
    expect(mateEv.score).toBe(30000);
    expect(mateEv.loss).toBe(0);
  });

  it('streams an initial bounded pass before full-depth tactical search', () => {
    const depths: number[] = [];
    const result = deepSearch(
      START_SFEN,
      '7g7f',
      1000,
      (r) => {
        depths.push(r.depth);
        expect(r.actualLine[0]).toBe('7g7f');
        expect(r.bestLine[0]).toBe(r.best);
        expect(r.loss).toBeGreaterThanOrEqual(0);
      },
      3,
    );
    expect(depths).toEqual([1, 2, 3]);
    expect(result?.depth).toBe(3);
  });

  it('runs iterative deepening safely across consecutive searches with 1M TT', () => {
    const r1 = deepSearch(START_SFEN, '7g7f', 80);
    const r2 = deepSearch(
      'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2',
      '3a4b',
      80,
    );
    expect(r1?.depth).toBeGreaterThanOrEqual(2);
    expect(r2?.depth).toBeGreaterThanOrEqual(2);
    expect(r1?.nodes).toBeGreaterThan(0);
    expect(r2?.nodes).toBeGreaterThan(0);
  });
});
