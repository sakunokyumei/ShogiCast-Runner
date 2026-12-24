import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sanitizeUsiLine } from './usi-client';

export const TSUYOURAOU_MICRO = 'tsuyouraou-11micro';

// 2026-10-01 release. The progress file is part of this architecture's evaluation.
const files = [
  ['nn.bin', 3864610, '7f9545dbf73b87acf312146daabf59c4f17d0845c87d587fa19caed51707dddb'],
  ['progress.bin', 1003104, 'a2d18f0564639c945b5d6469e9b437cd64a526ad4fbcef02ab1d8f547d08e5f1'],
] as const;

export async function tsuyouraouMicroOptions(evalDir: unknown) {
  if (typeof evalDir !== 'string' || !evalDir.trim()) {
    throw new Error('nn.bin と progress.bin が入っているフォルダを指定してください。');
  }
  const dir = resolve(sanitizeUsiLine(evalDir, 'EvalDir').trim());
  for (const [file, size, expected] of files) {
    const path = resolve(dir, file);
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile() || info.size !== size) {
      throw new Error(`${file} が見つからないか、11micro の配布版とサイズが異なります。`);
    }
    const sha256 = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
    if (sha256 !== expected)
      throw new Error(`${file} の SHA-256 が11micro の配布版と一致しません。`);
  }

  // YaneuraOu applies eval_options.txt after the USI options during isready.
  const optionsPath = resolve(dir, 'eval_options.txt');
  const overrides = await stat(optionsPath).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (
    overrides &&
    (!overrides.isFile() ||
      overrides.size > 64 ||
      !/^FV_SCALE[ \t]+24$/.test((await readFile(optionsPath, 'utf8')).trim()))
  ) {
    throw new Error('11micro の配布版に付属する eval_options.txt を使ってください。');
  }
  return {
    EvalDir: dir,
    EvalFile: 'nn.bin',
    FV_SCALE: 24,
    USI_OwnBook: false,
    BookFile: 'no_book',
    PvInterval: 0,
    OutputFailLHPV: false,
  };
}
