import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { extractSource } from '../source/extract.mjs';
import { buildFacts } from '../source/fields.mjs';
import { loadDesign } from './design.mjs';
import { runCheck } from './diagnostics.mjs';
import { compileOntology } from './ontology.mjs';
import { compileBlueprint } from './blueprint.mjs';
import { compileConfirmations } from './confirmations.mjs';
import { updateLock } from './lock.mjs';

function makeSampleFacts() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-m3-'));
  const bimPath = path.join(tmp, 'orders.bim');
  fs.writeFileSync(
    bimPath,
    JSON.stringify({
      model: {
        tables: [
          {
            name: 'Orders',
            lineageTag: 't-ord',
            columns: [
              { name: 'OrderId', dataType: 'int64', sourceColumn: 'order_id', lineageTag: 'c-1' },
              { name: 'ProductId', dataType: 'int64', sourceColumn: 'product_id', lineageTag: 'c-2' },
              { name: 'Amount', dataType: 'decimal', sourceColumn: 'amount', lineageTag: 'c-3' },
              { name: 'UnitPrice', dataType: 'decimal', sourceColumn: 'unit_price', lineageTag: 'c-4' },
              { name: 'rn', dataType: 'int64', sourceColumn: 'rn', lineageTag: 'c-5' },
            ],
            measures: [
              { name: 'Total Sales', expression: 'SUM(Orders[Amount])', lineageTag: 'm-1' },
            ],
            partitions: [
              {
                name: 'Orders',
                mode: 'import',
                source: { type: 'm', expression: 'let Source = Odbc.Query("dsn=ch", "SELECT * FROM ods.orders") in Source' },
              },
            ],
          },
          {
            name: 'Products',
            lineageTag: 't-prod',
            columns: [
              { name: 'ProductId', dataType: 'int64', sourceColumn: 'product_id', lineageTag: 'c-6' },
              { name: 'ProductName', dataType: 'string', sourceColumn: 'product_name', lineageTag: 'c-7' },
            ],
            partitions: [
              {
                name: 'Products',
                mode: 'import',
                source: { type: 'm', expression: 'let Source = Odbc.Query("dsn=ch", "SELECT * FROM dim.products") in Source' },
              },
            ],
          },
        ],
        relationships: [
          { name: 'r1', fromTable: 'Orders', fromColumn: 'ProductId', toTable: 'Products', toColumn: 'ProductId' },
        ],
      },
    }),
    'utf8',
  );
  const facts = buildFacts(extractSource(bimPath));
  fs.rmSync(tmp, { recursive: true, force: true });
  return facts;
}

function makeValidDesign() {
  return {
    ontology: 'SalesDomain',
    displayName: '销售订单本体',
    questions: ['各商品的销售总额是多少？'],
    concepts: {
      Order: {
        displayName: '销售订单',
        kind: 'event',
        identity: ['orderId'],
        grain: '一笔订单对应一条记录',
        instantiate: { value: false, why: '交易事件表，规模未知，默认不实例化' },
        properties: {
          orderId: { from: 'OrderId', type: 'integer' },
          amount: { from: 'Amount', type: 'number' },
          unitPrice: { from: 'UnitPrice', type: 'number' },
        },
      },
      Product: {
        displayName: '商品',
        kind: 'master',
        identity: ['productId'],
        grain: '一个商品ID对应一条记录',
        instantiate: { value: true, why: '主数据，跨订单共享' },
        properties: {
          productId: { from: 'ProductId', type: 'integer' },
          productName: { from: 'ProductName', type: 'string' },
        },
      },
    },
    relationships: {
      belongsToProduct: {
        displayName: '订单包含该商品',
        from: 'Order',
        to: 'Product',
        cardinality: 'many-to-one',
        via: 'ProductId',
      },
    },
    metrics: {
      totalSales: {
        displayName: '销售总额',
        origin: 'source',
        sourceMeasure: 'Total Sales',
        fact: 'Order',
        formula: { sum: 'amount' },
        dimensions: ['Product'],
      },
    },
    exclude: [
      { field: 'rn', reason: 'TECHNICAL', why: '查询行号，无业务含义' },
    ],
    todos: [
      { on: 'Order.instantiate', ask: '订单表行数未知，是否需要实例化', assume: '暂不实例化', basis: '推断' },
    ],
  };
}

