/**
 * Semantic rules for top-level metrics: R10 extension and R53–R58, R61–R62.
 *
 * Port of $PY/tests/test_metric_rules.py.
 *
 * `tmp_path` + `validate(str(path))` becomes `validateContent(content,
 * { filePath: 'm.aol.yaml' })` — the TS in-memory twin of the file path
 * (M8 memory API). Finding context keys stay snake-case-free here (Python
 * uses `metric`/`ref`/`field`/`cycle`), so assertions carry over verbatim.
 */
import { describe, expect, it } from 'vitest';
import type { ValidationReport } from '../src/report.js';
import { validateContent } from '../src/index.js';

const HEADER = `
ontology: test.metric.rules
imports:
  - { module: qxzg.fin, alias: Fin }
classes:
  OrderItem: {}
  Refund: {}
  ProductCost: {}
  Product:
    properties:
      name: { type: string }
  Platform: {}
  Order:
    properties:
      orderDate: { type: date }
      shipDate: { type: datetime }
relationships:
  placedOn: { from: Order, to: Platform }
metrics:
`;

function run(metricsYaml: string): ValidationReport {
  // _run: HEADER already ends with `metrics:` and `_metric` already indents
  // names under it — no dedent, which would hoist each metric to the root.
  return validateContent(HEADER + metricsYaml, { filePath: 'm.aol.yaml' });
}

function ids(report: ValidationReport, ruleId: string) {
  return report.allFindings.filter((f) => f.ruleId === ruleId);
}

function metric(
  name: string,
  facts: string[],
  dims?: string[],
  derived?: string[],
  timeDims?: string[],
): string {
  const lines = [
    `  ${name}:`,
    `    displayName: ${name}`,
    '    description: d',
    '    guidance: g',
    `    facts: [${facts.join(', ')}]`,
  ];
  if (dims !== undefined) {
    lines.push(`    dimensions: [${dims.join(', ')}]`);
  }
  if (derived !== undefined) {
    lines.push(`    derivedFrom: [${derived.join(', ')}]`);
  }
  if (timeDims !== undefined) {
    lines.push(`    timeDimensions: [${timeDims.join(', ')}]`);
  }
  return lines.join('\n') + '\n';
}

const HEADER_WITH_STANDARDS = `
ontology: test.metric.rules
imports:
  - { module: qxzg.hr, alias: hr }
classes:
  Exam: {}
relationships:
  placedOn: { from: Exam, to: Exam }
standards:
  gradeLevel:
    displayName: 成绩等级
    description: 按百分制阈值划分的等级评判标准
    definition: |
      - 0 ≤ 分数 < 60 → 不及格
metrics:
`;

function runWithStandards(metricsYaml: string): ValidationReport {
  return validateContent(HEADER_WITH_STANDARDS + metricsYaml, { filePath: 's.aol.yaml' });
}

function metricJudgedBy(name: string, judgedBy: string[]): string {
  return (
    `  ${name}:\n` +
    `    displayName: ${name}\n` +
    '    description: d\n' +
    '    guidance: g\n' +
    '    facts: [Exam]\n' +
    `    judgedBy: [${judgedBy.join(', ')}]\n`
  );
}

// ── R53 ─────────────────────────────────────────────────────────────────────

describe('R53 — metric facts', () => {
  it('accepts declared and qualified references', () => {
    // test_r53_ok
    const report = run(metric('sales', ['OrderItem', 'Fin:Ledger']));
    expect(ids(report, 'R53')).toEqual([]);
  });

  it('flags an undeclared fact', () => {
    // test_r53_undeclared_fact
    const report = run(metric('sales', ['OrderLine']));
    const found = ids(report, 'R53');
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe('error');
    expect(found[0].message).toContain('OrderLine');
  });
});

// ── R54 ─────────────────────────────────────────────────────────────────────

