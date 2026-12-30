import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatasourceConnection } from '@ontology/shared';
import { getStore, initStorage } from '../../storage/index.js';
import type { DatasourceRecord } from '../../storage/ports.js';
import { describeTable, testDatasourceConnection } from './drivers.js';
import { executeMongoQuery } from './mongodb.js';
import {
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
  redactSecrets,
  resetDatasourceKeyCache,
} from './crypto.js';
import { PASSWORD_MASK, type DatasourceInput } from './types.js';
import {
  createDatasource,
  executeDatasourceQuery,
  getDatasource,
  loadDatasourceConfigByName,
  readDatasourceColumns,
  testDatasource,
  updateDatasource,
} from './service.js';

vi.mock('./drivers.js');
vi.mock('./mongodb.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    executeMongoQuery: vi.fn(async () => ({
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
    })),
  };
});

// Wrap encryptCredential in a spy so tests can assert the unchanged-field path
// never re-encrypts; every other crypto helper stays real.
vi.mock('./crypto.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./crypto.js')>();
  return { ...actual, encryptCredential: vi.fn(actual.encryptCredential) };
});

const KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function hostInput(overrides: Record<string, unknown> = {}): DatasourceInput {
  return {
    name: 'pg',
    dbtype: 'postgresql',
    connection: {
      host: 'db',
      port: '5432',
      database: 'app',
      username: 'alice',
      password: 's3cret!',
      ...overrides,
    } as DatasourceConnection,
  };
}

/** Every row the driver actually persists, credentials still encrypted. */
async function storedRows(): Promise<DatasourceRecord[]> {
  return getStore().datasources.list();
}

async function storedConnection(id: string): Promise<DatasourceConnection> {
  const row = await getStore().datasources.findById(id);
  if (!row) {
    throw new Error(`No datasource ${id}.`);
  }
  return row.connection;
}

/** Seeds a row as an older deployment left it: credentials already `v1:` ciphertext. */
async function seedRow(connection: Record<string, unknown>): Promise<string> {
  const created = await getStore().datasources.insert({
    id: 'data-source-001',
    name: 'pg',
    dbtype: 'postgresql',
    connection: { host: 'db', port: '5432', database: 'app', ...connection } as DatasourceConnection,
    status: 'untested',
    lastCheckedAt: null,
  });
  return created.id;
}

