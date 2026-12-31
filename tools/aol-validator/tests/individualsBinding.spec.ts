/**
 * Binding value-map endpoints: schema, B34, B36, B37.
 *
 * Mirrors $PY/tests/test_individuals_b34_b37.py and test_individuals_b36.py.
 * Pair cases use validatePairContent. B36 dual-side / bridge cases continue
 * past SCHEMA the same way Python's bridge test does.
 */
import { describe, expect, it } from 'vitest';
import { validateContent, validatePairContent } from '../src/index.js';
import { parseBindingContent } from '../src/bindingParser.js';
import { assertHasError, assertNoError } from './helpers.js';

const ONTO = `
ontology: test.vm
version: 1.0.0
classes:
  PurchaseOrder:
    properties:
      billno: { type: string }
  OrderStatus: {}
relationships:
  hasStatus: { from: PurchaseOrder, to: OrderStatus }
individuals:
  Approved:
    type: OrderStatus
`;

const ONTO_NO_INDIVIDUAL = `
ontology: test.vm
version: 1.0.0
classes:
  PurchaseOrder:
    properties:
      billno: { type: string }
  OrderStatus: {}
relationships:
  hasStatus: { from: PurchaseOrder, to: OrderStatus }
`;

function binding(opts: {
  mapValue?: string;
  poKeys?: string;
  targetKeys?: string[];
  targetJoin?: string[];
  sourceJoin?: string;
  extraClassBindings?: string;
  tablePrimary?: string;
  sourceToValueMap?: boolean;
  bothValueMaps?: boolean;
  fromValueMap?: boolean;
} = {}): string {
  const mapValue = opts.mapValue ?? 'Approved';
  const poKeys = opts.poKeys ?? '[billno]';
  const targetKeys = opts.targetKeys ?? ['status'];
  const sourceJoin = opts.sourceJoin ?? 'status';
  const tablePrimary = opts.tablePrimary ?? '[billno]';
  const extra = opts.extraClassBindings ?? '';
  let sourceBlock =
    `    source:\n      class: PurchaseOrder\n      datasource: erp.tables.purchase_orders\n` +
    `      keys: [billno]\n      joinOn: [${sourceJoin}]\n`;
  let targetBlock =
    `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
    `      keys: [${targetKeys.join(', ')}]\n` +
    (opts.targetJoin ? `      joinOn: [${opts.targetJoin.join(', ')}]\n` : '') +
    `      toValueMap:\n        approved: ${mapValue}\n`;
  if (opts.sourceToValueMap) {
    sourceBlock += `      toValueMap:\n        approved: ${mapValue}\n`;
    targetBlock =
      `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [status]\n`;
  }
  if (opts.fromValueMap) {
    sourceBlock =
      `    source:\n      class: PurchaseOrder\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [status]\n      fromValueMap:\n        open: ${mapValue}\n`;
    targetBlock =
      `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [billno]\n      joinOn: [status]\n`;
  }
  if (opts.bothValueMaps) {
    sourceBlock =
      `    source:\n      class: PurchaseOrder\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [status]\n      joinOn: [status]\n` +
      `      fromValueMap:\n        open: Approved\n`;
    targetBlock =
      `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [status]\n      joinOn: [status]\n` +
      `      toValueMap:\n        approved: Approved\n`;
  }
  return (
    `binding: test.vm.pg\nboundOntology: test.vm\nboundOntologyVersion: 1.0.0\n` +
    `datasources:\n  erp:\n    type: rdbms\n    connection: w\n` +
    `    tables:\n      purchase_orders:\n        keys:\n          primary: ${tablePrimary}\n` +
    `classBindings:\n${extra}  PurchaseOrder:\n    source: erp.tables.purchase_orders\n` +
    `    keys:\n      primary: ${poKeys}\n    mappings:\n      billno: billno\n` +
    `relationshipBindings:\n  hasStatus:\n` +
    sourceBlock +
    targetBlock
  );
}

function pair(bindingText: string, onto = ONTO) {
  return validatePairContent(onto, bindingText, {
    ontologyPath: 'test.vm.aol.yaml',
    bindingPath: 'test.vm.pg.aol.binding.yaml',
  });
}

describe('value-map schema', () => {
  it('accepts target toValueMap',
    () => {
      const report = pair(binding());
      assertNoError(report, 'SCHEMA');
      expect(report.errorCount).toBe(0);
    },
  );

  it('rejects source toValueMap', () => {
    assertHasError(pair(binding({ sourceToValueMap: true })), 'SCHEMA');
  });

  it('rejects both value-map sides', () => {
    // Spec schema only forbids the wrong-direction map; B36 rejects both sides.
    assertHasError(pair(binding({ bothValueMaps: true })), 'B36');
  });

  it('rejects a value-map endpoint that declares joinOn', () => {
    const report = pair(binding({ targetJoin: ['status'] }));
    expect(report.errorCount).toBeGreaterThan(0);
  });
});

describe('B34 value-map individuals', () => {
  it('accepts a mapped declared individual', () => {
    assertNoError(pair(binding()), 'B34');
  });

  it('errors when the mapped value is not an individual of the endpoint class', () => {
    assertHasError(pair(binding({ mapValue: 'NotAnIndividual' })), 'B34');
  });

  it('errors when a leftover valueMap still names a deleted individual', () => {
    assertHasError(pair(binding(), ONTO_NO_INDIVIDUAL), 'B34');
  });
});

describe('B36 value-map endpoint structure', () => {
  it('accepts single-column keys equal to opposite joinOn', () => {
    assertNoError(pair(binding()), 'B36');
  });

  it('errors when keys are not a single column', () => {
    assertHasError(pair(binding({ targetKeys: ['status', 'extra'] })), 'B36');
  });

  it('errors when keys do not equal opposite joinOn', () => {
    assertHasError(pair(binding({ targetKeys: ['other'] })), 'B36');
  });

  it('errors when the value-map endpoint declares joinOn', () => {
    assertHasError(pair(binding({ targetJoin: ['status'] })), 'B36');
  });

  it('errors when a bridge is combined with a value-map endpoint', () => {
    const text =
      `binding: test.vm.pg\nboundOntology: test.vm\nboundOntologyVersion: 1.0.0\n` +
      `datasources:\n  erp:\n    type: rdbms\n    connection: w\n` +
      `    tables:\n      purchase_orders:\n        keys:\n          primary: [billno]\n` +
      `classBindings:\n  PurchaseOrder:\n    source: erp.tables.purchase_orders\n` +
      `    keys:\n      primary: [billno]\n    mappings:\n      billno: billno\n` +
      `relationshipBindings:\n  hasStatus:\n` +
      `    source:\n      class: PurchaseOrder\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [billno]\n` +
      `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
      `      keys: [status]\n      toValueMap:\n        approved: Approved\n` +
      `    bridge:\n      datasource: erp.tables.purchase_orders\n` +
      `      sourceJoinOn: [billno]\n      targetJoinOn: [status]\n`;
    const report = validateContent(text, {
      filePath: 'test.vm.pg.aol.binding.yaml',
      continueOnSchemaErrors: true,
    });
    const findings = report.allFindings.filter((f) => f.ruleId === 'B36');
    expect(
      findings.some((f) => f.message.includes('combines bridge with a value-map endpoint')),
      report.formatText(),
    ).toBe(true);
  });

  it('errors when both sides declare a value map', () => {
    const report = validateContent(binding({ bothValueMaps: true }), {
      filePath: 'test.vm.pg.aol.binding.yaml',
      continueOnSchemaErrors: true,
    });
    const findings = report.allFindings.filter((f) => f.ruleId === 'B36');
    expect(
      findings.some((f) => f.message.includes('at most one value-map side')),
      report.formatText(),
    ).toBe(true);
  });
});

