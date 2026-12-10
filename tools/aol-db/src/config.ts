import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import type { ToolConfig } from './types.js';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:3088/api';
// start 脚本在默认端口被占用时把实际端口写在这里（相对仓库根）。
export const LOCAL_PORTS_FILE = '.dev.local.ports';
const GATEWAY_API_PREFIX = '/ontology-platform/api';
export const DEFAULT_PAGE_SIZE = 2000;
export const MAX_PAGE_SIZE = 5000;
const DEFAULT_TIMEOUT_SECONDS = 30;
const MAX_TIMEOUT_SECONDS = 300;

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/** Explicit flag → `ONTOLOGY_API_BASE_URL` → gateway prefix → local API (M2). */
export function resolveBaseUrl(
  explicit: string | undefined,
  env: NodeJS.ProcessEnv,
): string {
  const direct = clean(explicit) ?? clean(env.ONTOLOGY_API_BASE_URL);
  if (direct !== undefined) {
    return stripTrailingSlash(direct);
  }
  const gateway = clean(env.API_GATEWAY_BASE_URL);
  if (gateway !== undefined) {
    return `${stripTrailingSlash(gateway)}${GATEWAY_API_PREFIX}`;
  }
  return DEFAULT_BASE_URL;
}

function readClampedInt(
  value: string | undefined,
  fallback: number,
  max: number,
): number {
  const trimmed = clean(value);
  if (trimmed === undefined) {
    return fallback;
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(numeric), max);
}

export function resolvePageSize(env: NodeJS.ProcessEnv = process.env): number {
  return readClampedInt(env.AOL_DB_PAGE_SIZE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
}

export function resolveTimeoutSeconds(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readClampedInt(
    env.AOL_DB_TIMEOUT_SECONDS,
    DEFAULT_TIMEOUT_SECONDS,
    MAX_TIMEOUT_SECONDS,
  );
}

export function resolveConfig(opts: {
  apiBaseUrl?: string;
  env?: NodeJS.ProcessEnv;
} = {}): ToolConfig {
  const env = opts.env ?? process.env;
  return {
    baseUrl: resolveBaseUrl(opts.apiBaseUrl, env),
    timeoutMs: resolveTimeoutSeconds(env) * 1000,
    pageSize: resolvePageSize(env),
  };
}

/**
 * Loads repo defaults while preserving a platform target explicitly passed by
 * the caller. The repository root is resolved in
 * three steps so a launcher works outside the checkout:
 *
 *   1. walk up from `cwd`;
 *   2. an explicit `opts.fallbackRepoRoot`, else `ONTOLOGY_REPO_ROOT`;
 *   3. this module's own directory (`dist/` inside `tools/aol-db/`).
 */
export function resolveRepoRoot(
  cwd: string,
  env: NodeJS.ProcessEnv,
  moduleDir: string,
  opts?: { fallbackRepoRoot?: string | null },
): string | undefined {
  const fromCwd = findRepoRoot(path.resolve(cwd));
  if (fromCwd !== undefined) {
    return fromCwd;
  }
  // A `null` fallback is an explicit opt-out, used by tests to stay hermetic.
  if (opts !== undefined && Object.prototype.hasOwnProperty.call(opts, 'fallbackRepoRoot')) {
    if (!opts.fallbackRepoRoot) {
      return undefined;
    }
    return findRepoRoot(path.resolve(opts.fallbackRepoRoot));
  }
  const fromEnv = clean(env.ONTOLOGY_REPO_ROOT);
  if (fromEnv !== undefined) {
    const found = findRepoRoot(path.resolve(fromEnv));
    if (found !== undefined) {
      return found;
    }
  }
  return findRepoRoot(path.resolve(moduleDir));
}

export function loadRepoEnv(
  cwd: string = process.cwd(),
  opts?: { fallbackRepoRoot?: string | null },
): void {
  const root = resolveRepoRoot(
    cwd,
    process.env,
    path.dirname(fileURLToPath(import.meta.url)),
    opts,
  );
  if (root === undefined) {
    return;
  }
  const repoEnv: Record<string, string> = {};
  loadDotenv({ path: path.join(root, '.env'), processEnv: repoEnv });
  if (clean(process.env.ONTOLOGY_API_BASE_URL) || clean(process.env.API_GATEWAY_BASE_URL)) {
    delete repoEnv.ONTOLOGY_API_BASE_URL;
    delete repoEnv.API_GATEWAY_BASE_URL;
  }
  Object.assign(process.env, repoEnv);
  if (!clean(process.env.ONTOLOGY_API_BASE_URL) && !clean(process.env.API_GATEWAY_BASE_URL)) {
    const fromLocalPorts = readLocalApiBaseUrl(root);
    if (fromLocalPorts !== undefined) {
      process.env.ONTOLOGY_API_BASE_URL = fromLocalPorts;
    }
  }
}

/**
 * `<root>/.dev.local.ports` 是 local 栈的实际端口（默认端口被占用时会后移）。
 * 只有它存在且格式正确才返回 `http://127.0.0.1:<api>/api`，否则 undefined。
 */
export function readLocalApiBaseUrl(root: string): string | undefined {
  const file = path.join(root, LOCAL_PORTS_FILE);
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const port = Number(JSON.parse(readFileSync(file, 'utf8'))?.api);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? `http://127.0.0.1:${port}/api` : undefined;
  } catch {
    return undefined;
  }
}

function findRepoRoot(start: string): string | undefined {
  let current = start;
  for (;;) {
    if (
      existsSync(path.join(current, 'package.json')) &&
      existsSync(path.join(current, 'apps'))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}
