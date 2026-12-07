import { MongoClient, ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dropMongoDatabase, mongoSuiteUri } from '../../storage/mongoSuite.testutil.js';
import { listDatabaseSchema } from './drivers.js';
import { executeMongoQuery, mongoColumns, mongoListObjects, mongoTest } from './mongodb.js';
import type { DecryptedConnectionConfig } from './types.js';

const rawUri = process.env.MONGO_TEST_URI?.trim() ?? '';
const uri = rawUri === '' ? '' : mongoSuiteUri(rawUri, 'mongodbmetadata');
const config: DecryptedConnectionConfig = {
  type: 'mongodb',
  host: '',
  port: 0,
  dbname: '',
  username: '',
  password: '',
  uri,
};

(uri === '' ? describe.skip : describe)('MongoDB metadata integration', () => {
  beforeAll(async () => {
    await dropMongoDatabase(uri);
    const client = new MongoClient(uri);
    await client.connect();
    try {
      const db = client.db();
      await db.collection('orders').insertMany([
        { _id: new ObjectId(), name: 'a', amount: 1.5, active: true, created: new Date() },
        { _id: new ObjectId(), name: null, amount: 2 },
      ]);
      await db.createCollection('empty');
      await db.createCollection('events.2026');
      await db.collection('events.2026').insertOne({ _id: new ObjectId(), kind: 'x' });
    } finally {
      await client.close();
    }
  }, 30_000);

  afterAll(async () => {
    await dropMongoDatabase(uri);
  }, 30_000);

  it('tests the connection', async () => {
    await expect(mongoTest(config, 5000)).resolves.toMatchObject({ ok: true });
  });

  it('lists collections and returns lazy schema without sampling', async () => {
    const objects = await mongoListObjects(config, 'collection', { timeoutMs: 5000 });
    expect(objects.map((item) => item.name)).toEqual(
      expect.arrayContaining(['orders', 'empty', 'events.2026']),
    );

    const schema = await listDatabaseSchema(config, 5000);
    expect(schema.find((table) => table.name === 'orders')).toEqual({
      name: 'orders',
      columns: [],
    });
  });

  it('runs read-only find and aggregate queries', async () => {
    const found = await executeMongoQuery(
      config,
      { collection: 'orders', filter: { name: 'a' } },
      { limit: 10, timeoutMs: 5000 },
    );
    expect(found.rowCount).toBe(1);
    expect(found.rows[0]?._id).toEqual(expect.any(String));

    const aggregated = await executeMongoQuery(
      config,
      {
        collection: 'orders',
        pipeline: [{ $match: { name: 'a' } }, { $project: { _id: 0, amount: 1 } }],
      },
      { limit: 10, timeoutMs: 5000 },
    );
    expect(aggregated.columns.map((column) => column.name)).toEqual(['amount']);
  });

  it('infers fields and handles empty and dotted collections', async () => {
    const columns = await mongoColumns(config, 'orders', { timeoutMs: 5000 });
    expect(columns.find((column) => column.name === '_id')).toMatchObject({
      primary: true,
      nullable: false,
    });
    expect(columns.find((column) => column.name === 'name')).toMatchObject({
      type: 'string',
      nullable: true,
    });
    expect(columns.find((column) => column.name === 'amount')).toMatchObject({
      type: 'number',
    });
    expect(columns.find((column) => column.name === 'active')).toMatchObject({
      type: 'boolean',
      nullable: true,
    });
    expect(columns.find((column) => column.name === 'created')).toMatchObject({
      type: 'datetime',
      nullable: true,
    });

    await expect(mongoColumns(config, 'empty', { timeoutMs: 5000 })).resolves.toEqual([]);
    const dotted = await mongoColumns(config, 'events.2026', { timeoutMs: 5000 });
    expect(dotted.map((column) => column.name)).toEqual(
      expect.arrayContaining(['_id', 'kind']),
    );
  });
});
