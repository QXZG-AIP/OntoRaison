import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mongoTest, resolveMongoConnection } from './mongodb.js';
import type { DecryptedConnectionConfig } from './types.js';

const mongoMock = vi.hoisted(() => ({
  connect: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
  db: vi.fn(),
  command: vi.fn(async () => ({ ok: 1 })),
}));

vi.mock('mongodb', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    MongoClient: vi.fn(() => ({
      connect: mongoMock.connect,
      close: mongoMock.close,
      db: mongoMock.db,
    })),
  };
});

function config(overrides: Partial<DecryptedConnectionConfig> = {}): DecryptedConnectionConfig {
  return {
    type: 'mongodb',
    host: 'db',
    port: 27017,
    dbname: 'app',
    username: 'alice',
    password: 'secret',
    ...overrides,
  };
}

describe('resolveMongoConnection', () => {
  it('parses database and options from a mongodb URI', () => {
    const resolved = resolveMongoConnection(
      config({ uri: 'mongodb://alice:secret@db:27017/app?authSource=admin&replicaSet=rs0&tls=true' }),
      5000,
    );
    expect(resolved.database).toBe('app');
    expect(resolved.options).toMatchObject({
      authSource: 'admin',
      replicaSet: 'rs0',
      tls: true,
      serverSelectionTimeoutMS: 5000,
    });
  });

  it('rejects a URI without database', () => {
    expect(() => resolveMongoConnection(config({ uri: 'mongodb://db:27017' }), 5000))
      .toThrowError(expect.objectContaining({ code: 'INVALID_INPUT', status: 400 }));
  });

  it('builds a structured URI and defaults to port 27017', () => {
    const resolved = resolveMongoConnection(config({ port: 0 }), 5000);
    expect(resolved.uri).toContain('db:27017/app');
  });

  it('supplements structured credentials when the URI has no userinfo', () => {
    const resolved = resolveMongoConnection(config({ uri: 'mongodb://db:27017/app' }), 5000);
    expect(resolved.options.auth).toEqual({ username: 'alice', password: 'secret' });
  });

  it('does not override URI userinfo with structured credentials', () => {
    const resolved = resolveMongoConnection(
      config({ uri: 'mongodb://uri-user:uri-pass@db:27017/app' }),
      5000,
    );
    expect(resolved.options.auth).toBeUndefined();
  });

  it('passes structured replicaSet and tls', () => {
    const resolved = resolveMongoConnection(config({ replicaSet: 'rs0', tls: true }), 5000);
    expect(resolved.options).toMatchObject({ replicaSet: 'rs0', tls: true });
  });
});

describe('mongoTest', () => {
  beforeEach(() => {
    mongoMock.connect.mockClear();
    mongoMock.close.mockClear();
    mongoMock.db.mockReset();
    mongoMock.command.mockReset();
    mongoMock.command.mockResolvedValue({ ok: 1 });
  });

  it('pings the database and closes the client', async () => {
    mongoMock.db.mockReturnValue({ command: mongoMock.command });
    const result = await mongoTest(config({ uri: 'mongodb://db:27017/app' }), 5000);
    expect(result.ok).toBe(true);
    expect(mongoMock.db).toHaveBeenCalledWith('app');
    expect(mongoMock.command).toHaveBeenCalledWith({ ping: 1 });
    expect(mongoMock.close).toHaveBeenCalledTimes(1);
  });

  it('returns a redacted failure and still closes the client', async () => {
    mongoMock.db.mockReturnValue({ command: mongoMock.command });
    mongoMock.command.mockRejectedValueOnce(
      new Error('auth failed for mongodb://alice:secret@db:27017/app'),
    );
    const result = await mongoTest(config({ uri: 'mongodb://alice:secret@db:27017/app' }), 5000);
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('secret');
    expect(mongoMock.close).toHaveBeenCalledTimes(1);
  });
});