describe('B37 composite primary key', () => {
  it('errors when the individual class binding has a composite primary key', () => {
    const extra =
      `  OrderStatus:\n    source: erp.tables.purchase_orders\n` +
      `    keys:\n      primary: [status, org]\n    mappings:\n      status: status\n`;
    assertHasError(pair(binding({ extraClassBindings: extra })), 'B37');
  });

  it('errors when the resource-level primary key is composite', () => {
    const extra =
      `  OrderStatus:\n    source: erp.tables.purchase_orders\n` +
      `    mappings:\n      status: status\n`;
    assertHasError(
      pair(binding({ extraClassBindings: extra, tablePrimary: '[billno, status]' })),
      'B37',
    );
  });
});

describe('B22 value-map skip', () => {
  it('does not check a value-map endpoint keys against its placeholder resource', () => {
    // Target points at a separate resource whose columns lack the mapped
    // column: without the value-map skip B22 would warn on the target keys.
    const text = binding()
      .replace(
        '      purchase_orders:\n        keys:\n          primary: [billno]\n',
        '      purchase_orders:\n        keys:\n          primary: [billno]\n        columns:\n          billno: { type: string }\n          status: { type: string }\n      status_lut:\n        columns:\n          code: { type: string }\n',
      )
      .replace(
        '    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n',
        '    target:\n      class: OrderStatus\n      datasource: erp.tables.status_lut\n',
      );
    assertNoError(pair(text), 'B22');
  });
});

describe('value-map parser', () => {
  it('omits toValueMap/fromValueMap when absent and parses them when present', () => {
    const absent = parseBindingContent(
      `binding: test.vm.pg\nboundOntology: test.vm\nboundOntologyVersion: 1.0.0\n` +
        `datasources:\n  erp:\n    type: rdbms\n    connection: w\n` +
        `    tables:\n      purchase_orders: {}\n` +
        `classBindings:\n  PurchaseOrder:\n    source: erp.tables.purchase_orders\n` +
        `relationshipBindings:\n  hasStatus:\n` +
        `    source:\n      class: PurchaseOrder\n      datasource: erp.tables.purchase_orders\n` +
        `      keys: [billno]\n      joinOn: [status]\n` +
        `    target:\n      class: OrderStatus\n      datasource: erp.tables.purchase_orders\n` +
        `      keys: [id]\n`,
      'absent.aol.binding.yaml',
    );
    expect(absent.relationshipBindings.hasStatus.target?.toValueMap).toBeUndefined();
    expect(absent.relationshipBindings.hasStatus.source?.fromValueMap).toBeUndefined();

    const present = parseBindingContent(binding(), 'present.aol.binding.yaml');
    expect(present.relationshipBindings.hasStatus.target?.toValueMap).toEqual({
      approved: 'Approved',
    });
  });
});
