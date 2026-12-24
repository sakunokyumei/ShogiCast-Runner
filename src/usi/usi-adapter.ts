import { Color, Position, reverseColor } from 'tsshogi';
import { listLegalMoves } from '../engine/moves';
import type { UsiEngineProcess, UsiInfo, UsiScore, UsiSearchOutcome } from './usi-client';

const MATE = 30000;

export interface RawShogiCastEngineResult {
  depth: number;
  nodes: number;
  elapsed: number;
  score: number;
  loss: number;
  best: string;
  pv: string[];
  actualLine: string[];
  mate?: boolean;
  actualMateDistance?: number;
  bestMateDistance?: number;
}

export function usiScoreToSente(
  score: UsiScore,
  turn: Color,
): { score: number; mateDistance?: number } {
  const sign = turn === Color.BLACK ? 1 : -1;
  if (score.type === 'cp') {
    return { score: sign * Math.round(score.value) };
  }
  const dist = score.value === 0 ? 1 : score.value;
  const mag = MATE - Math.min(99, Math.abs(dist));
  const moverScore = dist > 0 ? mag : -mag;
  return { score: sign * moverScore, mateDistance: dist };
}

function buildResult(
  turn: Color,
  usi: string,
  bestMove: string,
  bestInfo: UsiInfo | undefined,
  elapsed: number,
  playedOutcome?: UsiSearchOutcome,
): RawShogiCastEngineResult {
  const validBest =
    bestMove && !['resign', 'win', 'none'].includes(bestMove)
      ? bestMove
      : (bestInfo?.pv?.[0] ?? usi);
  const pv = bestInfo?.pv?.length ? bestInfo.pv : [validBest];
  if (!bestInfo?.score) {
    throw new Error('USI engine returned no exact score for its best move');
  }
  const bestEval = usiScoreToSente(bestInfo.score, turn);
  const moverSign = turn === Color.BLACK ? 1 : -1;

  if (bestMove === usi || !playedOutcome) {
    return {
      depth: Math.max(1, bestInfo?.depth ?? 1),
      nodes: Math.max(0, bestInfo?.nodes ?? 0),
      elapsed: Math.max(0, Math.round(elapsed)),
      score: bestEval.score,
      loss: 0,
      best: validBest,
      pv,
      actualLine: bestMove === usi ? pv : [usi],
      ...(bestEval.mateDistance !== undefined
        ? {
            bestMateDistance: bestEval.mateDistance,
            ...(bestMove === usi ? { actualMateDistance: bestEval.mateDistance } : {}),
            ...(bestMove === usi && bestEval.mateDistance === 1 ? { mate: true } : {}),
          }
        : {}),
    };
  }

  if (!playedOutcome.info?.score)
    throw new Error('USI engine returned no exact score after the played move');
  const playedEval = usiScoreToSente(playedOutcome.info.score, reverseColor(turn));
  const bestMover = moverSign * bestEval.score;
  const playedMover = moverSign * playedEval.score;
  const loss = Math.max(0, bestMover - playedMover);
  const actualMateDistance =
    playedEval.mateDistance !== undefined ? -playedEval.mateDistance : undefined;

  return {
    depth: Math.max(1, bestInfo?.depth ?? 1),
    nodes: Math.max(0, (bestInfo?.nodes ?? 0) + (playedOutcome.info?.nodes ?? 0)),
    elapsed: Math.max(0, Math.round(elapsed)),
    score: playedEval.score,
    loss,
    best: validBest,
    pv,
    actualLine: [
      usi,
      ...(playedOutcome.info?.pv ?? (playedOutcome.bestmove ? [playedOutcome.bestmove] : [])),
    ],
    ...(bestEval.mateDistance !== undefined ? { bestMateDistance: bestEval.mateDistance } : {}),
    ...(actualMateDistance !== undefined ? { actualMateDistance } : {}),
    ...(actualMateDistance === 1 ? { mate: true } : {}),
    ...(playedEval.mateDistance === 1 ? { allowsMate: true } : {}),
  };
}

