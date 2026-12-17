import { spawn } from 'node:child_process';
import {
  type Dirent,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { validateLoopbackUrl } from './commentary/ollama';
import { type HubFileConfig, validateEngineEntry } from './config';
import { UsiEngineProcess } from './usi/usi-client';

const IGNORED_EXT = /\.(txt|md|json|bin|nn|db|log|dll|so|dylib|ini|cfg|yml|yaml|png|jpg)$/i;

function isLikelyExecutable(fullPath: string): boolean {
  if (process.platform === 'win32') {
    return /\.(exe|cmd|bat)$/i.test(fullPath);
  }
  if (IGNORED_EXT.test(fullPath)) return false;
  try {
    return (statSync(fullPath).mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

/**
 * Safely scans ONLY `<baseDir>/engines` up to depth 3 for candidate USI executables.
 */
export function scanEnginesDir(baseDir: string): string[] {
  const root = resolve(baseDir, 'engines');
  if (!existsSync(root)) return [];
  const found: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];

  while (queue.length && found.length < 50) {
    const { dir, depth } = queue.shift()!;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (found.length >= 50) break;
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 3) queue.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile() && isLikelyExecutable(full)) {
        found.push(full);
      }
    }
  }
  return found.sort((a, b) => a.localeCompare(b));
}

export async function listLocalOllamaModels(
  ollamaUrl = 'http://127.0.0.1:11434',
): Promise<{ reachable: boolean; origin: string; models: string[] }> {
  const origin = validateLoopbackUrl(ollamaUrl);
  try {
    const res = await fetch(`${origin}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { reachable: false, origin, models: [] };
    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
    const models = Array.isArray(data?.models)
      ? data.models
          .map((m) =>
            typeof m?.name === 'string' ? m.name : typeof m?.model === 'string' ? m.model : '',
          )
          .filter(Boolean)
      : [];
    return { reachable: true, origin, models };
  } catch {
    return { reachable: false, origin, models: [] };
  }
}

export async function testUsiExecutable(
  execPath: string,
  args?: string[],
  options?: Record<string, string | number | boolean>,
  verifyEvalDir?: string,
): Promise<{ ok: boolean; idName?: string; idAuthor?: string; score?: number; error?: string }> {
  const trimmed = String(execPath ?? '').trim();
  if (!trimmed) return { ok: false, error: '実行ファイルのパスを入力してください。' };
  const resolved = resolve(trimmed);
  if (!existsSync(resolved)) {
    return { ok: false, error: '指定されたファイルが見つかりません。' };
  }
  const proc = new UsiEngineProcess({
    id: 'setup-test',
    name: 'Setup Test',
    path: resolved,
    args,
    options,
  });
  try {
    const loadingFiles: string[] = [];
    await proc.ensureReady(
      verifyEvalDir
        ? (line) => {
            const file = /^info string loading (?:eval|progress) file : (.+)$/.exec(line)?.[1];
            if (file) loadingFiles.push(file);
          }
        : undefined,
    );
    if (
      verifyEvalDir &&
      !['nn.bin', 'progress.bin'].every((name) =>
        loadingFiles.some((path) => relative(resolve(verifyEvalDir, name), path) === ''),
      )
    ) {
      return {
        ok: false,
        error:
          '指定した評価ファイルの読み込みを確認できませんでした。11micro 対応の実行ファイルを選んでください。',
      };
    }
    const outcome = verifyEvalDir ? await proc.search('position startpos', 300) : undefined;
    const score = outcome?.info?.score;
    if (verifyEvalDir && score?.type !== 'cp') {
      return {
        ok: false,
        error: '評価値を取得できませんでした。11micro 対応の USI 実行ファイルを確認してください。',
      };
    }
    return {
      ok: true,
      ...(proc.engineMeta.name ? { idName: proc.engineMeta.name } : {}),
      ...(proc.engineMeta.author ? { idAuthor: proc.engineMeta.author } : {}),
      ...(score ? { score: score.value } : {}),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    await proc.close().catch(() => {});
  }
}

export function pickWindowsExecutableFile(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolvePath) => {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog;',
      '$dlg.Filter = "USI Engine (*.exe)|*.exe|All Files (*.*)|*.*";',
      '$dlg.Title = "USI将棋エンジンの実行ファイルを選択";',
      'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Write-Output $dlg.FileName }',
    ].join(' ');
    const proc = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let out = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
      resolvePath(null);
    }, 60000);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (c: string) => {
      out += c;
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolvePath(null);
    });
    proc.on('close', () => {
      clearTimeout(timer);
      const picked = out.trim();
      resolvePath(picked || null);
    });
  });
}

export function saveHubConfigFile(configPath: string, raw: HubFileConfig): HubFileConfig {
  const engines = Array.isArray(raw.engines)
    ? raw.engines.map((entry, idx) => validateEngineEntry(entry, idx))
    : [];
  const ollamaModel =
    typeof raw.ollama?.model === 'string' && raw.ollama.model.trim()
      ? raw.ollama.model.trim()
      : undefined;
  const ollamaUrl = ollamaModel
    ? validateLoopbackUrl(raw.ollama?.url || 'http://127.0.0.1:11434')
    : undefined;

  const clean: HubFileConfig = {
    ...(typeof raw.port === 'number' && Number.isInteger(raw.port) ? { port: raw.port } : {}),
    includeBuiltin: raw.includeBuiltin !== false,
    ...(raw.allowNullOrigin ? { allowNullOrigin: true } : {}),
    ...(ollamaModel && ollamaUrl ? { ollama: { url: ollamaUrl, model: ollamaModel } } : {}),
    engines,
  };

  mkdirSync(dirname(configPath), { recursive: true });
  const tmp = configPath + '.tmp';
  writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', 'utf8');
  renameSync(tmp, configPath);
  return clean;
}
