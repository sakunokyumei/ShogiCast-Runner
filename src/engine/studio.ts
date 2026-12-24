import { setImmediate } from 'node:timers/promises';
import { Color, formatMove, Position, standardPieceName } from 'tsshogi';
import { breakdown } from './analysis';
import { listLegalMoves, PIECE_VALUE } from './moves';

function position(sfen: unknown) {
  if (typeof sfen !== 'string' || sfen.length > 256 || /[\r\n\0]/.test(sfen))
    throw Error('Invalid position');
  const pos = Position.newBySFEN(sfen);
  if (!pos) throw Error('Invalid position');
  return pos;
}
export function exhibitionMove(sfen: unknown, profile: unknown) {
  const pos = position(sfen);
  const move = choose(pos, style(profile), Math.random);
  if (!move) throw Error('No moves');
  return { usi: move.usi };
}

export function inspect(sfen: unknown, usi: unknown) {
  const pos = position(sfen);
  const move = listLegalMoves(pos).find((m) => m.usi === usi);
  if (!move) throw Error('Illegal move');
  const before = breakdown(pos),
    label = formatMove(pos, move);
  pos.doMove(move);
  const after = breakdown(pos);
  const facts = [label + 'です。'];
  if (move.capturedPieceType)
    facts.push(standardPieceName(move.capturedPieceType) + 'を取りました。');
  if (move.promote) facts.push('駒を成りました。');
  if (pos.checked)
    facts.push('王手です。', '合法な応手は' + listLegalMoves(pos).length + '通りです。');
  return { before, after, facts };
}

// Accept only whole sentences from the legal replay. Never trust model-provided speechText.
export function verifiedLines(facts: string[], raw: unknown) {
  const lines = (raw as { lines?: unknown })?.lines;
  const texts = Array.isArray(lines)
    ? lines.map((l) => l?.text).filter((t) => facts.includes(t))
    : [];
  return {
    lines: [...new Set(texts.length ? texts : facts)].map((text) => ({
      role: 'commentator',
      text,
    })),
  };
}

const weights = {
  attack: [1, 1, 4, 6, 1],
  fortress: [1, 7, 1, 1, 1],
  greedy: [2, 1, 1, 1, 0.08],
  novice: [1, 1, 1, 1, 0.35],
};
type Style = keyof typeof weights;
function style(input: unknown): Style {
  if (typeof input !== 'string' || !Object.hasOwn(weights, input)) throw Error('Unknown style');
  return input as Style;
}

// A fast exhibition policy. Greed discounts recaptures, novices overlook distant attackers.
export function choose(pos: Position, profile: Style, random: () => number) {
  const [material, guard, activity, pressure, risk] = weights[profile];
  const side = pos.color === Color.BLACK ? 1 : -1;
  let high = -Infinity;
  let choice: import('tsshogi').Move | undefined;
  for (const move of listLegalMoves(pos)) {
    pos.doMove(move);
    const v = breakdown(pos);
    const exposed = pos
      .listAttackers(move.to)
      .some(
        (from) =>
          pos.board.at(from)?.color === pos.color &&
          (profile !== 'novice' ||
            Math.max(Math.abs(from.file - move.to.file), Math.abs(from.rank - move.to.rank)) <= 1),
      );
    const cost = exposed ? PIECE_VALUE[pos.board.at(move.to)!.type] * risk : 0;
    const score =
      side *
        (v.material * material + v.guard * guard + v.activity * activity + v.pressure * pressure) -
      cost +
      (pos.checked ? 70 : 0) +
      random() * (profile === 'novice' ? 175 : 42);
    pos.undoMove(move);
    if (score > high) {
      high = score;
      choice = move;
    }
  }
  return choice;
}

export async function generate(
  body: Record<string, unknown>,
  signal: AbortSignal,
  random = Math.random,
) {
  const black = style(body.black),
    white = style(body.white);
  const max = body.plies ?? 80;
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 160)
    throw Error('Expected 1–160 plies');
  let best = { moves: [] as string[], turns: 0, checks: 0, captures: 0, mate: false, score: -1 };
  for (let attempt = 0; attempt < 3; attempt++) {
    const pos = new Position();
    const moves: string[] = [];
    let turns = 0,
      checks = 0,
      captures = 0,
      leader = 0;
    const seen = new Map<string, number>();
    for (let i = 0; i < max; i++) {
      await setImmediate(undefined, { signal });
      const key = pos.sfen.split(' ').slice(0, 3).join(' ');
      const count = (seen.get(key) ?? 0) + 1;
      if (count >= 4) break;
      seen.set(key, count);
      const m = choose(pos, pos.color === Color.BLACK ? black : white, random);
      if (!m) break;
      pos.doMove(m);
      moves.push(m.usi);
      if (m.capturedPieceType) captures++;
      if (pos.checked) checks++;
      const total = breakdown(pos).total;
      if (Math.abs(total) >= 150) {
        if (leader && leader !== Math.sign(total)) turns++;
        leader = Math.sign(total);
      }
    }
    const mate = pos.checked && !listLegalMoves(pos).length;
    const score = turns * 5 + checks * 2 + captures + (mate ? 20 : 0);
    if (score > best.score) best = { moves, turns, checks, captures, mate, score };
  }
  return best;
}
