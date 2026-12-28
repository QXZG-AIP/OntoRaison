import { parseOntology } from '../model';
import {
  declaredTimeDimensionReferences,
  metricsReferencingClass,
  metricsWithinClasses,
} from './refs';
import { metricIssues } from './validate';

describe('metricIssues', () => {
  it('flags leftover class-level metrics', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
    metrics:
      throughput:
        displayName: T
        description: T
        guidance: T
`),
    );
    expect(issues.some((issue) => issue.code === 'legacy')).toBe(true);
  });

  it('enforces R10, R53 and R58 on a top-level metric', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
metrics:
  Line:
    displayName: Collision
    description: Collision
    guidance: How
    facts: [Missing]
    judgedBy: [ghost]
`),
    );
    const codes = issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['nameConflict', 'factUndefined', 'standardUndefined']));
  });

  it('counts an individual name in the shared term namespace', () => {
    const issues = metricIssues(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
individuals:
  Line:
    type: Line
`),
    );
    expect(issues.some((issue) => issue.code === 'nameConflict')).toBe(true);
  });

  it('R61 flags non-time property in timeDimensions', () => {
    const model = parseOntology('ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      status: { type: string }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.status]\n');
    const issues = metricIssues(model).filter((i) => i.rule === 'R61');
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe('timeDimensionType');
  });

  it('R62 flags date property left in dimensions', () => {
    const model = parseOntology('ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    dimensions: [Order.orderDate]\n');
    const issues = metricIssues(model).filter((i) => i.rule === 'R62');
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe('dimensionTimeSeparation');
  });

  it('R56 flags time dimension outside base intersection', () => {
    const model = parseOntology('ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\n      shipDate: { type: datetime }\nmetrics:\n  base:\n    displayName: b\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n  derived:\n    displayName: d\n    description: d\n    guidance: g\n    facts: [Order]\n    derivedFrom: [base]\n    timeDimensions: [Order.shipDate]\n');
    const issues = metricIssues(model).filter((i) => i.code === 'timeDimensionsSubset');
    expect(issues).toHaveLength(1);
  });
});

describe('metric reference helpers', () => {
  const source = `ontology: t
version: 1.0.0
classes:
  Order:
    properties:
      orderDate: { type: date }
      paidAt: { type: datetime }
      status: { type: string }
  Customer:
    subclassOf: Order
    properties:
      joinedAt: { type: date }
metrics:
  sales:
    displayName: s
    description: d
    guidance: g
    facts: [Order]
    dimensions: [Customer]
    timeDimensions: [Order.orderDate]
`;

  it('declaredTimeDimensionReferences only lists date/datetime props', () => {
    const model = parseOntology(source);
    expect([...declaredTimeDimensionReferences(model)]).toEqual([
      'Order.orderDate',
      'Order.paidAt',
      'Customer.joinedAt',
    ]);
  });

  it('skips date/datetime properties reached only through inheritance', () => {
    const model = parseOntology(`ontology: t
version: 1.0.0
classes:
  Base:
    properties:
      occurredAt: { type: date }
  Child:
    subclassOf: Base
`);
    expect([...declaredTimeDimensionReferences(model)]).toEqual(['Base.occurredAt']);
  });

  it('counts timeDimensions when finding metrics that reference a class', () => {
    const model = parseOntology(source);
    expect(metricsReferencingClass(model, 'Order')).toEqual([
      { metric: model.metrics[0], role: 'fact' },
      { metric: model.metrics[0], role: 'dimension' },
    ]);
  });

  it('includes timeDimensions when finding metrics within classes', () => {
    const model = parseOntology(`ontology: t
version: 1.0.0
classes:
  Order:
    properties:
      orderDate: { type: date }
  Other:
    properties:
      label: { type: string }
metrics:
  sales:
    displayName: s
    description: d
    guidance: g
    facts: [Other]
    timeDimensions: [Order.orderDate]
`);
    expect(metricsWithinClasses(model, new Set(['Order']))).toHaveLength(1);
  });
});
