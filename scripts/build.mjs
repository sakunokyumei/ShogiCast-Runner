import { mkdirSync, readFileSync } from 'node:fs';
import * as esbuild from 'esbuild';
import { assets } from './assets.mjs';

mkdirSync('dist', { recursive: true });

const notices = ['LICENSE', 'node_modules/tsshogi/LICENSE'].map((file) =>
  readFileSync(file, 'utf8').trim().replace(/\*\//g, '* /'),
);
const banner = {
  js: `/*!
${notices.join('\n\n')}
*/
import { createRequire as __scRequire } from 'node:module'; const require = __scRequire(import.meta.url);`,
};

await esbuild.build({
  entryPoints: ['src/server.ts'],
  define: assets(),
  outfile: 'dist/server.mjs',
  bundle: true,
  minify: true,
  charset: 'utf8',
  platform: 'node',
  format: 'esm',
  target: ['node22'],
  banner,
});

await esbuild.build({
  entryPoints: ['src/engine/index.ts'],
  outfile: 'dist/engine.mjs',
  bundle: true,
  minify: true,
  charset: 'utf8',
  platform: 'node',
  format: 'esm',
  target: ['node22'],
  banner,
});

console.log('Built dist/server.mjs and dist/engine.mjs');
