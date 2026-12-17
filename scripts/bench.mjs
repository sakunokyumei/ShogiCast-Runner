import { deepSearch } from '../dist/engine.mjs';

const POSITIONS = [
  {
    name: 'Opening',
    sfen: 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1',
    usi: '7g7f',
  },
  {
    name: 'Middlegame',
    sfen: 'lnsgk1snl/1r4gb1/p1pppp1pp/6p2/1p5P1/2P6/PP1PPPP1P/1BG4R1/LNS1KGSNL b - 9',
    usi: '2e2d',
  },
  {
    name: 'Tactical',
    sfen: 'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2',
    usi: '3a4b',
  },
];

let totalNodes = 0;
let totalElapsed = 0;
for (const p of POSITIONS) {
  const res = deepSearch(p.sfen, p.usi, 150);
  if (!res) throw new Error('deepSearch returned null on ' + p.name);
  totalNodes += res.nodes;
  totalElapsed += res.elapsed;
  const nps = res.elapsed > 0 ? Math.round((res.nodes * 1000) / res.elapsed) : res.nodes;
  console.log(
    `${p.name.padEnd(11)} depth=${res.depth} best=${res.best} nodes=${res.nodes.toLocaleString('en-US')} elapsed=${res.elapsed}ms nps=${nps.toLocaleString('en-US')}`,
  );
}
console.log(
  `Total: ${totalNodes.toLocaleString('en-US')} nodes in ${totalElapsed}ms (${Math.round((totalNodes * 1000) / Math.max(1, totalElapsed)).toLocaleString('en-US')} nps)`,
);
