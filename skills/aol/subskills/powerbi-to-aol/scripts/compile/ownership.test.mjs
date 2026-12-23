import test from 'node:test';
import assert from 'node:assert/strict';
import { runCheck } from './diagnostics.mjs';
import { compileOntology } from './ontology.mjs';
import { compileBlueprint } from './blueprint.mjs';
import { collectFindings } from './runtime.mjs';

const SQL = (cols, table) => `SELECT ${cols.join(', ')} FROM ${table}`;

// Minimal facts: a list of tables, each { name, columns: { colName: type }, object? }.
// Same-named columns merge into one business field, as buildFacts does.
function makeFacts(tables, relationships = [], roles = []) {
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
    roles,
    tables: tables.map((t) => ({ name: t.name, folded: false })),
    partitions: tables.map((t) => ({
      table: t.name, kind: 'external', connector: 'Odbc.Query', dialectHint: 'sqlite', connHints: {},
      objects: [t.name.toLowerCase()], nativeSql: SQL(Object.keys(t.columns), t.name.toLowerCase()), renames: [],
    })),
  };
}

const rel = (fromTable, fromColumn, toTable, toColumn) => ({ fromTable, fromColumn, toTable, toColumn, folded: false, isActive: true });

function salesFacts() {
  return makeFacts(
    [
      { name: 'Orders', columns: { OrderNo: 'string', Shop: 'string', Owner: 'string', Amount: 'number' } },
      { name: 'Ads', columns: { AdNo: 'string', Shop: 'string', Campaign: 'string', Amount: 'number' } },
      { name: 'Shops', columns: { Shop: 'string', Owner: 'string' } },
    ],
    [rel('Orders', 'Shop', 'Shops', 'Shop'), rel('Ads', 'Shop', 'Shops', 'Shop')],
  );
}

const concept = (identity, properties, extra = {}) => ({
  displayName: 'x', grain: '一行一条', identity, instantiate: { value: false, why: '测试' }, properties, ...extra,
});

function salesDesign() {
  return {
    ontology: 'Demo',
    concepts: {
      Order: concept(['orderNo'], {
        orderNo: { from: 'OrderNo', type: 'string' },
        amount: { from: 'Amount', type: 'number' },
      }),
      Ad: concept(['adNo'], {
        adNo: { from: 'AdNo', type: 'string' },
        campaign: { from: 'Campaign', type: 'string' },
        amount: { from: 'Amount', type: 'number' },
      }),
      Shop: concept(['shopName'], {
        shopName: { from: 'Shop', type: 'string' },
        owner: { from: 'Owner', type: 'string' },
      }),
    },
    relationships: {
      orderOfShop: { from: 'Order', to: 'Shop', via: 'Shop', displayName: '订单发生于该店铺' },
      adOfShop: { from: 'Ad', to: 'Shop', via: 'Shop', displayName: '广告发生于该店铺' },
    },
  };
}

const codes = (res, level = 'errors') => res[level].map((e) => `${e.code}:${e.target}`);

test('a design with single ownership passes, and repeated measures need no reason', () => {
  const res = runCheck(salesFacts(), salesDesign());
  assert.deepEqual(res.errors, []);
});

test('fields used only by a relationship via count as covered', () => {
  const facts = makeFacts([
    { name: 'Orders', columns: { OrderNo: 'string', ShopRef: 'string' } },
    { name: 'Shops', columns: { Shop: 'string' } },
  ]);
  const design = {
    ontology: 'Demo',
    concepts: {
      Order: concept(['orderNo'], { orderNo: { from: 'OrderNo' } }),
      Shop: concept(['shopName'], { shopName: { from: 'Shop' } }),
    },
    relationships: { orderOfShop: { from: 'Order', to: 'Shop', via: 'ShopRef', displayName: '订单发生于该店铺' } },
  };
  assert.deepEqual(runCheck(facts, design).errors, []);
  delete design.relationships;
  assert.deepEqual(codes(runCheck(facts, design)), ['E_FIELD_UNCOVERED:ShopRef']);
});

