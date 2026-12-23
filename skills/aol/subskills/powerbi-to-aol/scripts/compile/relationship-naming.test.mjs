import test from 'node:test';
import assert from 'node:assert/strict';
import { runCheck } from './diagnostics.mjs';

const SQL = (cols, table) => `SELECT ${cols.join(', ')} FROM ${table}`;

function makeFacts(tables, relationships = []) {
  const fields = [];
  const byKey = new Map();
  for (const t of tables) {
    for (const [col, typeFamily] of Object.entries(t.columns)) {
      const norm = col.toLowerCase().replace(/[\s_\-/]+/g, '');
      const key = `${norm}::${typeFamily}`;
      if (!byKey.has(key)) {
        const f = {
          id: `f_${fields.length + 1}`, name: col, normalizedName: norm, typeFamily,
          isRelKey: false, reportUsageCount: 0, occurrences: [],
        };
        byKey.set(key, f);
        fields.push(f);
      }
      const f = byKey.get(key);
      f.occurrences.push({ table: t.name, column: col, sourceColumn: col, isCalculated: false });
      if (relationships.some((r) => (r.fromTable === t.name && r.fromColumn === col) || (r.toTable === t.name && r.toColumn === col))) {
        f.isRelKey = true;
      }
    }
  }
  return {
    format: 'bim',
    fingerprint: 'test',
    fields,
    relationships,
    roles: [],
    tables: tables.map((t) => ({ name: t.name, folded: false })),
    partitions: tables.map((t) => ({
      table: t.name, kind: 'external', connector: 'Odbc.Query', dialectHint: 'sqlite', connHints: {},
      objects: [t.name.toLowerCase()], nativeSql: SQL(Object.keys(t.columns), t.name.toLowerCase()), renames: [],
    })),
  };
}

const rel = (fromTable, fromColumn, toTable, toColumn) => ({ fromTable, fromColumn, toTable, toColumn, folded: false, isActive: true });

function facts() {
  return makeFacts(
    [
      { name: 'Orders', columns: { OrderNo: 'string', Shop: 'string', Amount: 'number' } },
      { name: 'Shops', columns: { Shop: 'string', Owner: 'string' } },
    ],
    [rel('Orders', 'Shop', 'Shops', 'Shop')],
  );
}

function design() {
  return {
    ontology: 'Demo',
    concepts: {
      Order: {
        displayName: '销售订单', grain: '一行一单', identity: ['orderNo'],
        instantiate: { value: false, why: '测试' },
        properties: { orderNo: { from: 'OrderNo', type: 'string' }, amount: { from: 'Amount', type: 'number' } },
      },
      Shop: {
        displayName: '店铺', grain: '一行一店', identity: ['shopName'],
        instantiate: { value: false, why: '测试' },
        properties: { shopName: { from: 'Shop', type: 'string' }, owner: { from: 'Owner', type: 'string' } },
      },
    },
    relationships: {
      placedAtShop: { from: 'Order', to: 'Shop', via: 'Shop', displayName: '销售订单发生于该店铺' },
    },
  };
}

const codes = (res, level = 'errors') => res[level].map((e) => `${e.code}:${e.target}`);

test('a predicate relationship name with a business displayName passes', () => {
  const res = runCheck(facts(), design());
  assert.deepEqual(res.errors, []);
  assert.deepEqual(codes(res, 'warnings').filter((c) => c.startsWith('W_REL_')), []);
});

test('a relationship without displayName is an error', () => {
  const d = design();
  delete d.relationships.placedAtShop.displayName;
  assert.deepEqual(codes(runCheck(facts(), d)), ['E_REL_DISPLAY_NAME:placedAtShop']);
});

test('a relationship name that is not lowerCamelCase is an error', () => {
  const d = design();
  d.relationships.OrderShop = d.relationships.placedAtShop;
  delete d.relationships.placedAtShop;
  assert.ok(codes(runCheck(facts(), d)).includes('E_REL_NAME:OrderShop'));

  const snake = design();
  snake.relationships.placed_at_shop = snake.relationships.placedAtShop;
  delete snake.relationships.placedAtShop;
  assert.ok(codes(runCheck(facts(), snake)).includes('E_REL_NAME:placed_at_shop'));
});

test('对应, 关联, or concatenated endpoint names warn', () => {
  const vague = design();
  vague.relationships.placedAtShop.displayName = '销售订单对应店铺';
  assert.deepEqual(codes(runCheck(facts(), vague), 'warnings'), ['W_REL_VAGUE_NAME:placedAtShop']);

  const linked = design();
  linked.relationships.placedAtShop.displayName = '销售订单关联店铺';
  assert.deepEqual(codes(runCheck(facts(), linked), 'warnings'), ['W_REL_VAGUE_NAME:placedAtShop']);

  const concat = design();
  concat.relationships.placedAtShop.displayName = '销售订单店铺';
  assert.deepEqual(codes(runCheck(facts(), concat), 'warnings'), ['W_REL_VAGUE_NAME:placedAtShop']);
});

test('two relationships on the same endpoints must be distinguishable', () => {
  const d = design();
  d.relationships.billedToShop = { from: 'Order', to: 'Shop', via: 'Shop', displayName: '销售订单发生于该店铺' };
  const sameLabel = runCheck(facts(), d);
  assert.ok(sameLabel.errors.some((e) => e.code === 'E_REL_AMBIGUOUS'));

  d.relationships.billedToShop.displayName = '销售订单结算于该店铺';
  const missingDesc = runCheck(facts(), d);
  assert.deepEqual(missingDesc.errors, []);
  assert.ok(missingDesc.warnings.some((w) => w.code === 'W_REL_AMBIGUOUS'));

  d.relationships.placedAtShop.description = '下单店铺';
  d.relationships.billedToShop.description = '结算店铺，可能与下单店铺不同';
  const distinct = runCheck(facts(), d);
  assert.deepEqual(distinct.errors, []);
  assert.equal(distinct.warnings.some((w) => w.code === 'W_REL_AMBIGUOUS'), false);
});
