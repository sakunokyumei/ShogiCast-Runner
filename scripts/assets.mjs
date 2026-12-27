import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';

export function assets() {
  const bundle = (entry, platform) =>
    JSON.stringify(
      buildSync({
        entryPoints: [entry],
        platform,
        bundle: true,
        write: false,
        minify: true,
        charset: 'utf8',
        target: 'es2022',
      }).outputFiles[0].text,
    );
  return {
    SEARCH_WORKER: bundle('src/engine/search-worker.ts', 'node'),
    LAB_HTML: JSON.stringify(readFileSync('src/lab/index.html', 'utf8')),
    LAB_JS: bundle('src/lab/ui.ts', 'browser'),
  };
}
