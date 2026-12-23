import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { normalizeSqlForDialect, quoteIdentifier } from './dialects.mjs';
import { compileBindingCandidates, compileRelationshipCandidates, assembleVerifiedBindingYaml } from './sql.mjs';
import { verifyCandidates, verifyRelationships } from './verify.mjs';

test('normalizeSqlForDialect handles ClickHouse replaceAll and blocks SQL Server CTE', () => {
  const ch = normalizeSqlForDialect("SELECT replace(a, 'x', 'y') FROM t;", 'clickhouse');
  assert.equal(ch.ok, true);
  assert.match(ch.sql, /replaceAll\(/);

  const mssql = normalizeSqlForDialect('WITH c AS (SELECT 1) SELECT * FROM c', 'sqlserver');
  assert.equal(mssql.ok, false);
});

test('quoteIdentifier escapes the closing quote of each dialect', () => {
  assert.equal(quoteIdentifier('a`b', 'clickhouse'), '`a``b`');
  assert.equal(quoteIdentifier('a]b', 'sqlserver'), '[a]]b]');
  assert.equal(quoteIdentifier('a"b', 'sqlite'), '"a""b"');
});

// Ad lines are identified by day + shop; shop is reachable only through a relationship.
const ONTOLOGY = `ontology: SalesDomain
version: 0.1.0
classes:
  Shop:
    properties:
      shopName: { type: string, required: true }
      owner: { type: string }
  AdDaily:
    properties:
      day: { type: string, required: true }
      clicks: { type: integer }
relationships:
  adOfShop: { from: AdDaily, to: Shop, cardinality: many-to-one }
`;

const col = (source, type = 'string', extra = {}) => ({ field: source, source, type, ...extra });

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE shops (shop_name TEXT, owner TEXT);');
  db.exec("INSERT INTO shops VALUES ('A', 'Li'), ('B', 'Wang');");
  db.exec('CREATE TABLE ads (day TEXT, shop TEXT, clicks INTEGER);');
  db.exec("INSERT INTO ads VALUES ('d1', 'A', 5), ('d1', 'B', 7), ('d2', 'Z', 1);");
  const blueprint = {
    relations: {
      Shops: { datasource: 'ds_1', base: { kind: 'table', objects: ['shops'] } },
      Ads: { datasource: 'ds_1', base: { kind: 'nativeSql', sql: 'SELECT day, shop, clicks FROM ads;' } },
    },
    classes: {
      Shop: { sourceTable: 'Shops', identity: { columns: ['shopName'] }, columns: { shopName: col('shop_name'), owner: col('owner') } },
      AdDaily: {
        sourceTable: 'Ads',
        identity: { columns: ['day', 'fk_f_9'] },
        columns: { day: col('day'), clicks: col('clicks', 'integer'), fk_f_9: col('shop', 'string', { joinOnly: true }) },
      },
    },
    relationships: {
      adOfShop: { from: 'AdDaily', to: 'Shop', cardinality: 'many-to-one', fk: { class: 'AdDaily', columns: ['fk_f_9'], target: 'Shop', targetColumns: ['shopName'] } },
    },
    constraints: [{ kind: 'rls', role: 'Rep', tables: ['Ads'] }],
  };
  return { db, blueprint, queryFn: async (_id, sql) => ({ rows: db.prepare(sql).all() }) };
}

const MATCHED = { ds_1: { platformId: 'pds', platformName: 'local', type: 'sqlite' } };

async function bind({ blueprint, queryFn }, opts) {
  const { classCandidates } = compileBindingCandidates(blueprint, MATCHED, opts);
  const classes = await verifyCandidates(queryFn, classCandidates);
  const relationships = await verifyRelationships(queryFn, compileRelationshipCandidates(blueprint, classes));
  const assembled = await assembleVerifiedBindingYaml({
    ontologyName: 'SalesDomain', ontologyVersion: '0.1.0', ontologyYaml: ONTOLOGY, verifiedClasses: classes, verifiedRelationships: relationships,
  });
  return { classes, relationships, ...assembled };
}

test('binding passes the real validator and carries join-only keys without mapping them', async () => {
  const ctx = setup();
  const res = await bind(ctx, { permissionConfirmed: true });
  assert.deepEqual(res.pairValidation.errors, []);
  const ad = res.bindingDoc.classBindings.AdDaily;
  assert.deepEqual(ad.mappings, { day: 'day', clicks: 'clicks' });
  assert.deepEqual(ad.keys.primary, ['day', 'fk_f_9']);
  assert.ok(res.bindingDoc.datasources.local.queries.q_AdDaily.columns.fk_f_9);
  assert.deepEqual(res.bindingDoc.relationshipBindings.adOfShop.source.joinOn, ['fk_f_9']);
  assert.deepEqual(res.relationships[0].evidence.orphanRows, 1);
  ctx.db.close();
});

test('an RLS-restricted concept stays held and blocks its relationships', async () => {
  const ctx = setup();
  const res = await bind(ctx, {});
  assert.equal(res.classes.find((c) => c.name === 'AdDaily').status, 'held');
  assert.equal(res.relationships[0].status, 'blocked');
  assert.equal(res.bindingDoc.classBindings.AdDaily, undefined);
  assert.equal(res.pairValidation.valid, true);
  ctx.db.close();
});

test('uniqueness is checked on the whole composite identity', async () => {
  const ctx = setup();
  ctx.db.exec("INSERT INTO ads VALUES ('d1', 'A', 9);");
  const res = await bind(ctx, { permissionConfirmed: true });
  const ad = res.classes.find((c) => c.name === 'AdDaily');
  assert.equal(ad.status, 'unsupported');
  assert.equal(ad.evidence.duplicateKeys, 1);
  ctx.db.close();
});

test('an aggregate-only event may repeat keys, but a repeated key cannot be a relationship target', async () => {
  const ctx = setup();
  ctx.db.exec("INSERT INTO ads VALUES ('d1', 'A', 9);");
  ctx.blueprint.classes.AdDaily.instantiate = { value: false };
  let res = await bind(ctx, { permissionConfirmed: true });
  const ad = res.classes.find((c) => c.name === 'AdDaily');
  assert.deepEqual([ad.status, ad.identityUnique], ['verified', false]);
  assert.equal(res.relationships[0].status, 'verified');

  ctx.db.exec("INSERT INTO shops VALUES ('A', 'Zhao');");
  ctx.blueprint.classes.Shop.instantiate = { value: false };
  res = await bind(ctx, { permissionConfirmed: true });
  assert.equal(res.relationships[0].status, 'unsupported');
  ctx.db.close();
});
