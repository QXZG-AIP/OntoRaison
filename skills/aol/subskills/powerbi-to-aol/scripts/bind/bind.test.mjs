import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { normalizeSqlForDialect } from './dialects.mjs';
import { compileBindingCandidates, assembleVerifiedBindingYaml } from './sql.mjs';
import { verifyCandidates } from './verify.mjs';

test('normalizeSqlForDialect handles ClickHouse replaceAll and blocks SQL Server CTE', () => {
  const ch = normalizeSqlForDialect("SELECT replace(a, 'x', 'y') FROM t;", 'clickhouse');
  assert.equal(ch.ok, true);
  assert.match(ch.sql, /replaceAll\(/);

  const mssql = normalizeSqlForDialect('WITH c AS (SELECT 1) SELECT * FROM c', 'sqlserver');
  assert.equal(mssql.ok, false);
});

test('SQLite end-to-end binding compile, live execution verification, and RLS held guard', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE products (productId INTEGER PRIMARY KEY, productName TEXT);');
  db.exec("INSERT INTO products VALUES (1, 'Widget'), (2, 'Gadget');");
  db.exec('CREATE TABLE orders (orderId INTEGER, productId INTEGER, amount REAL);');
  db.exec('INSERT INTO orders VALUES (101, 1, 50.0), (102, 2, 75.5);');

  const queryFn = async (_dsId, sql) => ({ rows: db.prepare(sql).all() });

  const blueprint = {
    datasources: [{ id: 'ds_1', dialect: 'sqlite', objects: ['products', 'orders'] }],
    relations: {
      Products: { datasource: 'ds_1', base: { kind: 'table', objects: ['products'] } },
      Orders: { datasource: 'ds_1', base: { kind: 'nativeSql', sql: 'SELECT orderId, productId, amount FROM orders' } },
    },
    classes: {
      Product: {
        sourceTables: ['Products'],
        identity: ['productId'],
        properties: { productId: { from: 'productId', type: 'integer' }, productName: { from: 'productName', type: 'string' } },
      },
      Order: {
        sourceTables: ['Orders'],
        identity: ['orderId'],
        properties: { orderId: { from: 'orderId', type: 'integer' }, amount: { from: 'amount', type: 'number' } },
      },
    },
    constraints: [{ kind: 'rls', role: 'SalesRep', tables: ['Orders'] }],
  };

  const matched = { ds_1: { platformId: 'pds_sqlite', type: 'sqlite' } };

  // Without permission confirmation, Order is held, Product is verified
  const { classCandidates } = compileBindingCandidates(blueprint, matched, { permissionConfirmed: false });
  const verified = await verifyCandidates(queryFn, classCandidates);
  assert.equal(verified.find((c) => c.name === 'Order').status, 'held');
  assert.equal(verified.find((c) => c.name === 'Product').status, 'verified');

  const assembled = await assembleVerifiedBindingYaml({
    ontologyName: 'SalesDomain',
    blueprint,
    verifiedClasses: verified,
    matchedDatasources: matched,
  });
  assert.ok(assembled.bindingDoc.classBindings.Product);
  assert.equal(assembled.bindingDoc.classBindings.Order, undefined);
  db.close();
});
