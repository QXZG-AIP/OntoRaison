import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { StorageNotInitializedError } from './errors.js';
import type { Storage } from './ports.js';
import type { StorageConfig } from './config.js';
import { createSqliteStore } from './store-sqlite/index.js';
import { createMongoStore } from './store-mongo/index.js';

let store: Storage | null = null;

async function openSqlite(file: string): Promise<Storage> {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    return await createSqliteStore({ file });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to open the SQLite database at ${file}. The directory must be writable by the ` +
        `running user (the API image runs as uid 10001, so mount the data volume owned by it). ` +
        `Original error: ${message}`,
    );
  }
}

/** Opens the configured store and makes it the one services use. */
export async function initStorage(config: StorageConfig): Promise<Storage> {
  const next =
    config.driver === 'sqlite'
      ? await openSqlite(config.file)
      : await createMongoStore({ uri: config.uri });
  store = next;
  return next;
}

/** The active store. Services reach it here, mirroring the old model registry. */
export function getStore(): Storage {
  if (!store) {
    throw new StorageNotInitializedError();
  }
  return store;
}