test('a foreign key kept as a property next to its relationship is an error', () => {
  const design = salesDesign();
  design.concepts.Order.properties.shopName = { from: 'Shop', type: 'string' };
  assert.deepEqual(codes(runCheck(salesFacts(), design)), ['E_FK_AS_PROPERTY:Order.shopName']);
});

test('via and from match the same field across id, name, case and separator differences', () => {
  const facts = salesFacts();
  const design = salesDesign();
  const shopId = facts.fields.find((f) => f.name === 'Shop').id;
  design.concepts.Order.properties.shopName = { from: shopId, type: 'string' };
  design.relationships.orderOfShop.via = 'shop';
  assert.deepEqual(codes(runCheck(facts, design)), ['E_FK_AS_PROPERTY:Order.shopName']);
});

test('a foreign key on the many side of a one-to-many relationship is detected', () => {
  const design = salesDesign();
  design.relationships.orderOfShop = { from: 'Shop', to: 'Order', cardinality: 'one-to-many', via: 'Shop', displayName: '店铺拥有该订单' };
  design.concepts.Order.properties.shopName = { from: 'Shop', type: 'string' };
  assert.deepEqual(codes(runCheck(salesFacts(), design)), ['E_FK_AS_PROPERTY:Order.shopName']);
});

test('a dimension attribute repeated on a fact needs a reason', () => {
  const design = salesDesign();
  design.concepts.Order.properties.shopOwner = { from: 'Owner', type: 'string' };
  const res = runCheck(salesFacts(), design);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].code, 'E_PROPERTY_DUPLICATED');
  assert.match(res.errors[0].message, /Order\.shopOwner/);
  assert.match(res.errors[0].message, /Shop\.owner/);

  design.concepts.Order.properties.shopOwner.why = '下单时的负责人快照，同一店铺会换负责人';
  assert.deepEqual(runCheck(salesFacts(), design).errors, []);

  design.concepts.Order.properties.shopOwner.why = '需要';
  assert.equal(runCheck(salesFacts(), design).errors[0].code, 'E_PROPERTY_DUPLICATED');
});

test('numeric keys and unit prices are not mistaken for repeatable measures', () => {
  const facts = makeFacts([
    { name: 'A', columns: { AId: 'number', UnitPrice: 'number', Qty: 'number' } },
    { name: 'B', columns: { BId: 'number', UnitPrice: 'number', Qty: 'number' } },
  ]);
  const design = {
    ontology: 'Demo',
    concepts: {
      Alpha: concept(['aId'], { aId: { from: 'AId', type: 'integer' }, unitPrice: { from: 'UnitPrice', type: 'number' }, qty: { from: 'Qty', type: 'integer' } }),
      Beta: concept(['bId'], { bId: { from: 'BId', type: 'integer' }, unitPrice: { from: 'UnitPrice', type: 'number' }, qty: { from: 'Qty', type: 'integer' } }),
    },
  };
  assert.deepEqual(codes(runCheck(facts, design)), ['E_PROPERTY_DUPLICATED:UnitPrice']);
});

test('identity may reference a relationship, so no key needs to be repeated as a property', async () => {
  const facts = salesFacts();
  const design = salesDesign();
  design.concepts.Ad.identity = ['adNo', 'adOfShop'];
  assert.deepEqual(runCheck(facts, design).errors, []);

  const onto = await compileOntology(design, facts);
  assert.equal(onto.validation.valid, true, JSON.stringify(onto.validation.errors));
  assert.match(onto.doc.classes.Ad.description, /唯一标识：adNo \+ adOfShop/);

  const bp = compileBlueprint(design, facts, onto);
  const shopId = facts.fields.find((f) => f.name === 'Shop').id;
  assert.deepEqual(bp.classes.Ad.identity.columns, ['adNo', `fk_${shopId}`]);
  assert.equal(bp.classes.Ad.properties[`fk_${shopId}`], undefined);

  design.concepts.Ad.identity = ['adNo', 'orderOfShop'];
  assert.deepEqual(codes(runCheck(facts, design)), ['E_IDENTITY_UNKNOWN:Ad']);
});

