import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { REPO_ROOT, resolveSqliteFile, resolveStorageConfig } from './config.js';
import { getStore, initStorage } from './index.js';
import { StorageNotInitializedError } from './errors.js';

const tempDirs: string[] = [];

async function tempDir(mode?: number): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-config-'));
  if (mode !== undefined) {
    await chmod(dir, mode);
  }
  tempDirs.push(dir);
  return dir;
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await chmod(dir, 0o755).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

describe('resolveStorageConfig', () => {
  it('defaults to sqlite when nothing is set', () => {
    expect(resolveStorageConfig({}).driver).toBe('sqlite');
  });

  it('picks mongo when MONGO_URI is present', () => {
    const config = resolveStorageConfig({ MONGO_URI: 'mongodb://x/y' });

    expect(config.driver).toBe('mongo');
    expect(config.driver === 'mongo' && config.uri).toBe('mongodb://x/y');
  });

  it('lets an explicit STORAGE_DRIVER win over MONGO_URI', () => {
    expect(resolveStorageConfig({ STORAGE_DRIVER: 'sqlite', MONGO_URI: 'mongodb://x/y' })).toEqual({
      driver: 'sqlite',
      file: resolveSqliteFile({}),
    });
  });

  it('keeps a project-scoped sqlite file when MONGO_URI is also configured', () => {
    const file = path.join(os.tmpdir(), 'project data', 'ontology.db');

    expect(
      resolveStorageConfig({ STORAGE_DRIVER: 'sqlite', STORAGE_URL: file, MONGO_URI: 'mongodb://x/y' }),
    ).toEqual({ driver: 'sqlite', file });
  });

  it('normalizes STORAGE_DRIVER case and whitespace', () => {
    const config = resolveStorageConfig({ STORAGE_DRIVER: ' Mongo ', MONGO_URI: 'mongodb://x/y' });

    expect(config.driver).toBe('mongo');
  });

  it('rejects an unknown STORAGE_DRIVER naming the allowed values', () => {
    expect(() => resolveStorageConfig({ STORAGE_DRIVER: 'redis' })).toThrowError(
      /STORAGE_DRIVER.*sqlite.*mongo/i,
    );
  });

  it('requires MONGO_URI when STORAGE_DRIVER=mongo', () => {
    expect(() => resolveStorageConfig({ STORAGE_DRIVER: 'mongo' })).toThrowError(/MONGO_URI/);
  });

  it('refuses jwt auth on sqlite because mongo is the only user source', () => {
    expect(() => resolveStorageConfig({ AUTH_MODE: 'jwt' })).toThrowError(/AUTH_MODE=jwt.*mongo/i);
  });

  it('accepts jwt auth on mongo', () => {
    const config = resolveStorageConfig({ AUTH_MODE: 'jwt', MONGO_URI: 'mongodb://x/y' });

    expect(config.driver).toBe('mongo');
  });

  it('treats AUTH_MODE none, off and disabled as auth off on sqlite', () => {
    for (const AUTH_MODE of ['none', 'off', 'disabled', ' None ']) {
      expect(() => resolveStorageConfig({ AUTH_MODE })).not.toThrow();
    }
  });

  it('anchors the default db file on the workspace root, not on cwd', () => {
    // The root is the directory holding the workspace package.json: `src` in
    // development and `dist` sit at the same depth below it, so one rule covers
    // `npm run dev` and the container image alike.
    const manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      name?: string;
    };
    expect(manifest.name).toBe('ontology-platform');

    const previous = process.cwd();
    const first = resolveSqliteFile({});

    expect(first).toBe(path.join(REPO_ROOT, 'data', 'ontology.db'));
    expect(path.isAbsolute(first)).toBe(true);

    process.chdir(os.tmpdir());
    try {
      expect(resolveSqliteFile({})).toBe(first);
    } finally {
      process.chdir(previous);
    }
  });

  it('honours an absolute and a relative STORAGE_URL', () => {
    const absolute = path.join(os.tmpdir(), 'elsewhere.db');

    expect(resolveSqliteFile({ STORAGE_URL: absolute })).toBe(absolute);
    expect(resolveSqliteFile({ STORAGE_URL: '  ' })).toBe(resolveSqliteFile({}));
    expect(resolveSqliteFile({ STORAGE_URL: 'nested/onto.db' })).toBe(
      path.join(REPO_ROOT, 'nested/onto.db'),
    );
  });
});

describe('initStorage failures', () => {
  it('surfaces a mongo connection error instead of falling back to sqlite', async () => {
    const dir = await tempDir();
    const sqliteFile = path.join(dir, 'data/ontology.db');

    await expect(
      initStorage({
        driver: 'mongo',
        uri: 'mongodb://127.0.0.1:1/none?serverSelectionTimeoutMS=200&connectTimeoutMS=200',
      }),
    ).rejects.toThrow();

    expect(existsSync(sqliteFile)).toBe(false);
    expect(() => getStore()).toThrowError(StorageNotInitializedError);
  });

  it('reports an unwritable data directory with the path and the uid', async () => {
    const dir = await tempDir(0o500);
    const file = path.join(dir, 'data/ontology.db');

    await expect(initStorage({ driver: 'sqlite', file })).rejects.toThrowError(
      new RegExp(`${escapeForRegExp(dir)}[\\s\\S]*10001`),
    );
  });
});