describe('R54 — metric dimensions', () => {
  it('accepts classes, Class.prop and qualified refs', () => {
    // test_r54_ok
    const report = run(
      metric('sales', ['OrderItem'], ['Product', 'Fin:Region.city'], undefined, ['Order.orderDate']),
    );
    expect(ids(report, 'R54')).toEqual([]);
  });

  it('flags an undeclared dimension class', () => {
    // test_r54_undeclared_class
    const report = run(metric('sales', ['OrderItem'], ['Region']));
    expect(ids(report, 'R54')).toHaveLength(1);
  });

  it('flags an undeclared dimension property', () => {
    // test_r54_undeclared_property
    const report = run(metric('sales', ['OrderItem'], ['Order.channel']));
    const found = ids(report, 'R54');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('channel');
  });

  it('treats a relationship name as not a property', () => {
    // test_r54_relationship_name_is_not_a_property
    const report = run(metric('sales', ['OrderItem'], ['Order.placedOn']));
    expect(ids(report, 'R54')).toHaveLength(1);
  });
});

// ── R55 ─────────────────────────────────────────────────────────────────────

describe('R55 — metric derivedFrom', () => {
  it('accepts declared and qualified bases', () => {
    // test_r55_ok
    const report = run(
      metric('amount', ['OrderItem']) +
        metric('profit', ['OrderItem'], undefined, ['amount', 'Fin:cost']),
    );
    expect(ids(report, 'R55')).toEqual([]);
  });

  it('flags an undeclared base metric', () => {
    // test_r55_undeclared_metric
    const report = run(metric('profit', ['OrderItem'], undefined, ['amount']));
    const found = ids(report, 'R55');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('amount');
  });

  it('flags a self reference', () => {
    // test_r55_self_reference
    const report = run(metric('profit', ['OrderItem'], undefined, ['profit']));
    const found = ids(report, 'R55');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('itself');
  });

  it('reports an indirect cycle once on the first metric', () => {
    // test_r55_indirect_cycle_reported_once_on_first_metric
    const report = run(
      metric('a', ['OrderItem'], undefined, ['b']) +
        metric('b', ['OrderItem'], undefined, ['c']) +
        metric('c', ['OrderItem'], undefined, ['a']),
    );
    const found = ids(report, 'R55');
    expect(found).toHaveLength(1);
    expect(found[0].context['metric']).toBe('a');
    expect(found[0].context['cycle']).toEqual(['a', 'b', 'c', 'a']);
  });
});

// ── R56 ─────────────────────────────────────────────────────────────────────

describe('R56 — derived metric dimensions', () => {
  it('accepts a subset of the base intersection', () => {
    // test_r56_ok_subset_of_intersection
    const report = run(
      metric('amount', ['OrderItem'], ['Product', 'Platform'], undefined, ['Order.orderDate']) +
        metric('cost', ['ProductCost'], ['Product', 'Platform']) +
        metric('margin', ['OrderItem', 'ProductCost'], ['Product'], ['amount', 'cost']),
    );
    expect(ids(report, 'R56')).toEqual([]);
  });

  it('flags a dimension outside the intersection', () => {
    // test_r56_dimension_outside_intersection
    const report = run(
      metric('amount', ['OrderItem'], ['Product'], undefined, ['Order.orderDate']) +
        metric('cost', ['ProductCost'], ['Product']) +
        metric(
          'margin',
          ['OrderItem', 'ProductCost'],
          ['Product'],
          ['amount', 'cost'],
          ['Order.orderDate'],
        ),
    );
    const found = ids(report, 'R56');
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe('error');
    expect(found[0].message).toContain('Order.orderDate');
  });

  it('is skipped when a base is external', () => {
    // test_r56_skipped_when_base_is_external
    const report = run(
      metric('amount', ['OrderItem'], ['Product']) +
        metric('margin', ['OrderItem'], ['Platform'], ['amount', 'Fin:cost']),
    );
    expect(ids(report, 'R56')).toEqual([]);
  });
});

describe('R56 — derived timeDimensions intersection', () => {
  it('flags time dimension not shared by bases', () => {
    const yaml =
      metric('base', ['Order'], undefined, undefined, ['Order.orderDate']) +
      metric('derived', ['Order'], undefined, ['base'], ['Order.shipDate']);
    const found = ids(run(yaml), 'R56');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Metric 'derived' time dimension 'Order.shipDate' is not supported by all base metrics ['base'].",
    );
    expect(found[0].context).toEqual({
      metric: 'derived',
      ref: 'Order.shipDate',
      field: 'timeDimensions',
      allowed: ['Order.orderDate'],
    });
  });

  it('skips when a base is qualified', () => {
    const yaml =
      metric('base', ['Order'], undefined, undefined, ['Order.orderDate']) +
      metric('derived', ['Order'], undefined, ['base', 'Fin:other'], ['Order.shipDate']);
    expect(ids(run(yaml), 'R56')).toEqual([]);
  });
});

