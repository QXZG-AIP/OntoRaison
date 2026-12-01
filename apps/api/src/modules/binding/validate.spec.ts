import { describe, expect, it } from 'vitest';
import yaml from 'js-yaml';
import {
  BINDING_CONTENT_MAX_BYTES,
  expandEmptyRelationshipJoinColumns,
  parseAndValidateBindingContent,
} from './validate';

it('expands empty relationship joins from endpoint keys in order, preserving explicit joins', () => {
  const content = `relationshipBindings:
  HasProduct:
    source: { keys: [row_id], joinOn: [product_id] }
    target: { keys: [tenant_id, product_id], joinOn: [] }
  HasSite:
    source: { keys: [site_code], joinOn: [] }
    target: { keys: [site_code], joinOn: [site_code] }
  Incomplete:
    source: { keys: [], joinOn: [] }
    target: { keys: [site_code] }
`;
  const expanded = expandEmptyRelationshipJoinColumns(content);
  expect(yaml.load(expanded)).toEqual({ relationshipBindings: {
    HasProduct: {
      source: { keys: ['row_id'], joinOn: ['product_id'] },
      target: { keys: ['tenant_id', 'product_id'], joinOn: ['tenant_id', 'product_id'] },
    },
    HasSite: {
      source: { keys: ['site_code'], joinOn: ['site_code'] },
      target: { keys: ['site_code'], joinOn: ['site_code'] },
    },
    Incomplete: {
      source: { keys: [], joinOn: [] },
      target: { keys: ['site_code'] },
    },
  } });
  expect(expandEmptyRelationshipJoinColumns(expanded)).toBe(expanded);
});

/**
 * Inline fixtures (ledger T12 ruling: no cross-package fixture reads). The
 * pair mirrors the erp example shape at the smallest size that passes all
 * B1–B27 rules in pair mode.
 */
const ONTOLOGY_CONTENT = `ontology: erp
displayName: ERP 采购
version: 1.0.0
description: probe
classes:
  PurchaseOrder:
    displayName: 采购订单
    properties:
      billno:
        type: string
        required: true
      orgName:
        type: string
`;

const VALID_BINDING = `binding: erp.pg
boundOntology: erp
boundOntologyVersion: 1.0.0
description: ERP PostgreSQL binding
datasources:
  erp:
    type: rdbms
    connection: erp_prod
    tables:
      purchase_orders:
        keys:
          primary: [billno]
        columns:
          billno:
            type: string
          org_name:
            type: string
classBindings:
  PurchaseOrder:
    source: erp.tables.purchase_orders
    keys:
      primary: [billno]
    mappings:
      billno: billno
`;

