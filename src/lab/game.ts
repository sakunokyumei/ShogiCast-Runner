import {
  Color,
  exportKIF,
  Record as Game,
  JishogiDeclarationResult,
  JishogiDeclarationRule,
  judgeJishogiDeclaration,
  RecordMetadataKey as K,
  SpecialMoveType as S,
} from 'tsshogi';
import { listLegalMoves } from '../engine/moves';
import type { profiles, Weights } from '../engine/search-board';
import type { Lane } from '../engine/worker';
import { type UsiEngineConfig, UsiEngineProcess } from '../usi/usi-client';

// Both games of a pair start at exactly the same position.
export const openings = [
  ['平手', ''],
  ['角換わり', '7g7f 8c8d 2g2f 8d8e 8h7g 3c3d 7g2b+ 3a2b'],
  ['相掛かり', '2g2f 8c8d 2f2e 8d8e 6i7h 4a3b'],
  ['四間飛車', '7g7f 3c3d 6g6f 8c8d 2h6h 8d8e 8h7g 5a4b'],
  ['横歩取り入口', '7g7f 3c3d 2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f'],
  ['中飛車', '5g5f 3c3d 5f5e 8c8d 2h5h 5a4b'],
  ['矢倉模様', '7g7f 8c8d 7i6h 3c3d 6g6f 7a6b 5g5f 5c5d'],
  ['三間飛車', '7g7f 3c3d 6g6f 8c8d 2h7h 8d8e 8h7g 5a4b'],
] as const;
export const titles: Record<keyof typeof profiles, string> = {
  standard: '標準',
  attack: '攻撃型',
  fortress: '守備型',
  ranging: '振り飛車党',
};
export type Player = { id: string; name: string; weights?: Weights };
export type Plan = {
  a: Player;
  b: Player;
  pairs: number;
  parallel: number;
  ms: number;
  limit: number;
  opening: number;
  seed: number;
};
export type GameResult = {
  index: number;
  opening: number;
  moves: string[];
  winner: 'black' | 'white' | null;
  reason: 'mate' | 'resign' | 'limit' | 'repetition' | 'perpetual' | 'declare' | 'noMoves';
  elapsed: number;
  nodes: number;
  fallbacks: number;
};
export function openingAt(plan: Plan, index: number) {
  return plan.opening < 0 ? (plan.seed + Math.floor(index / 2)) % openings.length : plan.opening;
}
export function players(plan: Plan, index: number) {
  return index % 2 ? [plan.b, plan.a] : [plan.a, plan.b];
}
export function outcome(game: Game): Pick<GameResult, 'winner' | 'reason'> | undefined {
  const pos = game.position;
  const opponent = pos.color === Color.BLACK ? 'white' : 'black';
  if (game.repetition) {
    const offender = game.perpetualCheck;
    return offender === null
      ? { winner: null, reason: 'repetition' }
      : { winner: offender === Color.BLACK ? 'white' : 'black', reason: 'perpetual' };
  }
  if (!listLegalMoves(pos.clone()).length)
    return { winner: opponent, reason: pos.checked ? 'mate' : 'noMoves' };
  if (
    judgeJishogiDeclaration(JishogiDeclarationRule.GENERAL27, pos, pos.color) ===
    JishogiDeclarationResult.WIN
  )
    return { winner: pos.color === Color.BLACK ? 'black' : 'white', reason: 'declare' };
}
export async function play(
  plan: Plan,
  index: number,
  lane: Lane,
  configs: UsiEngineConfig[],
  signal: AbortSignal,
  progress: (ply: number) => void,
): Promise<GameResult> {
  const opening = openingAt(plan, index);
  const start = performance.now();
  const game = new Game();
  const moves: string[] = [];
  const pair = players(plan, index);
  const procs = new Map<number, UsiEngineProcess>();
  let nodes = 0,
    fallbacks = 0;
  function record(usi: string) {
    const m = game.position.createMoveByUSI(usi);
    if (!m || m.usi !== usi || !game.position.isValidMove(m) || !game.append(m))
      throw Error(moves.length + 1 + '手目に不正な手 ' + usi);
    moves.push(usi);
  }
  function finish(result: Pick<GameResult, 'winner' | 'reason'>): GameResult {
    return {
      index,
      opening,
      moves,
      ...result,
      elapsed: Math.round(performance.now() - start),
      nodes,
      fallbacks,
    };
  }
  for (const u of openings[opening][1].split(' ').filter(Boolean)) record(u);
  try {
    for (;;) {
      signal.throwIfAborted();
      progress(moves.length);
      const result = outcome(game);
      if (result) return finish(result);
      if (moves.length >= plan.limit) return finish({ winner: null, reason: 'limit' });
      const side = moves.length % 2;
      const player = pair[side];
      let best: string;
      if (player.weights) {
        const r = await lane.search(
          { played: null, sfen: game.position.sfen, ms: plan.ms, weights: player.weights },
          signal,
        );
        if (r) {
          if (!r.depth) fallbacks++;
          best = r.best;
          nodes += r.nodes;
        } else {
          throw Error('Alpha が着手を返しませんでした');
        }
      } else {
        let engine = procs.get(side);
        if (!engine) {
          const cfg = configs.find((c) => 'usi:' + c.id === player.id);
          if (!cfg) throw Error('登録が必要です：' + player.name);
          engine = new UsiEngineProcess(cfg);
          procs.set(side, engine);
          const abort = () => {
            void engine?.close();
          };
          signal.addEventListener('abort', abort, { once: true });
          try {
            await engine.newGame();
          } finally {
            signal.removeEventListener('abort', abort);
          }
        }
        const r = await engine.search(game.usi, plan.ms, undefined, signal);
        best = r.bestmove;
        if (best === 'resign')
          return finish({ winner: side ? 'black' : 'white', reason: 'resign' });
      }
      signal.throwIfAborted();
      record(best);
    }
  } finally {
    await Promise.all([...procs.values()].map((p) => p.close()));
  }
}
export function kif(plan: Plan, r: GameResult) {
  const game = !r.moves.length
    ? new Game()
    : Game.newByUSI('position startpos moves ' + r.moves.join(' '));
  if (game instanceof Error) throw game;
  const [black, white] = players(plan, r.index);
  game.metadata.setStandardMetadata(K.BLACK_NAME, black.name.replace(/[\r\n]/g, ' '));
  game.metadata.setStandardMetadata(K.WHITE_NAME, white.name.replace(/[\r\n]/g, ' '));
  const ending = {
    mate: S.MATE,
    resign: S.RESIGN,
    limit: S.MAX_MOVES,
    repetition: S.REPETITION_DRAW,
    perpetual: r.winner === (r.moves.length % 2 ? 'white' : 'black') ? S.FOUL_WIN : S.FOUL_LOSE,
    declare: S.ENTERING_OF_KING,
    noMoves: S.RESIGN,
  };
  game.append(ending[r.reason]);
  return exportKIF(game);
}
