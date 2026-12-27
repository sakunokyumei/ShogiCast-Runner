import { createInterface } from 'node:readline';
import {
  Color,
  JishogiDeclarationResult,
  JishogiDeclarationRule,
  judgeJishogiDeclaration,
  Position,
} from 'tsshogi';
import type { DeepResult } from '../engine/deep-search';
import { listLegalMoves } from '../engine/moves';
import { profiles } from '../engine/search-board';
import { Lane } from '../engine/worker';

export function readPosition(command: string) {
  const [start, ...tail] = command.trim().split(/\s+moves\s+/);
  const pos =
    start === 'position startpos'
      ? new Position()
      : start.startsWith('position sfen ')
        ? Position.newBySFEN(start.slice(14))
        : null;
  if (!pos || tail.length > 1) throw Error('invalid position');
  if (tail.length)
    for (const u of tail[0].split(/\s+/)) {
      const m = pos.createMoveByUSI(u);
      if (!m || m.usi !== u || !pos.doMove(m)) throw Error('illegal position move');
    }
  return pos;
}
export function clockBudget(words: string[], black: boolean) {
  function value(key: string) {
    const i = words.indexOf(key);
    return i >= 0 && /^\d+$/.test(words[i + 1]) ? Math.min(86400000, Number(words[i + 1])) : 0;
  }
  if (words.includes('infinite')) return 86400000;
  if (words.includes('movetime')) return Math.max(1, Math.min(120000, value('movetime')));
  const clock = black ? 'btime' : 'wtime';
  if (!words.includes(clock) && !words.includes('byoyomi'))
    return words.includes('depth') ? 120000 : 1000;
  const remaining = value(clock),
    extra = value('byoyomi');
  const allocation = Math.min(
    remaining + extra,
    remaining / 35 + extra + value(black ? 'binc' : 'winc') * 0.8,
  );
  return Math.max(1, Math.min(120000, Math.floor(allocation * 0.92) - 10));
}

export function describe(r: DeepResult, black: boolean) {
  const score =
    r.bestMateDistance !== undefined
      ? 'mate ' + r.bestMateDistance
      : 'cp ' + (black ? r.score : -r.score);
  return (
    'info depth ' +
    r.depth +
    ' time ' +
    r.elapsed +
    ' nodes ' +
    r.nodes +
    ' score ' +
    score +
    ' pv ' +
    r.bestLine.join(' ')
  );
}

// No HTTP listener or model loading. A worker keeps stdin responsive to stop.
export class AlphaSession {
  private lane = new Lane();
  private position: Position | null = new Position();
  private style: keyof typeof profiles = 'standard';
  private running?: { controller: AbortController; best: string };
  constructor(private send: (line: string) => void) {}
  private cancel(report = false) {
    const task = this.running;
    if (!task) return;
    this.running = undefined;
    task.controller.abort();
    if (report) this.send('bestmove ' + task.best);
  }
  close() {
    this.cancel();
    this.lane.close();
  }
  handle(raw: string) {
    const line = raw.trim().replace(/\s+/g, ' ');
    const words = line.split(' ');
    switch (words[0]) {
      case 'usi':
        this.send('id name ShogiCast Alpha');
        this.send('id author sakunokyumei');
        this.send(
          'option name Style type combo default standard var standard var attack var fortress var ranging',
        );
        this.send('usiok');
        break;
      case 'isready':
        this.send('readyok');
        break;
      case 'setoption':
        if (line.startsWith('setoption name Style value ') && Object.hasOwn(profiles, words[4]))
          this.style = words[4] as keyof typeof profiles;
        break;
      case 'usinewgame':
        this.cancel();
        this.position = new Position();
        break;
      case 'position':
        this.cancel();
        try {
          this.position = readPosition(line);
        } catch {
          this.position = null;
          this.send('info string invalid position');
        }
        break;
      case 'go':
        this.go(words);
        break;
      case 'stop':
        this.cancel(true);
        break;
      case 'gameover':
        this.cancel();
        break;
      case 'quit':
        this.close();
        break;
    }
  }
  private go(words: string[]) {
    this.cancel();
    if (words.includes('mate')) return this.send('checkmate notimplemented');
    const pos = this.position;
    if (!pos) return this.send('bestmove resign');
    if (
      judgeJishogiDeclaration(JishogiDeclarationRule.GENERAL27, pos, pos.color) ===
      JishogiDeclarationResult.WIN
    )
      return this.send('bestmove win');
    const first = listLegalMoves(pos)[0];
    if (!first) return this.send('bestmove resign');
    const task = (this.running = { controller: new AbortController(), best: first.usi });
    const black = pos.color === Color.BLACK;
    const ms = clockBudget(words, black);
    const depth = words.includes('depth')
      ? Math.min(20, Math.max(1, Number.parseInt(words[words.indexOf('depth') + 1], 10) || 1))
      : 20;
    const emit = (r: DeepResult) => {
      if (this.running !== task) return;
      task.best = r.best;
      this.send(describe(r, black));
    };
    void this.lane
      .search(
        { sfen: pos.sfen, played: null, weights: profiles[this.style], ms, depth },
        task.controller.signal,
        emit,
      )
      .then(
        (r) => {
          if (this.running !== task) return;
          if (r?.depth === 0) emit(r);
          if (!words.includes('infinite')) this.cancel(true);
        },
        () => {
          if (this.running === task) {
            this.send('info string search failed');
            this.cancel(true);
          }
        },
      );
  }
}
export function runAlpha() {
  const session = new AlphaSession((line) => console.log(line));
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    session.handle(line);
    if (line.trim() === 'quit') {
      rl.close();
      process.stdin.pause();
    }
  });
  rl.on('close', () => session.close());
}
