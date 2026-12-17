import { mkdirSync } from 'node:fs';
import * as esbuild from 'esbuild';

mkdirSync('dist', { recursive: true });

const banner = {
  js: "import { createRequire as __scRequire } from 'node:module'; const require = __scRequire(import.meta.url);",
};

await esbuild.build({
  entryPoints: ['src/server.ts'],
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
