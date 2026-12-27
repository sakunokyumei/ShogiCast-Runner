import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
const mode = process.argv[2];
let hasMoves = false;
let searchTimer = null;
let currentBest = '7g7f';

function finishSearch() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  console.log(`bestmove ${currentBest}`);
}

rl.on('line', (raw) => {
  const line = raw.trim();
  if (!line) return;
  if (line === 'usi') {
    console.log('id name Mock USI Engine');
    console.log('id author ShogiCast-Runner Test');
    console.log('option name Threads type spin default 1 min 1 max 8');
    console.log('usiok');
    return;
  }
  if (line.startsWith('setoption ')) {
    return;
  }
  if (line === 'isready') {
    console.log('readyok');
    return;
  }
  if (line.startsWith('position ')) {
    hasMoves = line.includes(' moves ');
    currentBest =
      mode === 'resign' ? 'resign' : mode === 'illegal' ? '7g7d' : hasMoves ? '3c3d' : '7g7f';
    return;
  }
  if (line.startsWith('go ')) {
    if (searchTimer) clearTimeout(searchTimer);
    const m = /movetime\s+(\d+)/.exec(line);
    const movetime = m ? Number(m[1]) : 100;
    const score = hasMoves ? -40 : 85;
    const pv = hasMoves ? '3c3d 7g7f' : '7g7f 3c3d';
    if (mode !== 'no-exact')
      console.log(`info depth 3 nodes 120 time 5 score cp ${score} pv ${pv}`);
    const delay = movetime >= 400 ? 220 : 15;
    searchTimer = setTimeout(() => {
      if (mode !== 'no-exact') {
        console.log(`info depth 6 nodes 1840 time ${delay} score cp ${score} pv ${pv}`);
        if (mode === 'changed-pv') console.log('info depth 7 score cp 225 pv 2g2f');
      }
      console.log(`info depth 8 score cp 350 lowerbound pv ${pv}`);
      console.log(`info depth 8 multipv 1 score cp -350 upperbound pv ${pv}`);
      console.log('info depth 9 multipv 2 score cp 999 pv 2g2f');
      console.log(`info depth 10 currmove ${currentBest} currmovenumber 1 nodes 3000`);
      finishSearch();
    }, delay);
    return;
  }
  if (line === 'stop') {
    if (searchTimer) finishSearch();
    return;
  }
  if (line === 'quit') {
    if (searchTimer) clearTimeout(searchTimer);
    process.exit(0);
  }
});
