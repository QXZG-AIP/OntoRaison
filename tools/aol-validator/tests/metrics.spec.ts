/**
 * Tests for top-level metrics schema and parsing.
 *
 * Port of $PY/tests/test_metrics.py.
 *
 * Engine note (M6/M13): the Python original drives the bundled ontology JSON
 * Schema through jsonschema's Draft202012Validator; this port uses the
 * bundled-schema SchemaValidator (ajv) over the same documents — only error
 * presence/absence is asserted, never message text. `tmp_path` +
 * `load_aol_file`/`validate` become `parseAolContent`/`validateContent`
 * (M8 memory API).
 */
import { describe, expect, it } from 'vitest';
import { validateContent } from '../src/index.js';
import { parseAolContent } from '../src/parser.js';
import { SchemaValidator } from '../src/schemaValidator.js';

const validator = new SchemaValidator(); // bundled aol.schema.json

const BASE_METRIC: Record<string, unknown> = {
  displayName: '销量',
  description: '已支付订单明细件数，扣除退款件数',
  guidance: '# 销量计算指南\n',
  facts: ['OrderItem'],
};

function docWithMetric(metric: Record<string, unknown>): Record<string, unknown> {
  // _doc
  return { ontology: 'test.metrics', metrics: { salesQuantity: metric } };
}

// ── Schema acceptance ───────────────────────────────────────────────────────

describe('metrics schema — acceptance', () => {
  it('accepts a minimal metric', () => {
    // test_schema_accepts_minimal_metric
    expect(validator.validate(docWithMetric(BASE_METRIC), '<inline>')).toEqual([]);
  });

  it('accepts a full metric', () => {
    // test_schema_accepts_full_metric
    const metric = {
      ...BASE_METRIC,
      facts: ['OrderItem', 'Sales:Refund'],
      dimensions: ['Product', 'Order.orderDate', 'Geo:Region', 'Geo:Region.city'],
      timeDimensions: ['Order.orderDate', 'Sales:Order.paidAt'],
      derivedFrom: ['salesAmount', 'Fin:cost'],
    };
    expect(validator.validate(docWithMetric(metric), '<inline>')).toEqual([]);
  });

  it('accepts judgedBy on a metric', () => {
    // test_schema_accepts_judged_by_on_metric
    const doc = docWithMetric({ ...BASE_METRIC, judgedBy: ['gradeLevel'] });
    expect(validator.validate(doc, '<inline>')).toEqual([]);
  });
});

// ── Schema rejection ────────────────────────────────────────────────────────

describe('metrics schema — rejection', () => {
  it.each(['displayName', 'description', 'guidance', 'facts'] as const)(
    'rejects a metric missing %s',
    (missing) => {
      // test_schema_rejects_missing_required
      const metric = Object.fromEntries(
        Object.entries(BASE_METRIC).filter(([k]) => k !== missing),
      );
      expect(validator.validate(docWithMetric(metric), '<inline>').length).toBeGreaterThan(0);
    },
  );

  it('rejects an empty displayName', () => {
    // test_schema_rejects_empty_display_name
    const findings = validator.validate(
      docWithMetric({ ...BASE_METRIC, displayName: '' }),
      '<inline>',
    );
    expect(findings.length).toBeGreaterThan(0);
  });

  it('rejects empty facts', () => {
    // test_schema_rejects_empty_facts
    const findings = validator.validate(docWithMetric({ ...BASE_METRIC, facts: [] }), '<inline>');
    expect(findings.length).toBeGreaterThan(0);
  });

  it.each(['facts', 'dimensions', 'derivedFrom'] as const)(
    'rejects duplicate items in %s',
    (field) => {
      // test_schema_rejects_duplicate_items
      const metric = { ...BASE_METRIC, [field]: ['Product', 'Product'] };
      expect(validator.validate(docWithMetric(metric), '<inline>').length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['facts', 'Order.orderDate'], // facts 只能引用类
    ['derivedFrom', 'a.b'], // derivedFrom 只能引用指标
    ['dimensions', 'Order.a.b'], // 只允许一层属性
    ['dimensions', 'Order.'],
    ['dimensions', '.orderDate'],
    ['timeDimensions', 'Order'], // 裸类必须带 .prop
    ['timeDimensions', 'Order.a.b'], // 只允许一层属性
    ['timeDimensions', 'Order.'],
    ['timeDimensions', '.orderDate'],
  ] as const)('rejects the bad reference %s: %s', (field, value) => {
    // test_schema_rejects_bad_reference
    const metric = { ...BASE_METRIC, [field]: [value] };
    expect(validator.validate(docWithMetric(metric), '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects an illegal metric name', () => {
    // test_schema_rejects_illegal_metric_name
    const doc = { ontology: 'test.metrics', metrics: { string: BASE_METRIC } };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });

  it('rejects class-level metrics', () => {
    // test_schema_rejects_class_level_metrics
    const doc = {
      ontology: 'test.metrics',
      classes: { Line: { metrics: { throughput: BASE_METRIC } } },
    };
    expect(validator.validate(doc, '<inline>').length).toBeGreaterThan(0);
  });
});

// ── Parsing ─────────────────────────────────────────────────────────────────

describe('metrics parsing', () => {
  const PARSING_YAML = `
ontology: test.parsing
classes:
  OrderItem: {}
  Product: {}
  Order:
    properties:
      orderDate: { type: date }
metrics:
  salesQuantity:
    displayName: 销量
    description: 已支付订单明细件数
    facts: [OrderItem]
    dimensions: [Product]
    timeDimensions: [Order.orderDate]
    guidance: |
      # 销量计算指南
  doubled:
    displayName: 双倍销量
    description: 演示 derivedFrom
    facts: [OrderItem]
    derivedFrom: [salesQuantity]
    guidance: x
`;

  it('parses top-level metrics end-to-end', () => {
    // test_validator_parses_top_level_metrics
    expect(validateContent(PARSING_YAML, { filePath: 'test.aol.yaml' }).errorCount).toBe(0);

    const doc = parseAolContent(PARSING_YAML, 'test.aol.yaml');
    expect(Object.keys(doc.metrics)).toEqual(['salesQuantity', 'doubled']);
    const m = doc.metrics['salesQuantity'];
    expect(m.name).toBe('salesQuantity');
    expect(m.displayName).toBe('销量');
    expect(m.facts).toEqual(['OrderItem']);
    expect(m.dimensions).toEqual(['Product']);
    expect(m.timeDimensions).toEqual(['Order.orderDate']);
    expect(m.derivedFrom).toEqual([]);
    expect(m.guidance).toContain('# 销量计算指南');
    expect(m.location).toBeDefined();
    expect(doc.metrics['doubled'].derivedFrom).toEqual(['salesQuantity']);
    // Python: not hasattr(doc.classes["OrderItem"], "metrics")
    expect('metrics' in doc.classes['OrderItem']).toBe(false);
  });

  it('gives a document without metrics an empty map', () => {
    // test_document_without_metrics_has_empty_map
    const doc = parseAolContent('ontology: test.empty\n', 'empty.aol.yaml');
    expect(Object.keys(doc.metrics)).toEqual([]);
  });
});