function validateSfenAndMove(sfen: string, usi: string): { pos: Position; immediateMate: boolean } {
  const pos = Position.newBySFEN(sfen);
  if (!pos) throw new Error('Invalid SFEN position');
  const move = pos.createMoveByUSI(usi);
  if (!move || !pos.isValidMove(move)) throw new Error('Illegal USI move: ' + usi);
  const after = pos.clone();
  after.doMove(move);
  const immediateMate = listLegalMoves(after).length === 0;
  return { pos, immediateMate };
}

export async function usiAnalyze(
  engine: UsiEngineProcess,
  sfen: string,
  usi: string,
  signal?: AbortSignal,
): Promise<RawShogiCastEngineResult> {
  const { pos, immediateMate } = validateSfenAndMove(sfen, usi);
  const turn = pos.color;
  const moverSign = turn === Color.BLACK ? 1 : -1;

  const root = await engine.search(`position sfen ${sfen}`, engine.analyzeMs, undefined, signal);
  if (immediateMate) {
    return {
      depth: Math.max(1, root.info?.depth ?? 1),
      nodes: Math.max(0, root.info?.nodes ?? 0),
      elapsed: root.elapsed,
      score: moverSign * (MATE - 1),
      loss: 0,
      best: usi,
      pv: [usi],
      actualLine: [usi],
      mate: true,
      actualMateDistance: 1,
      bestMateDistance: 1,
    };
  }
  let played: UsiSearchOutcome | undefined;
  if (root.bestmove !== usi && !signal?.aborted) {
    played = await engine.search(
      `position sfen ${sfen} moves ${usi}`,
      Math.max(80, Math.round(engine.analyzeMs * 0.7)),
      undefined,
      signal,
    );
  }
  return buildResult(
    turn,
    usi,
    root.bestmove,
    root.info,
    root.elapsed + (played?.elapsed ?? 0),
    played,
  );
}

export async function usiDeepSearch(
  engine: UsiEngineProcess,
  sfen: string,
  usi: string,
  budgetMs: number,
  emit: (result: RawShogiCastEngineResult) => void,
  signal?: AbortSignal,
): Promise<RawShogiCastEngineResult> {
  const { pos, immediateMate } = validateSfenAndMove(sfen, usi);
  const turn = pos.color;
  const moverSign = turn === Color.BLACK ? 1 : -1;
  const started = performance.now();
  const primaryBudget = immediateMate ? budgetMs : Math.max(100, Math.round(budgetMs * 0.75));
  let lastDepth = 0;

  const root = await engine.search(
    `position sfen ${sfen}`,
    primaryBudget,
    (info) => {
      const depth = info.depth ?? 1;
      if (depth <= lastDepth) return;
      lastDepth = depth;
      const pvMove = info.pv?.[0] ?? usi;
      emit(buildResult(turn, usi, pvMove, info, performance.now() - started));
    },
    signal,
  );

  if (immediateMate) {
    const finalMate: RawShogiCastEngineResult = {
      depth: Math.max(1, root.info?.depth ?? 1),
      nodes: Math.max(0, root.info?.nodes ?? 0),
      elapsed: Math.round(performance.now() - started),
      score: moverSign * (MATE - 1),
      loss: 0,
      best: usi,
      pv: [usi],
      actualLine: [usi],
      mate: true,
      actualMateDistance: 1,
      bestMateDistance: 1,
    };
    emit(finalMate);
    return finalMate;
  }

  let played: UsiSearchOutcome | undefined;
  if (root.bestmove !== usi && !signal?.aborted) {
    const remBudget = Math.max(120, Math.round(budgetMs - (performance.now() - started)));
    played = await engine.search(
      `position sfen ${sfen} moves ${usi}`,
      remBudget,
      undefined,
      signal,
    );
  }
  const finalResult = buildResult(
    turn,
    usi,
    root.bestmove,
    root.info,
    performance.now() - started,
    played,
  );
  emit(finalResult);
  return finalResult;
}