test('runCheck passes on valid design and compiles valid AOL + blueprint', async () => {
  const facts = makeSampleFacts();
  const design = makeValidDesign();
  const res = runCheck(facts, design, null);
  assert.equal(res.errors.length, 0, JSON.stringify(res.errors));
  assert.equal(res.coverage.fields, 1);

  const onto = await compileOntology(design, facts);
  assert.equal(onto.validation.valid, true, JSON.stringify(onto.validation.errors));
  assert.match(onto.yaml, /ontology: SalesDomain/);

  const bp = compileBlueprint(design, facts, onto);
  assert.equal(bp.schema, 'powerbi-aol-blueprint/1');
  assert.ok(bp.classes.Order);
  assert.ok(bp.classes.Product);
  assert.ok(bp.metrics.totalSales);

  const lock = updateLock(facts, design, null);
  assert.ok(lock.snapshot.concepts.includes('Order'));
});

test('runCheck catches uncovered fields, invalid instantiation, bad metric sum, and deleted concepts', () => {
  const facts = makeSampleFacts();
  const bad = makeValidDesign();
  // Remove exclude for rn -> uncovered field error
  bad.exclude = [];
  // Make Order instantiable without identity -> error
  bad.concepts.Order.identity = [];
  bad.concepts.Order.instantiate = { value: true, why: 'test' };
  // Sum unitPrice without justification -> error
  bad.metrics.badSum = {
    displayName: '单价合计',
    origin: 'designed',
    fact: 'Order',
    formula: { sum: 'unitPrice' },
    dimensions: ['Product'],
  };

  const res = runCheck(facts, bad, null);
  const codes = new Set(res.errors.map((e) => e.code));
  assert.ok(codes.has('E_CONCEPT_IDENTITY') || codes.has('E_INSTANTIATE_NO_IDENTITY'));

  // Check coverage & metric errors after fixing concept identity
  bad.concepts.Order.identity = ['orderId'];
  bad.concepts.Order.instantiate = { value: false, why: 'ok' };
  const res2 = runCheck(facts, bad, null);
  const codes2 = new Set(res2.errors.map((e) => e.code));
  assert.ok(codes2.has('E_FIELD_UNCOVERED'));

  // Fix coverage -> check metric error
  bad.exclude = [{ field: 'rn', reason: 'TECHNICAL', why: 'row number' }];
  const res3 = runCheck(facts, bad, null);
  assert.ok(res3.errors.some((e) => e.code === 'E_METRIC_NON_ADDITIVE'));

  // Deletion detection against previous lock
  const valid = makeValidDesign();
  const lock = updateLock(facts, valid, null);
  const shrunk = makeValidDesign();
  delete shrunk.metrics.totalSales;
  const res4 = runCheck(facts, shrunk, lock);
  assert.ok(res4.warnings.some((w) => w.code === 'W_DELETED_ELEMENT'));
});

test('loadDesign merges _model.yaml and domain files', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-des-'));
  fs.writeFileSync(path.join(tmp, '_model.yaml'), 'ontology: Demo\nquestions:\n  - Q1\n', 'utf8');
  fs.writeFileSync(path.join(tmp, 'sales.yaml'), 'concepts:\n  Order:\n    displayName: 订单\n    identity: [id]\n    properties:\n      id: { from: OrderId, type: integer }\n', 'utf8');
  const d = await loadDesign(tmp);
  assert.equal(d.ontology, 'Demo');
  assert.ok(d.concepts.Order);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('compileConfirmations maps todos and pending metrics to confirmation units', () => {
  const design = makeValidDesign();
  design.todos = [
    { id: 'T-001', on: 'Order', ask: '订单粒度是否含取消单？', assume: '含取消单', basis: '实测' },
    { id: 'T-002', on: 'Order.amount', ask: '金额是否为美元？', assume: '按美元', basis: '推断' },
  ];
  design.metrics.pendingSales = {
    displayName: '待确认销售额',
    origin: 'pending',
    todoId: 'T-002',
    fact: 'Order',
    formula: { sum: 'amount' },
    dimensions: ['Product'],
  };

  const units = compileConfirmations(design);
  assert.equal(units.length, 3);
  assert.deepEqual(units[0].anchor, { kind: 'class', ref: 'Order' });
  assert.equal(units[0].unitId, 'T-001');
  assert.equal(units[0].worth.tier, 'high');
  assert.deepEqual(units[1].anchor, { kind: 'class', ref: 'Order', item: 'amount', itemKind: 'property' });
  assert.deepEqual(units[2].anchor, { kind: 'metric', ref: 'pendingSales', field: 'guidance' });
  assert.equal(units[2].unitId, 'metric:pendingSales:guidance');
  assert.match(units[2].statement, /金额是否为美元/);
});