test('an identity field shared by several concepts suggests a missing concept until it is modeled', () => {
  const facts = makeFacts([
    { name: 'A', columns: { AId: 'string', Campaign: 'string' } },
    { name: 'B', columns: { BId: 'string', Campaign: 'string' } },
  ]);
  const design = {
    ontology: 'Demo',
    concepts: {
      Alpha: concept(['aId', 'campaign'], { aId: { from: 'AId' }, campaign: { from: 'Campaign' } }),
      Beta: concept(['bId', 'campaign'], { bId: { from: 'BId' }, campaign: { from: 'Campaign' } }),
    },
  };
  const before = runCheck(facts, design);
  assert.equal(before.ok, true);
  assert.deepEqual(codes(before, 'warnings'), ['W_CONCEPT_CANDIDATE:Campaign']);

  design.concepts.AdCampaign = concept(['campaign'], { campaign: { from: 'Campaign' } });
  design.concepts.Alpha = concept(['aId', 'alphaOfCampaign'], { aId: { from: 'AId' } });
  design.concepts.Beta = concept(['bId', 'betaOfCampaign'], { bId: { from: 'BId' } });
  design.relationships = {
    alphaOfCampaign: { from: 'Alpha', to: 'AdCampaign', via: 'Campaign', displayName: 'Alpha 属于该广告活动' },
    betaOfCampaign: { from: 'Beta', to: 'AdCampaign', via: 'Campaign', displayName: 'Beta 属于该广告活动' },
  };
  const after = runCheck(facts, design);
  assert.deepEqual([after.errors, after.warnings], [[], []]);
});

test('via must resolve and match the target identity', () => {
  const design = salesDesign();
  design.relationships.orderOfShop.via = 'NoSuchColumn';
  assert.deepEqual(codes(runCheck(salesFacts(), design)), ['E_REL_VIA:orderOfShop']);
  design.relationships.orderOfShop.via = ['Shop', 'Owner'];
  assert.deepEqual(codes(runCheck(salesFacts(), design)), ['E_REL_VIA:orderOfShop']);
});

test('mechanical mapping is detected structurally, not by comparing names', () => {
  const tables = ['订单', '广告', '库存', '流量', '商品'].map((name, i) => ({ name, columns: { [`k${i}`]: 'string', [`v${i}`]: 'number' } }));
  const design = { ontology: 'Demo', concepts: {} };
  tables.forEach((t, i) => {
    design.concepts[`Concept${i}`] = concept([`k${i}`], { [`k${i}`]: { from: `k${i}` }, [`v${i}`]: { from: `v${i}`, type: 'number' } });
  });
  assert.deepEqual(codes(runCheck(makeFacts(tables), design), 'warnings'), ['W_MECHANICAL_MAPPING:_model']);
});

test('RLS on a dimension also restricts the facts it filters', () => {
  const facts = salesFacts();
  facts.roles = [{ name: 'Rep', tablePermissions: [{ table: 'Shops' }] }];
  const bp = compileBlueprint(salesDesign(), facts, { doc: { version: '0.1.0' } });
  assert.deepEqual([...bp.constraints[0].tables].sort(), ['Ads', 'Orders', 'Shops']);
});

test('the ontology gate reports validator errors instead of always passing', async () => {
  const facts = salesFacts();
  const design = salesDesign();
  design.relationships.orderOfShop.to = 'Missing';
  const onto = await compileOntology(design, facts);
  assert.equal(onto.validation.valid, false);
  assert.ok(onto.validation.errors.length > 0);
  assert.throws(() => collectFindings({ issues: [] }), /report/i);
});
