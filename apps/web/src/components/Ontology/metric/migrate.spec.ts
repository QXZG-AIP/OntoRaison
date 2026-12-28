import { parseOntology } from '../model';
import { migrateLegacyMetrics, migrateTimeDimensions } from './migrate';

const LEGACY = `ontology: production-line
version: "1.0"
displayName: Line
classes:
  Line:
    displayName: 产线
    metrics:
      throughput:
        displayName: 产线产量
        description: 按工位汇总
        guidance: 按 PayPoint 汇总
        standards:
          attainmentGrade:
            displayName: 产量达成等级
            description: 达成率分档
            definition: |
              - < 90% 未达标
  Station:
    displayName: 工位
    metrics:
      throughput:
        displayName: 工位产量
        description: 工位好品数
        guidance: 工位好品数
`;

describe('migrateLegacyMetrics', () => {
  it('hoists class-level metrics and embedded standards to the top level', () => {
    const { source, report } = migrateLegacyMetrics(LEGACY);
    const model = parseOntology(source);

    expect(model.legacyMetrics).toEqual({ classMetrics: 0, embeddedStandards: 0 });
    expect(model.metrics.map((item) => item.name)).toEqual(['throughput']);
    expect(model.metrics[0].dimensions).toEqual(expect.arrayContaining(['Line', 'Station']));
    expect(model.metrics[0].facts).toEqual([]);
    expect(model.standards.map((item) => item.name)).toEqual(['attainmentGrade']);
    expect(model.metrics[0].judgedBy).toEqual(['attainmentGrade']);
    expect(report.needsFacts).toEqual(['throughput']);
    expect(source).not.toMatch(/\n    metrics:/);
  });
});

describe('migrateTimeDimensions', () => {
  const DOC = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\n      status: { type: string }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    dimensions: [Order, Order.orderDate, Order.status]\n';

  it('moves date refs into timeDimensions', () => {
    const { source, moved } = migrateTimeDimensions(DOC);
    expect(moved).toEqual([{ metric: 'sales', ref: 'Order.orderDate' }]);
    expect(source).toContain('timeDimensions: [ Order.orderDate ]');
    expect(source).toContain('dimensions: [ Order, Order.status ]');
  });

  it('is idempotent', () => {
    const once = migrateTimeDimensions(DOC).source;
    const twice = migrateTimeDimensions(once);
    expect(twice.moved).toEqual([]);
    expect(twice.source).toBe(once);
  });

  it('leaves qualified refs untouched', () => {
    const doc = DOC.replace('dimensions: [Order, Order.orderDate, Order.status]', 'dimensions: [Fin:Order.orderDate]');
    expect(migrateTimeDimensions(doc).moved).toEqual([]);
  });

  it('drops emptied dimensions key', () => {
    const doc = DOC.replace('dimensions: [Order, Order.orderDate, Order.status]', 'dimensions: [Order.orderDate]');
    const { source } = migrateTimeDimensions(doc);
    expect(source).not.toContain('dimensions:');
    expect(source).toContain('timeDimensions: [ Order.orderDate ]');
  });

  it('migrates base and composite uniformly', () => {
    const doc = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  base:\n    displayName: b\n    description: d\n    guidance: g\n    facts: [Order]\n    dimensions: [Order.orderDate]\n  derived:\n    displayName: d\n    description: d\n    guidance: g\n    facts: [Order]\n    derivedFrom: [base]\n    dimensions: [Order.orderDate]\n';
    const { moved } = migrateTimeDimensions(doc);
    expect(moved).toEqual([{ metric: 'base', ref: 'Order.orderDate' }, { metric: 'derived', ref: 'Order.orderDate' }]);
  });

  it('leaves inherited date prop (not direct)', () => {
    const doc = 'ontology: t\nversion: 1.0.0\nclasses:\n  Base:\n    properties:\n      orderDate: { type: date }\n  Order: {}\nrelationships:\n  isA: { from: Order, to: Base, cardinality: many-to-one }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    dimensions: [Order.orderDate]\n';
    expect(migrateTimeDimensions(doc).moved).toEqual([]);
  });
});
