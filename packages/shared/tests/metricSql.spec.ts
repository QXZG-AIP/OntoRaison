import { describe, expect, it } from 'vitest';
import { buildMetricSql } from '../src/metricSql.js';

const tables = {
  PurchaseOrder: {
    source: 'erp.tables.purchase_orders',
    table: 'purchase_orders',
    mappings: {
      billno: 'billno',
      orgName: 'org_name',
      totalAmount: 'total_amount',
      orderDate: 'order_date',
    },
  },
  Supplier: {
    source: 'erp.tables.suppliers',
    table: 'suppliers',
    mappings: { code: 'supplier_code', name: 'name' },
  },
};

const metric = {
  name: 'order_amount',
  facts: ['PurchaseOrder'],
  dimensions: ['PurchaseOrder.orgName'],
  timeDimensions: ['PurchaseOrder.orderDate'],
};

describe('buildMetricSql', () => {
  it('generates one aggregate grouped by the mapped class dimensions', () => {
    const result = buildMetricSql({ metric, tables, measureColumn: 'totalAmount' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sql).toContain('SUM("total_amount") AS "sum"');
    expect(result.sql).toContain('FROM "purchase_orders"');
    expect(result.sql).toContain('GROUP BY "org_name", "order_date"');
    expect(result.sql).toContain('AS "PurchaseOrder.orgName"');
    expect(result.sql).toContain('AS "PurchaseOrder.orderDate"');
    expect(result.sql).toContain('LIMIT 20');
  });

  it('groups by time dimensions when the metric has only time axes', () => {
    const result = buildMetricSql({
      metric: { name: 'm', facts: ['PurchaseOrder'], dimensions: [], timeDimensions: ['PurchaseOrder.orderDate'] },
      tables,
      measureColumn: 'totalAmount',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.groupBy).toBe('PurchaseOrder.orderDate');
    expect(result.sql).toContain('GROUP BY "order_date"');
    expect(result.sql).toContain('ORDER BY "order_date"');
  });

  it('counts rows when aggregate is COUNT without a measure column', () => {
    const result = buildMetricSql({ metric, tables, aggregate: 'COUNT' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sql).toContain('COUNT(*) AS "count"');
  });

  it('groups by nothing when the metric has no mapped dimensions', () => {
    const result = buildMetricSql({
      metric: { name: 'm', facts: ['PurchaseOrder'], dimensions: [] },
      tables,
      measureColumn: 'totalAmount',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.groupBy).toBeNull();
    expect(result.sql).not.toContain('GROUP BY');
    // No dimension means no meaningful ORDER BY either.
    expect(result.sql).not.toContain('ORDER BY');
  });

  it('answers NO_BOUND_FACT when no fact class has a binding', () => {
    const result = buildMetricSql({
      metric: { name: 'm', facts: ['Ghost'], dimensions: [] },
      tables,
      measureColumn: 'totalAmount',
    });
    expect(result).toEqual({ ok: false, reason: 'NO_BOUND_FACT' });
  });

  it('answers NO_MEASURE for non-COUNT aggregates without a column', () => {
    const result = buildMetricSql({ metric, tables, aggregate: 'AVG' });
    expect(result).toEqual({ ok: false, reason: 'NO_MEASURE' });
  });

  it('answers NO_MAPPING when the measure column is not on the bound table', () => {
    const result = buildMetricSql({
      metric,
      tables: { PurchaseOrder: { ...tables.PurchaseOrder, mappings: { billno: 'billno' } } },
      measureColumn: 'totalAmount',
    });
    expect(result).toEqual({ ok: false, reason: 'NO_MAPPING' });
  });
});