import { describe, expect, it } from 'vitest';
import { planClassBindingReplacement, planImport, suggestClassName } from './importPlan';

const table = {
  name: 'outbound_orders',
  columns: [
    { name: 'order_id', type: 'bigint', primary: true },
    { name: 'order-id', type: 'bigint', primary: false },
  ],
};

describe('table import preview', () => {
  it('retains a renamed property when the same column is imported again', () => {
    const plan = planImport(table, new Set(['order_id']),
      [{ name: 'externalOrderId', datatype: 'integer' }], new Map([['externalOrderId', 'order_id']]));
    expect(plan.rows[0].name).toBe('externalOrderId');
    expect(plan.add).toEqual([]);
    expect(plan.mappings).toEqual([]);
  });
  it('blocks names that collide after normalization', () => {
    const plan = planImport(table, new Set(['order_id', 'order-id']), [], new Map());
    expect(plan.conflicts).toHaveLength(2);
    expect(plan.conflicts[0].conflict).toEqual({
      key: 'com_ui_import_conflict_duplicate', params: { name: 'orderId' },
    });
    expect(plan.mappings).toEqual([]);
  });

  it('flags columns that cannot form a valid property identifier', () => {
    const textTable = {
      name: 'items',
      columns: [
        { name: '国家', type: 'String' },
        { name: 'ASIN', type: 'String' },
        { name: '%', type: 'String' },
      ],
    };
    const selected = new Set(['国家', 'ASIN']);
    const plan = planImport(textTable, selected, [], new Map());
    expect(plan.rows[0]).toMatchObject({
      name: '国家', datatype: 'string', review: false, add: false,
      conflict: { key: 'com_ui_import_conflict_name' },
    });
    expect(plan.rows[1]).toMatchObject({ name: 'asin', datatype: 'string', review: false, add: true });
    expect(plan.mappings).toContainEqual({ property: 'asin', column: 'ASIN' });
    expect(plan.conflicts).toHaveLength(1);
    expect(planImport(textTable, new Set(['%']), [], new Map()).conflicts[0].conflict)
      .toEqual({ key: 'com_ui_import_conflict_name' });

    const existing = planImport(textTable, selected, [{ name: 'country', datatype: 'string' }],
      new Map([['country', '国家']]));
    expect(existing.rows[0]).toMatchObject({ name: 'country', review: false, map: false });
    expect(existing.conflicts).toEqual([]);
  });

  it('specifies why a recognized column conflicts with an existing property', () => {
    const textTable = { name: 'items', columns: [{ name: 'ASIN', type: 'String' }] };
    const selected = new Set(['ASIN']);
    const typeConflict = planImport(textTable, selected, [{ name: 'asin', datatype: 'integer' }], new Map());
    expect(typeConflict.conflicts[0].conflict).toEqual({
      key: 'com_ui_import_conflict_type',
      params: { name: 'asin', existing: 'integer', datatype: 'string' },
    });
    const mapped = planImport(textTable, selected, [{ name: 'asin', datatype: 'string' }],
      new Map([['asin', 'legacy_asin']]));
    expect(mapped.conflicts[0].conflict).toEqual({
      key: 'com_ui_import_conflict_mapping', params: { name: 'asin', column: 'legacy_asin' },
    });
  });

  it('keeps an existing mapping when repeated', () => {
    const plan = planImport(table, new Set(['order_id']),
      [{ name: 'orderId', datatype: 'integer' }], new Map([['orderId', 'order_id']]));
    expect(plan.add).toEqual([]);
    expect(plan.mappings).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(suggestClassName(table.name)).toBe('OutboundOrder');
  });
});

describe('replacement preview', () => {
  const target = { name: 'categories', columns: [
    { name: 'category_id', type: 'integer', primary: true },
    { name: 'label', type: 'character varying(80)' },
    { name: 'category_name', type: 'text' },
    { name: 'weight', type: 'jsonb' },
  ] };

  it('suggests only compatible exact matches and imports selected new properties', () => {
    const planned = planClassBindingReplacement(target, [
      { name: 'displayName', datatype: 'string' },
      { name: 'productId', datatype: 'integer' },
      { name: 'weight', datatype: 'number' },
    ], [
      { property: 'displayName', column: 'label' },
      { property: 'productId', column: 'product_id' },
      { property: 'weight', column: 'weight' },
    ], new Set(['label', 'category_name', 'weight']));
    expect(planned.primaryKeys).toEqual(['category_id']);
    expect(planned.rows.map(({ name, suggested, oldColumn }) => ({ name, suggested, oldColumn }))).toEqual([
      { name: 'displayName', suggested: 'label', oldColumn: 'label' },
      { name: 'productId', suggested: '', oldColumn: 'product_id' },
      { name: 'weight', suggested: '', oldColumn: 'weight' },
      { name: 'categoryName', suggested: 'category_name', oldColumn: undefined },
    ]);
    expect(planned.additions).toEqual([{ name: 'categoryName', datatype: 'string', required: undefined }]);
    expect(planned.rows[2].columns.map(({ name }) => name)).toEqual(['category_id']);
  });

  it('uses publish-time type families for ClickHouse unsigned integers', () => {
    const incoming = { name: 'clickhouse', columns: [{ name: 'quantity', type: 'Nullable(UInt32)' }] };
    const result = planClassBindingReplacement(incoming, [{ name: 'label', datatype: 'string' }], [], new Set(['quantity']));
    expect(result.rows[0].columns).toEqual([]);
    expect(result.rows[1]).toMatchObject({ name: 'quantity', datatype: 'integer', suggested: 'quantity' });
  });
});