describe('datasource service credential encryption', () => {
  const previousKey = process.env.DATASOURCE_ENCRYPTION_KEY;
  const previousKeyFile = process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-creds-'));
    await initStorage({ driver: 'sqlite', file: path.join(dir, 'creds.db') });
    cleanup = async () => {
      await rm(dir, { recursive: true, force: true });
    };
    process.env.DATASOURCE_ENCRYPTION_KEY = KEY_HEX;
    delete process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
    resetDatasourceKeyCache();
    vi.mocked(encryptCredential).mockClear();
    vi.mocked(describeTable).mockReset();
    vi.mocked(executeMongoQuery).mockClear();
    vi.mocked(executeMongoQuery).mockResolvedValue({
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  afterAll(() => {
    if (previousKey == null) {
      delete process.env.DATASOURCE_ENCRYPTION_KEY;
    } else {
      process.env.DATASOURCE_ENCRYPTION_KEY = previousKey;
    }
    if (previousKeyFile == null) {
      delete process.env.DATASOURCE_ENCRYPTION_KEY_FILE;
    } else {
      process.env.DATASOURCE_ENCRYPTION_KEY_FILE = previousKeyFile;
    }
    resetDatasourceKeyCache();
  });

  describe('write path stores ciphertext', () => {
    it('stores host-mode credentials as v1 ciphertext, never plaintext', async () => {
      const created = await createDatasource(hostInput());
      const stored = await storedConnection(created.id);

      expect(isEncryptedCredential(stored.username)).toBe(true);
      expect(isEncryptedCredential(stored.password)).toBe(true);
      const serialized = JSON.stringify(stored);
      expect(serialized).not.toContain('s3cret!');
      expect(serialized).not.toContain('alice');
    });

    it('stores uri-mode credential as v1 ciphertext without userinfo plaintext', async () => {
      const created = await createDatasource({
        name: 'mongo',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://alice:s3cret!@db:27017/app' },
      } as DatasourceInput);
      const stored = await storedConnection(created.id);

      expect(isEncryptedCredential(stored.uri)).toBe(true);
      expect(stored.uri).not.toContain('s3cret!');
      expect(stored.uri).not.toContain('alice');
    });

    it('ciphertext decrypts back to the exact plaintext', async () => {
      const created = await createDatasource(hostInput());
      const stored = await storedConnection(created.id);

      await expect(decryptCredential(stored.password)).resolves.toBe('s3cret!');
      await expect(decryptCredential(stored.username)).resolves.toBe('alice');
    });
  });

  describe('unchanged credentials are reused and asserted', () => {
    it('reuses existing ciphertext byte-for-byte without re-encrypting', async () => {
      const seedPassword = await encryptCredential('s3cret!');
      const seedUsername = await encryptCredential('alice');
      const id = await seedRow({ username: seedUsername, password: seedPassword });
      vi.mocked(encryptCredential).mockClear();

      await updateDatasource(id, hostInput({ username: '', password: '' }));
      const stored = await storedConnection(id);

      expect(stored.password).toBe(seedPassword);
      expect(stored.username).toBe(seedUsername);
      expect(encryptCredential).not.toHaveBeenCalled();
    });

    it('re-encrypts changed password while reusing unchanged username', async () => {
      const seedPassword = await encryptCredential('old-pass');
      const seedUsername = await encryptCredential('alice');
      const id = await seedRow({ username: seedUsername, password: seedPassword });

      await updateDatasource(id, hostInput({ username: '', password: 'new-pass' }));
      const stored = await storedConnection(id);

      expect(stored.username).toBe(seedUsername);
      expect(stored.password).not.toBe(seedPassword);
      expect(isEncryptedCredential(stored.password)).toBe(true);
      await expect(decryptCredential(stored.password)).resolves.toBe('new-pass');
    });

    it('fails with PLAINTEXT_CREDENTIAL when reused existing value is plaintext', async () => {
      const id = await seedRow({ username: 'alice', password: 'plaintext' });

      await expect(
        updateDatasource(id, hostInput({ username: '', password: '' })),
      ).rejects.toMatchObject({ code: 'PLAINTEXT_CREDENTIAL' });
    });
  });

  describe('missing or invalid key rejects writes', () => {
    it.each([
      [undefined, 'missing key'],
      ['zz', 'too short'],
      ['g'.repeat(64), 'non-hex 64'],
      ['x'.repeat(200), 'too long'],
      ['abc', 'odd length'],
    ])('rejects write and persists nothing for invalid key (%s)', async (value) => {
      if (value == null) {
        delete process.env.DATASOURCE_ENCRYPTION_KEY;
      } else {
        process.env.DATASOURCE_ENCRYPTION_KEY = value;
      }
      resetDatasourceKeyCache();

      await expect(createDatasource(hostInput())).rejects.toMatchObject({
        status: 503,
        code: 'MISSING_KEY',
      });
      await expect(storedRows()).resolves.toHaveLength(0);
    });

    it('fails clearly when DATASOURCE_ENCRYPTION_KEY_FILE is unreadable', async () => {
      process.env.DATASOURCE_ENCRYPTION_KEY_FILE = path.join(
        '/nonexistent-dir',
        'missing-key',
      );
      resetDatasourceKeyCache();

      await expect(createDatasource(hostInput())).rejects.toMatchObject({
        status: 503,
        code: 'MISSING_KEY',
      });
      await expect(storedRows()).resolves.toHaveLength(0);
    });

    it('prefers DATASOURCE_ENCRYPTION_KEY_FILE over DATASOURCE_ENCRYPTION_KEY', async () => {
      const file = path.join(os.tmpdir(), `ds-key-${Date.now()}-${Math.random()}`);
      await writeFile(file, KEY_HEX);
      try {
        process.env.DATASOURCE_ENCRYPTION_KEY_FILE = file;
        process.env.DATASOURCE_ENCRYPTION_KEY = 'not-a-valid-key';
        resetDatasourceKeyCache();

        const created = await createDatasource(hostInput());
        const stored = await storedConnection(created.id);
        expect(isEncryptedCredential(stored.password)).toBe(true);
      } finally {
        await rm(file, { force: true });
      }
    });
  });

  describe('read paths keep their semantics', () => {
    it('testDatasource decrypts v1 ciphertext before connecting', async () => {
      const id = await seedRow({
        username: await encryptCredential('alice'),
        password: await encryptCredential('s3cret!'),
      });
      vi.mocked(testDatasourceConnection).mockResolvedValue({ ok: true, message: 'ok' });

      const result = await testDatasource({ id } as DatasourceInput & { id: string });

      expect(result.ok).toBe(true);
      expect(testDatasourceConnection).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'alice', password: 's3cret!' }),
      );
    });

    it('testDatasource uses legacy plaintext rows as-is', async () => {
      const id = await seedRow({ username: 'alice', password: 'legacy-plain' });
      vi.mocked(testDatasourceConnection).mockResolvedValue({ ok: true, message: 'ok' });

      const result = await testDatasource({ id } as DatasourceInput & { id: string });

      expect(result.ok).toBe(true);
      expect(testDatasourceConnection).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'alice', password: 'legacy-plain' }),
      );
    });

    it('getDatasource masks credentials and never returns ciphertext', async () => {
      const cipher = await encryptCredential('s3cret!');
      const id = await seedRow({ username: 'v1:aaa:bbb:ccc', password: cipher });

      const pub = await getDatasource(id);

      expect(pub.connection.password).toBe(PASSWORD_MASK);
      expect(pub.connection.username).toBe(PASSWORD_MASK);
      expect(JSON.stringify(pub)).not.toContain(cipher);
      expect(JSON.stringify(pub)).not.toContain('s3cret!');
    });
  });

  describe('schema passthrough', () => {
    it('persists connection.schema and exposes it in API responses', async () => {
      const created = await createDatasource(hostInput({ schema: 'demo' }));

      expect((await storedConnection(created.id)).schema).toBe('demo');
      expect(created.connection.schema).toBe('demo');
      await expect(getDatasource(created.id)).resolves.toMatchObject({
        connection: { schema: 'demo' },
      });
    });

    it('keeps a stored schema when an update omits it and applies a new one', async () => {
      const id = await seedRow({
        schema: 'demo',
        username: await encryptCredential('alice'),
        password: await encryptCredential('s3cret!'),
      });

      await updateDatasource(id, hostInput({ username: '', password: '' }));
      expect((await storedConnection(id)).schema).toBe('demo');

      await updateDatasource(id, hostInput({ username: '', password: '', schema: 'analytics' }));
      expect((await storedConnection(id)).schema).toBe('analytics');
    });

    it('returns schema from loadDatasourceConfigByName for driver introspection', async () => {
      await seedRow({
        schema: 'demo',
        username: await encryptCredential('alice'),
        password: await encryptCredential('s3cret!'),
      });

      await expect(loadDatasourceConfigByName('pg')).resolves.toMatchObject({
        type: 'postgresql',
        host: 'db',
        schema: 'demo',
        username: 'alice',
        password: 's3cret!',
      });
    });
  });

  describe('performance', () => {
    it('does not re-encrypt unchanged fields (zero crypto calls)', async () => {
      const id = await seedRow({
        username: await encryptCredential('alice'),
        password: await encryptCredential('s3cret!'),
      });
      vi.mocked(encryptCredential).mockClear();

      await updateDatasource(id, hostInput({ username: '', password: '' }));

      expect(encryptCredential).toHaveBeenCalledTimes(0);
    });
  });

  describe('MongoDB configuration and probe routing', () => {
    it('accepts structured MongoDB without credentials and stores replicaSet/tls', async () => {
      const created = await createDatasource({
        name: 'mongo-structured',
        dbtype: 'mongodb',
        connection: {
          host: 'db',
          port: '27017',
          database: 'app',
          authSource: 'admin',
          replicaSet: 'rs0',
          tls: true,
        },
      });
      const stored = await storedConnection(created.id);

      expect(stored.username).toBeUndefined();
      expect(stored.password).toBeUndefined();
      expect(stored.replicaSet).toBe('rs0');
      expect(stored.tls).toBe(true);
      const pub = await getDatasource(created.id);
      expect(pub.connection).toMatchObject({
        authSource: 'admin',
        replicaSet: 'rs0',
        tls: true,
      });
      expect(pub.connection.username).toBeUndefined();
      expect(pub.connection.password).toBeUndefined();
    });

    it('rejects a MongoDB URI without a database', async () => {
      await expect(
        createDatasource({
          name: 'mongo-bad-uri',
          dbtype: 'mongodb',
          connection: { uri: 'mongodb://db:27017' },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
      await expect(storedRows()).resolves.toHaveLength(0);
    });

    it('stores a MongoDB URI and exposes a masked URI with parsed database', async () => {
      const created = await createDatasource({
        name: 'mongo-uri',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://alice:secret@db:27017/app' },
      });
      const stored = await storedConnection(created.id);

      expect(isEncryptedCredential(stored.uri)).toBe(true);
      expect(stored.database).toBe('app');
      const pub = await getDatasource(created.id);
      expect(pub.connection.uri).toBe(PASSWORD_MASK);
      expect(pub.connection.database).toBe('app');
    });

    it('keeps a stored MongoDB URI when an update omits it', async () => {
      const created = await createDatasource({
        name: 'mongo-keep',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://alice:secret@db:27017/app' },
      });
      const before = await storedConnection(created.id);

      const updated = await updateDatasource(created.id, {
        name: 'mongo-keep',
        dbtype: 'mongodb',
        connection: {},
      });
      const after = await storedConnection(created.id);

      expect(after.uri).toBe(before.uri);
      expect(after.database).toBe('app');
      expect(updated.connection.uri).toBe(PASSWORD_MASK);
    });

    it('bypasses SQL name parsing for MongoDB columns', async () => {
      const created = await createDatasource({
        name: 'mongo-columns',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://db:27017/app' },
      });
      vi.mocked(describeTable).mockResolvedValueOnce([
        { name: '_id', type: 'string', primary: true, nullable: false },
      ]);

      await expect(readDatasourceColumns(created.id, 'events.2026')).resolves.toEqual({
        table: { namespace: '', name: 'events.2026' },
        columns: [{ name: '_id', type: 'string', primary: true, nullable: false }],
      });
      expect(describeTable).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'mongodb' }),
        'events.2026',
        expect.anything(),
      );
    });

    it('routes language= mongodb to the document query executor', async () => {
      const created = await createDatasource({
        name: 'mongo-doc',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://db:27017/app' },
      });
      vi.mocked(executeMongoQuery).mockResolvedValueOnce({
        columns: [{ name: '_id', type: 'string' }],
        rows: [{ _id: 'a' }],
        rowCount: 1,
        truncated: false,
      });

      await expect(
        executeDatasourceQuery(created.id, {
          language: 'mongodb',
          document: { collection: 'orders', filter: { active: true } },
          limit: 10,
        }),
      ).resolves.toEqual({
        columns: [{ name: '_id', type: 'string' }],
        rows: [{ _id: 'a' }],
        rowCount: 1,
        truncated: false,
      });
      expect(executeMongoQuery).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'mongodb' }),
        { collection: 'orders', filter: { active: true } },
        { limit: 10, timeoutMs: 30_000 },
      );
    });

    it('requires language=mongodb and a document for MongoDB datasources', async () => {
      const created = await createDatasource({
        name: 'mongo-language',
        dbtype: 'mongodb',
        connection: { uri: 'mongodb://db:27017/app' },
      });

      await expect(
        executeDatasourceQuery(created.id, { sql: 'SELECT 1' }),
      ).rejects.toMatchObject({ code: 'QUERY_LANGUAGE_MISMATCH', status: 400 });
      await expect(
        executeDatasourceQuery(created.id, { language: 'mongodb' }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
      await expect(
        executeDatasourceQuery(created.id, {
          language: 'mongodb',
          sql: 'SELECT 1',
          document: { collection: 'orders' },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
      expect(executeMongoQuery).not.toHaveBeenCalled();
    });

    it('rejects mongodb language on a SQL datasource', async () => {
      const created = await createDatasource(hostInput());

      await expect(
        executeDatasourceQuery(created.id, {
          language: 'mongodb',
          document: { collection: 'orders' },
        }),
      ).rejects.toMatchObject({ code: 'QUERY_LANGUAGE_MISMATCH', status: 400 });
      expect(executeMongoQuery).not.toHaveBeenCalled();
    });
  });

  describe('race conditions', () => {
    it('never stores plaintext under concurrent writes', async () => {
      await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          createDatasource({
            name: `pg${i}`,
            dbtype: 'postgresql',
            connection: {
              host: 'db',
              port: '5432',
              database: 'app',
              username: `u${i}`,
              password: `p${i}`,
            },
          } as DatasourceInput),
        ),
      );

      const rows = await storedRows();
      expect(rows).toHaveLength(20);
      for (const row of rows) {
        expect(isEncryptedCredential(row.connection.username)).toBe(true);
        expect(isEncryptedCredential(row.connection.password)).toBe(true);
        expect(JSON.stringify(row.connection)).not.toMatch(/"u\d+"|"p\d+"/);
      }
    });

    it('stays encrypted when the key cache is reset mid-flight', async () => {
      const writes = Array.from({ length: 20 }, (_, i) =>
        createDatasource({
          name: `pg${i}`,
          dbtype: 'postgresql',
          connection: {
            host: 'db',
            port: '5432',
            database: 'app',
            username: `u${i}`,
            password: `p${i}`,
          },
        } as DatasourceInput),
      );
      resetDatasourceKeyCache();
      await Promise.all(writes);

      for (const row of await storedRows()) {
        expect(isEncryptedCredential(row.connection.password)).toBe(true);
      }
    });
  });

  describe('robustness', () => {
    it('redacts plaintext and key material from messages', () => {
      const message = `connect failed password=hunter2 key=${KEY_HEX}`;
      const redacted = redactSecrets(message);
      expect(redacted).not.toContain('hunter2');
      expect(redacted).toContain(PASSWORD_MASK);
    });
  });
});
