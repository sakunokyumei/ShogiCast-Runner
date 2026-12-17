import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { validateLoopbackUrl } from './commentary/ollama';
import type { UsiEngineConfig } from './usi/usi-client';

export interface HubFileConfig {
  port?: number;
  allowNullOrigin?: boolean;
  allowedOrigins?: string[];
  includeBuiltin?: boolean;
  ollama?: {
    url?: string;
    model?: string;
  };
  engines?: UsiEngineConfig[];
}

export interface ResolvedHubConfig {
  configPath: string;
  port: number;
  allowNullOrigin: boolean;
  allowedOrigins: string[];
  includeBuiltin: boolean;
  ollamaUrl?: string;
  ollamaModel?: string;
  engines: UsiEngineConfig[];
  help: boolean;
  open: boolean;
}

export function validateEngineEntry(raw: unknown, index: number): UsiEngineConfig {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid engine entry at index ${index}`);
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    throw new Error(`Engine at index ${index} requires a non-empty string "id"`);
  }
  if (typeof obj.path !== 'string' || !obj.path.trim()) {
    throw new Error(`Engine "${obj.id}" requires a non-empty string "path"`);
  }
  const args = Array.isArray(obj.args)
    ? obj.args.filter((a): a is string => typeof a === 'string')
    : undefined;
  const options: Record<string, string | number | boolean> | undefined =
    obj.options && typeof obj.options === 'object' && !Array.isArray(obj.options)
      ? (Object.fromEntries(
          Object.entries(obj.options as Record<string, unknown>).filter(
            ([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean',
          ),
        ) as Record<string, string | number | boolean>)
      : undefined;

  return {
    id: obj.id.trim(),
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : obj.id.trim(),
    path: resolve(obj.path.trim()),
    ...(args ? { args } : {}),
    ...(typeof obj.cwd === 'string' && obj.cwd.trim() ? { cwd: resolve(obj.cwd.trim()) } : {}),
    ...(options ? { options } : {}),
    ...(typeof obj.analyzeMs === 'number' && Number.isFinite(obj.analyzeMs)
      ? { analyzeMs: obj.analyzeMs }
      : {}),
  };
}

export function loadHubConfig(
  argv = process.argv.slice(2),
  cwd = process.cwd(),
): ResolvedHubConfig {
  const { values } = parseArgs({
    args: argv,
    options: {
      config: { type: 'string', short: 'c' },
      port: { type: 'string', short: 'p' },
      usi: { type: 'string' },
      'usi-name': { type: 'string' },
      'ollama-model': { type: 'string' },
      'ollama-url': { type: 'string' },
      'no-builtin': { type: 'boolean', default: false },
      'allow-null-origin': { type: 'boolean', default: false },
      open: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    return {
      configPath: resolve(cwd, 'models.json'),
      port: 4175,
      allowNullOrigin: false,
      allowedOrigins: [],
      includeBuiltin: true,
      engines: [],
      help: true,
      open: false,
    };
  }

  let fileCfg: HubFileConfig = {};
  const explicitCfg = values.config ? resolve(cwd, values.config) : undefined;
  const defaultCfg = resolve(cwd, 'models.json');
  const cfgPath = explicitCfg ?? (existsSync(defaultCfg) ? defaultCfg : undefined);
  if (cfgPath) {
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Configuration file must be a JSON object: ' + cfgPath);
    }
    fileCfg = parsed as HubFileConfig;
  }

  const port = values.port !== undefined ? Number(values.port) : (fileCfg.port ?? 4175);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('Invalid port number: ' + String(values.port ?? fileCfg.port));
  }

  const engines: UsiEngineConfig[] = Array.isArray(fileCfg.engines)
    ? fileCfg.engines.map((entry, idx) => validateEngineEntry(entry, idx))
    : [];

  if (values.usi) {
    engines.push({
      id: 'cli-usi',
      name: values['usi-name']?.trim() || 'Local USI Engine',
      path: resolve(cwd, values.usi),
    });
  }

  const ollamaModel = values['ollama-model'] ?? fileCfg.ollama?.model;
  const rawOllamaUrl = values['ollama-url'] ?? fileCfg.ollama?.url ?? 'http://127.0.0.1:11434';
  const ollamaUrl = ollamaModel ? validateLoopbackUrl(rawOllamaUrl) : undefined;

  return {
    configPath: cfgPath ?? defaultCfg,
    port,
    allowNullOrigin: Boolean(values['allow-null-origin'] || fileCfg.allowNullOrigin),
    allowedOrigins: Array.isArray(fileCfg.allowedOrigins)
      ? fileCfg.allowedOrigins.filter((o): o is string => typeof o === 'string' && !!o.trim())
      : [],
    includeBuiltin: values['no-builtin'] ? false : fileCfg.includeBuiltin !== false,
    ...(ollamaUrl ? { ollamaUrl } : {}),
    ...(ollamaModel ? { ollamaModel } : {}),
    engines,
    help: false,
    open: Boolean(values.open),
  };
}