describe('binding validate', () => {
  it('accepts a valid binding paired with its ontology', () => {
    const result = parseAndValidateBindingContent(VALID_BINDING, 'erp', ONTOLOGY_CONTENT);
    expect(result.issues).toEqual([]);
    expect(result.errorCount).toBe(0);
    expect(result.metadata).toEqual({
      bindingKey: 'erp.pg',
      boundOntology: 'erp',
      boundOntologyVersion: '1.0.0',
      description: 'ERP PostgreSQL binding',
    });
    expect(result.issues.some((issue) => issue.includes('cross-document binding checks'))).toBe(
      false,
    );
  });

  it('reports B2 for a classBindings key missing from the bound ontology', () => {
    const content = `${VALID_BINDING}  Ghost:
    source: erp.tables.purchase_orders
    keys:
      primary: [billno]
    mappings:
      billno: billno
`;
    const result = parseAndValidateBindingContent(content, 'erp', ONTOLOGY_CONTENT);
    expect(result.errorCount).toBeGreaterThan(0);
    expect(
      result.issues.some(
        (issue) =>
          issue.includes("Class 'Ghost' in classBindings is not defined in ontology 'erp'.") &&
          /\(line \d+\)/.test(issue),
      ),
    ).toBe(true);
  });

  it('passes a warning-only binding (B7) with the warning surfaced', () => {
    // orgName becomes required but stays unmapped → B7 warning, no errors.
    const ontoWithRequired = ONTOLOGY_CONTENT.replace(
      '      orgName:\n        type: string',
      '      orgName:\n        type: string\n        required: true',
    );
    const result = parseAndValidateBindingContent(VALID_BINDING, 'erp', ontoWithRequired);
    expect(result.errorCount).toBe(0);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(
      result.issues.some((issue) =>
        issue.includes("Required data property 'PurchaseOrder.orgName' is not listed in mappings."),
      ),
    ).toBe(true);
  });

  it('skips cross-document rules when no ontology content is supplied', () => {
    // `Ghost` would trip B2 in pair mode; single-content mode must stay silent
    // about it and never probe the filesystem for ontology candidates (M8).
    const content = VALID_BINDING.replace('  PurchaseOrder:', '  Ghost:');
    const result = parseAndValidateBindingContent(content, 'erp');
    expect(result.errorCount).toBe(0);
    expect(result.issues.some((issue) => issue.includes('Cannot find ontology'))).toBe(false);
    expect(result.issues.some((issue) => issue.includes('is not defined in ontology'))).toBe(false);
  });

  it('rejects a boundOntology mismatch with the legacy wording and skips the validator', () => {
    // The payload carries its own schema flaw (extra root key `bogus`): if
    // the early return were removed, the validator would run and append the
    // flattened SCHEMA string `must NOT have additional properties`, so the
    // exact single-issue assertion pins the "skips the validator" behaviour
    // (review round 1, Important[2]).
    const content = VALID_BINDING.replace(
      'description: ERP PostgreSQL binding',
      'description: ERP PostgreSQL binding\nbogus: 5',
    );
    const result = parseAndValidateBindingContent(content, 'other', ONTOLOGY_CONTENT);
    expect(result.issues).toEqual([
      'boundOntology “erp” does not match ontology “other”.',
    ]);
    expect(result.errorCount).toBe(1);
    // The validator never runs for mismatches, so no B1 "Cannot find ontology"
    // noise is appended (ledger T12 ruling).
    expect(result.issues.some((issue) => issue.includes('Cannot find ontology'))).toBe(false);
    expect(result.issues.some((issue) => issue.includes('additional properties'))).toBe(false);
  });

  it('enforces the 1 MiB content limit', () => {
    const content = 'a'.repeat(BINDING_CONTENT_MAX_BYTES + 1);
    const result = parseAndValidateBindingContent(content, 'erp', ONTOLOGY_CONTENT);
    expect(result.issues).toEqual(['Binding content exceeds the 1 MiB limit.']);
    expect(result.errorCount).toBe(1);
  });

  it('maps malformed YAML to the legacy syntax wording without line rewriting', () => {
    const result = parseAndValidateBindingContent('binding: [1,\nclassBindings: {}', 'erp');
    expect(result.errorCount).toBe(1);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].startsWith('YAML syntax error: ')).toBe(true);
    expect(result.metadata).toEqual({
      bindingKey: '',
      boundOntology: '',
      boundOntologyVersion: '',
      description: '',
    });
  });

  it('collapses multi-line engine excerpts to one bounded line (T13 ⑤)', () => {
    const result = parseAndValidateBindingContent('binding: a\nbinding: b\n', 'erp');
    expect(result.errorCount).toBe(1);
    expect(result.issues).toEqual(['YAML syntax error: Map keys must be unique at line 2, column 1:']);
  });

  it('maps non-object YAML roots to the legacy envelope wording', () => {
    for (const content of ['- 1\n- 2', '42', 'hello']) {
      const result = parseAndValidateBindingContent(content, 'erp');
      expect(result.issues).toEqual(['The YAML root must be an object.']);
      expect(result.errorCount).toBe(1);
    }
  });

  it('surfaces exactly one warning when the paired ontology fails validation (T13 ④)', () => {
    // Pair-gate visibility (ledger T12 Important[1]): legacy stored ontology
    // content that only the new engine rejects silently skipped all binding
    // semantics before. The warning names the blocked ontology; creation
    // stays allowed because it is warning-level (errorCount 0).
    // The broken side must carry an ENGINE error (dangling endpoint); a
    // missing `version` alone is not schema-required.
    const brokenOntology = `${ONTOLOGY_CONTENT}relationships:
  worksFor:
    from: Ghost
    to: PurchaseOrder
`;
    const result = parseAndValidateBindingContent(VALID_BINDING, 'erp', brokenOntology);
    expect(result.errorCount).toBe(0);
    expect(result.issues).toEqual([
      'Ontology "erp" failed validation; cross-document binding checks were skipped.',
    ]);
  });

  it('does not emit the pair skip warning in single-content mode (T13 ④)', () => {
    const result = parseAndValidateBindingContent(VALID_BINDING, 'erp');
    expect(result.issues.some((issue) => issue.includes('cross-document binding checks'))).toBe(
      false,
    );
  });

  it('reports missing root metadata with legacy wordings deduped against the schema', () => {
    // The api policy strings for `binding`/`boundOntology` dedupe the matching
    // root SCHEMA findings; the remaining schema-required keys surface with
    // the same `${key} is required.` shape (pattern of ontology validate).
    const result = parseAndValidateBindingContent('{}', 'erp');
    expect(result.issues).toEqual([
      'binding is required.',
      'boundOntology is required.',
      'boundOntologyVersion is required.',
      'datasources is required.',
      'classBindings is required.',
    ]);
    expect(result.errorCount).toBe(5);
  });

  it('keeps the map-section envelope check ahead of the engine findings', () => {
    const content = 'binding: erp.pg\nboundOntology: erp\nboundOntologyVersion: 1.0.0\ndatasources: abc\nclassBindings: {}\n';
    const result = parseAndValidateBindingContent(content, 'erp', ONTOLOGY_CONTENT);
    expect(result.issues[0]).toBe('datasources must be an object.');
    expect(result.errorCount).toBeGreaterThan(1);
  });

  it('counts class and relationship entries without accepting an empty draft', () => {
    const empty = parseAndValidateBindingContent(
      [
        'binding: smoke.pg',
        'boundOntology: smoke.test',
        'boundOntologyVersion: 1.0.0',
        'datasources: {}',
        'classBindings: {}',
        'relationshipBindings: {}',
      ].join('\n'),
      'smoke.test',
    );
    expect(empty.hasBindings).toBe(false);
    expect(empty.errorCount).toBeGreaterThan(0);

    const withClass = parseAndValidateBindingContent(
      [
        'binding: smoke.pg',
        'boundOntology: smoke.test',
        'boundOntologyVersion: 1.0.0',
        'datasources: {}',
        'classBindings:',
        '  Employee: {}',
        'relationshipBindings: {}',
      ].join('\n'),
      'smoke.test',
    );
    expect(withClass.hasBindings).toBe(true);
  });
});