// ── R57 ─────────────────────────────────────────────────────────────────────

describe('R57 — derived metric facts', () => {
  it('accepts facts covering the base union', () => {
    // test_r57_ok
    const report = run(
      metric('amount', ['OrderItem', 'Refund']) +
        metric('margin', ['OrderItem', 'Refund', 'ProductCost'], undefined, ['amount']),
    );
    expect(ids(report, 'R57')).toEqual([]);
  });

  it('warns when base facts are missing', () => {
    // test_r57_missing_base_facts_is_warning
    const report = run(
      metric('amount', ['OrderItem', 'Refund']) +
        metric('margin', ['OrderItem'], undefined, ['amount']),
    );
    const found = ids(report, 'R57');
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe('warning');
    expect(found[0].message).toContain('Refund');
    expect(report.errorCount).toBe(0);
  });

  it('is skipped when the base is external', () => {
    // test_r57_skipped_when_base_is_external
    const report = run(metric('margin', ['OrderItem'], undefined, ['Fin:cost']));
    expect(ids(report, 'R57')).toEqual([]);
  });
});

// ── R10 metric extension ────────────────────────────────────────────────────

describe('R10 — metrics in the shared namespace', () => {
  it('flags a metric sharing a class name', () => {
    // test_r10_metric_and_class_same_name
    const report = run(metric('Product', ['OrderItem']));
    const found = ids(report, 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('metric');
  });

  it('flags a metric sharing a relationship name', () => {
    // test_r10_metric_and_relationship_same_name
    const report = run(metric('placedOn', ['OrderItem']));
    expect(ids(report, 'R10')).toHaveLength(1);
  });
});

// ── R58 ─────────────────────────────────────────────────────────────────────

describe('R58 — metric judgedBy', () => {
  it('accepts a declared standard', () => {
    // test_r58_ok
    const report = runWithStandards(metricJudgedBy('examScore', ['gradeLevel']));
    expect(ids(report, 'R58')).toEqual([]);
  });

  it('flags a typo reference with the full context', () => {
    // test_r58_undeclared_standard — Review Focus 2：拼写错误必须报 error，不能静默通过。
    const report = runWithStandards(metricJudgedBy('examScore', ['gradeLevl']));
    const found = ids(report, 'R58');
    expect(found).toHaveLength(1);
    expect(found[0].context).toEqual({ metric: 'examScore', ref: 'gradeLevl', field: 'judgedBy' });
  });

  it('skips qualified references', () => {
    // test_r58_skips_qualified — Review Focus 3：hr:baselineGrade 不校验存在性。
    const report = runWithStandards(
      metricJudgedBy('examScore', ['gradeLevel', 'hr:baselineGrade']),
    );
    expect(ids(report, 'R58')).toEqual([]);
  });

  it('accepts an empty judgedBy list', () => {
    // test_r58_empty_list_ok
    const report = runWithStandards(metricJudgedBy('examScore', []));
    expect(ids(report, 'R58')).toEqual([]);
  });

  it('accepts an orphan standard', () => {
    // test_r58_orphan_standard_ok — Review Focus 4：没有指标引用的标准合法。
    const report = runWithStandards(metric('examScore', ['Exam']));
    expect(ids(report, 'R58')).toEqual([]);
    expect(report.errorCount).toBe(0);
  });
});

// ── R61 ─────────────────────────────────────────────────────────────────────

describe('R61 — metric timeDimensions', () => {
  it('accepts multiple date/datetime axes and qualified refs', () => {
    const report = run(
      metric('sales', ['Order'], undefined, undefined, [
        'Order.orderDate',
        'Order.shipDate',
        'Fin:Order.shipDate',
      ]),
    );
    expect(ids(report, 'R61')).toEqual([]);
  });

  it('flags undeclared class', () => {
    const report = run(metric('sales', ['Order'], undefined, undefined, ['Missing.orderDate']));
    const found = ids(report, 'R61');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Metric 'sales' time dimension 'Missing.orderDate' does not reference a declared class.",
    );
    expect(found[0].context).toEqual({
      metric: 'sales',
      ref: 'Missing.orderDate',
      field: 'timeDimensions',
    });
  });

  it('flags non-data property', () => {
    const report = run(metric('sales', ['Order'], undefined, undefined, ['Order.placedOn']));
    expect(ids(report, 'R61')[0].message).toBe(
      "Metric 'sales' time dimension 'Order.placedOn': 'placedOn' is not a data property of class 'Order'.",
    );
  });

  it('flags non-time type', () => {
    const report = run(metric('sales', ['Order'], undefined, undefined, ['Product.name']));
    expect(ids(report, 'R61')[0].message).toContain('is not a date/datetime data property');
  });

  it('does not resolve inherited properties (direct only)', () => {
    // Order 继承 Base 的 orderDate(date)，但 Order 直接声明里没有 → R61 报 not a data property
    const header = HEADER.replace(
      '  Order:\n    properties:\n      orderDate: { type: date }\n      shipDate: { type: datetime }',
      '  Base:\n    properties:\n      orderDate: { type: date }\n  Order: {}',
    );
    const yaml = metric('sales', ['Order'], undefined, undefined, ['Order.orderDate']);
    const report = validateContent(header + yaml, { filePath: 'm.aol.yaml' });
    expect(ids(report, 'R61')[0].message).toContain('is not a data property of class');
  });
});

