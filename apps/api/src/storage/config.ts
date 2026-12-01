import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAuthDisabled } from '../auth.js';
import type { StorageDriver } from './ports.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The workspace root. `src` in development and `dist` in the image sit at the
 * same depth below it, so one rule covers `npm run dev` (cwd `apps/api`) and
 * `node apps/api/dist/index.js` (cwd `/app`) — both resolve to `<root>/data`.
 */
export const REPO_ROOT = path.resolve(here, '../../../..');

export type StorageConfig =
  | { driver: 'sqlite'; file: string }
  | { driver: 'mongo'; uri: string };

const ALLOWED_DRIVERS: readonly StorageDriver[] = ['sqlite', 'mongo'];

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/** SQLite database path: `STORAGE_URL` (or `SQLITE_PATH`), else `<repo>/data/ontology.db`. */
export function resolveSqliteFile(env: NodeJS.ProcessEnv): string {
  const configured = env.STORAGE_URL?.trim() || env.SQLITE_PATH?.trim() || '';
  if (configured === '') {
    return path.join(REPO_ROOT, 'data', 'ontology.db');
  }
  return path.isAbsolute(configured) ? configured : path.resolve(REPO_ROOT, configured);
}

function pickDriver(requested: string, mongoUri: string): StorageDriver {
  if (requested === '') {
    return mongoUri === '' ? 'sqlite' : 'mongo';
  }
  for (const driver of ALLOWED_DRIVERS) {
    if (driver === requested) {
      return driver;
    }
  }
  throw new Error(
    `Unknown STORAGE_DRIVER "${requested}". Use one of: ${ALLOWED_DRIVERS.join(', ')}.`,
  );
}

/**
 * Picks the storage implementation. Explicit `STORAGE_DRIVER` wins; otherwise a
 * configured `MONGO_URI` selects mongo so the private deployment needs no new
 * variable. Never falls back silently: a mongo failure must stop startup rather
 * than quietly writing to a local file.
 */
export function resolveStorageConfig(env: NodeJS.ProcessEnv): StorageConfig {
  const mongoUri = env.MONGO_URI?.trim() ?? '';
  const driver = pickDriver(normalize(env.STORAGE_DRIVER), mongoUri);

  if (driver === 'mongo') {
    if (mongoUri === '') {
      throw new Error('STORAGE_DRIVER=mongo requires MONGO_URI.');
    }
    return { driver: 'mongo', uri: mongoUri };
  }

  if (!isAuthDisabled(env)) {
    throw new Error(
      'AUTH_MODE=jwt needs the mongo driver: users are read from the shared LibreChat/host-app database. ' +
        'Set STORAGE_DRIVER=mongo with MONGO_URI, or run the open-source default AUTH_MODE=none.',
    );
  }

  return { driver: 'sqlite', file: resolveSqliteFile(env) };
}
