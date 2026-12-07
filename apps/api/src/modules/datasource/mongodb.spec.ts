import { Binary, Decimal128, Long, ObjectId } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mongoColumns, mongoListObjects, mongoTest, resolveMongoConnection } from './mongodb.js';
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

  it('parses mongodb+srv without resolving DNS', () => {
    const resolved = resolveMongoConnection(
      config({ uri: 'mongodb+srv://db.example.com/app?authSource=admin' }),
      5000,
    );
    expect(resolved.database).toBe('app');
    expect(resolved.options.authSource).toBe('admin');
  });

  it('rejects a non-mongodb URI scheme', () => {
    expect(() => resolveMongoConnection(config({ uri: 'postgresql://db/app' }), 5000))
      .toThrowError(expect.objectContaining({ code: 'INVALID_INPUT', status: 400 }));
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

describe('mongoListObjects', () => {
  const listCollections = vi.fn();

  beforeEach(() => {
    mongoMock.connect.mockClear();
    mongoMock.close.mockClear();
    mongoMock.db.mockReset();
    mongoMock.db.mockReturnValue({ listCollections });
    listCollections.mockReset();
  });

  it('returns only collections with the database namespace', async () => {
    listCollections.mockReturnValue({
      toArray: async () => [
        { name: 'orders', type: 'collection' },
        { name: 'order_view', type: 'view' },
        { name: 'events.2026', type: 'collection' },
      ],
    });

    await expect(mongoListObjects(config({ uri: 'mongodb://db:27017/app' }), 'collection'))
      .resolves.toEqual([
        { namespace: 'app', name: 'orders' },
        { namespace: 'app', name: 'events.2026' },
      ]);
    expect(listCollections).toHaveBeenCalledWith({}, { nameOnly: false });
  });

  it('returns only views', async () => {
    listCollections.mockReturnValue({
      toArray: async () => [
        { name: 'orders', type: 'collection' },
        { name: 'order_view', type: 'view' },
      ],
    });

    await expect(mongoListObjects(config({ uri: 'mongodb://db:27017/app' }), 'view'))
      .resolves.toEqual([{ namespace: 'app', name: 'order_view' }]);
  });

  it('returns an empty list for an empty database', async () => {
    listCollections.mockReturnValue({ toArray: async () => [] });
    await expect(mongoListObjects(config({ uri: 'mongodb://db:27017/app' }), 'collection'))
      .resolves.toEqual([]);
  });

  it('closes the client after listing', async () => {
    listCollections.mockReturnValue({ toArray: async () => [] });
    await mongoListObjects(config({ uri: 'mongodb://db:27017/app' }), 'collection');
    expect(mongoMock.close).toHaveBeenCalledTimes(1);
  });
});

describe('mongoColumns', () => {
  const aggregate = vi.fn();
  const collection = vi.fn(() => ({ aggregate }));

  beforeEach(() => {
    mongoMock.connect.mockClear();
    mongoMock.close.mockClear();
    mongoMock.db.mockReset();
    mongoMock.db.mockReturnValue({ collection });
    aggregate.mockReset();
    collection.mockClear();
  });

  it('returns empty columns for an empty collection', async () => {
    aggregate.mockReturnValue({ toArray: async () => [] });

    await expect(mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'empty'))
      .resolves.toEqual([]);
    expect(aggregate).toHaveBeenCalledWith(
      [{ $sample: { size: 100 } }],
      expect.objectContaining({ maxTimeMS: expect.any(Number) }),
    );
  });

  it('infers fields, marks _id primary, and tracks nullability', async () => {
    aggregate.mockReturnValue({
      toArray: async () => [
        { _id: new ObjectId(), name: 'a', amount: new Decimal128('1.5') },
        { _id: new ObjectId(), name: null, active: true },
      ],
    });

    const columns = await mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'orders');

    expect(columns).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '_id', primary: true, nullable: false }),
      expect.objectContaining({ name: 'name', type: 'string', nullable: true }),
      expect.objectContaining({ name: 'amount', type: 'number', nullable: true }),
      expect.objectContaining({ name: 'active', type: 'boolean', nullable: true }),
    ]));
  });

  it('maps BSON and scalar types to stable names', async () => {
    aggregate.mockReturnValue({
      toArray: async () => [{
        _id: new ObjectId(),
        blob: new Binary(Buffer.from('x')),
        decimal: new Decimal128('2.5'),
        long: Long.fromString('9007199254740993'),
        int: 3,
        float: 1.5,
        bool: true,
        date: new Date(),
        obj: { a: 1 },
        arr: [1],
        missingType: null,
      }],
    });

    const columns = await mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'types');
    const byName = new Map(columns.map((column) => [column.name, column.type]));

    expect(byName.get('_id')).toBe('string');
    expect(byName.get('blob')).toBe('string');
    expect(byName.get('decimal')).toBe('number');
    expect(byName.get('long')).toBe('integer');
    expect(byName.get('int')).toBe('integer');
    expect(byName.get('float')).toBe('number');
    expect(byName.get('bool')).toBe('boolean');
    expect(byName.get('date')).toBe('datetime');
    expect(byName.get('obj')).toBe('object');
    expect(byName.get('arr')).toBe('array');
    expect(byName.get('missingType')).toBe('string');
  });

  it('samples at most 100 documents and calls aggregate once', async () => {
    aggregate.mockReturnValue({ toArray: async () => [{ a: 1 }] });

    await mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'orders');

    expect(aggregate).toHaveBeenCalledTimes(1);
    expect(aggregate.mock.calls[0]?.[0]).toEqual([{ $sample: { size: 100 } }]);
  });

  it('wraps aggregate failures as redacted driver errors', async () => {
    aggregate.mockRejectedValueOnce(new Error('not authorized mongodb://u:secret@db/app'));

    const error = await mongoColumns(
      config({ uri: 'mongodb://u:secret@db/app' }),
      'orders',
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'DRIVER_ERROR', status: 502 });
    expect((error as Error).message).not.toContain('secret');
  });

  it('keeps concurrent collection requests independent', async () => {
    aggregate.mockReturnValue({ toArray: async () => [{ _id: new ObjectId(), value: 1 }] });

    const [left, right] = await Promise.all([
      mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'left'),
      mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'right'),
    ]);

    expect(left).toHaveLength(2);
    expect(right).toHaveLength(2);
    expect(aggregate).toHaveBeenCalledTimes(2);
    expect(collection.mock.calls.map(([name]) => name)).toEqual(['left', 'right']);
  });

  it('closes the client after describing', async () => {
    aggregate.mockReturnValue({ toArray: async () => [] });
    await mongoColumns(config({ uri: 'mongodb://db:27017/app' }), 'orders');
    expect(mongoMock.close).toHaveBeenCalledTimes(1);
  });
});