// ── R62 ─────────────────────────────────────────────────────────────────────

describe('R62 — dimensions time separation', () => {
  it('flags date property left in dimensions', () => {
    const report = run(metric('sales', ['Order'], ['Order.orderDate']));
    const found = ids(report, 'R62');
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "Metric 'sales' dimension 'Order.orderDate' is a date/datetime data property; move it to timeDimensions.",
    );
    expect(found[0].context).toEqual({
      metric: 'sales',
      ref: 'Order.orderDate',
      field: 'dimensions',
    });
  });

  it('skips qualified refs', () => {
    const report = run(metric('sales', ['Order'], ['Fin:Order.orderDate']));
    expect(ids(report, 'R62')).toEqual([]);
  });

  it('leaves existence problems to R54', () => {
    const report = run(metric('sales', ['Order'], ['Missing.orderDate']));
    expect(ids(report, 'R62')).toEqual([]);
    expect(ids(report, 'R54')).toHaveLength(1);
  });
});

// ── R10：标准名加入四方唯一 ──────────────────────────────────────────────────

describe('R10 — standards in the shared namespace', () => {
  it('flags a standard colliding with a metric', () => {
    // test_r10_standard_collides_with_metric — Review Focus 5。
    const yamlContent = `
ontology: test.r10.standards
classes:
  Exam: {}
standards:
  examScore:
    displayName: 成绩等级
    description: d
    definition: |
      - x
metrics:
  examScore:
    displayName: 考试成绩
    description: d
    guidance: g
    facts: [Exam]
`;
    const found = ids(validateContent(yamlContent, { filePath: 'r10.aol.yaml' }), 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].context['sections']).toEqual(['metrics', 'standards']);
  });

  it('flags a standard colliding with a class', () => {
    // test_r10_standard_collides_with_class
    const yamlContent = `
ontology: test.r10.standards.class
classes:
  Exam: {}
standards:
  Exam:
    displayName: 成绩等级
    description: d
    definition: |
      - x
`;
    const found = ids(validateContent(yamlContent, { filePath: 'r10c.aol.yaml' }), 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].context['sections']).toEqual(['classes', 'standards']);
  });

  it('flags a standard colliding with a relationship', () => {
    // test_r10_standard_collides_with_relationship
    const yamlContent = `
ontology: test.r10.standards.relationship
classes:
  Exam: {}
relationships:
  placedOn: { from: Exam, to: Exam }
standards:
  placedOn:
    displayName: 放置等级
    description: d
    definition: |
      - x
`;
    const found = ids(validateContent(yamlContent, { filePath: 'r10r.aol.yaml' }), 'R10');
    expect(found).toHaveLength(1);
    expect(found[0].context['sections']).toEqual(['relationships', 'standards']);
  });
});
