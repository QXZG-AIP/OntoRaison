/**
 * Port of $PY/tests/test_binding_datasource_field.py — binding contract: the
 * datasource field is named `connection`. Its value is this platform's
 * registered datasource name, so the field name stays stable while its
 * semantics move from a local aol-db connection to a platform-managed
 * datasource.
 *
 * Schema-level cases run the bundled binding JSON Schema directly (Python
 * `SchemaValidator(SCHEMA_PATH).validate(raw, "<inline>")`); parser cases use
 * `parseBindingDocument` on the raw dict — both verbatim twins of the Python
 * originals. `report.errors == []` becomes an empty error-findings array.
 */
import { describe, expect, it } from 'vitest';
import { Severity, type Finding } from '../src/report.js';
import { SchemaValidator, bundledBindingSchemaPath } from '../src/schemaValidator.js';
import { parseBindingDocument } from '../src/bindingParser.js';

/** Build a binding document with the given datasource body (`_binding`). */
function bindingWithDatasource(datasourceBody: Record<string, unknown>): Record<string, unknown> {
  return {
    binding: 'test.ds',
    boundOntology: 'test.ds',
    boundOntologyVersion: '1.0.0',
    datasources: { db: datasourceBody },
    classBindings: {
      Line: { source: 'db.tables.lines', mappings: { lineid: 'line_id' } },
    },
  };
}

/** Error findings only (`_errors`). */
function schemaErrors(raw: Record<string, unknown>): Finding[] {
  const validator = new SchemaValidator(bundledBindingSchemaPath());
  return validator
    .validate(raw, '<inline>')
    .filter((f) => f.severity === Severity.ERROR);
}

describe('connection field contract', () => {
  for (const name of ['warehouse', 'pg_main', 'erp-prod', 'ds_01']) {
    it(`accepts registry-style name '${name}' (test_connection_value_is_valid)`, () => {
      expect(schemaErrors(bindingWithDatasource({ type: 'rdbms', connection: name }))).toEqual(
        [],
      );
    });
  }

  it('rejects the renamed datasource field (test_datasource_field_is_rejected)', () => {
    const errors = schemaErrors(bindingWithDatasource({ type: 'rdbms', datasource: 'warehouse' }));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.message.includes('connection'))).toBe(true);
  });

  for (const value of [
    '',
    '   ',
    'warehouse.prod',
    'postgresql://user:pass@host/db',
    'user@host',
    'host name',
    'host:5432',
    'db\x00name',
  ]) {
    it(`rejects credential/dot/whitespace value ${JSON.stringify(value)} (test_connection_rejects_credentials_dots_and_whitespace)`, () => {
      expect(schemaErrors(bindingWithDatasource({ type: 'rdbms', connection: value })).length).toBeGreaterThan(0);
    });
  }

  it('requires connection (test_connection_is_required)', () => {
    const errors = schemaErrors(bindingWithDatasource({ type: 'rdbms' }));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.message.includes('connection'))).toBe(true);
  });

  it('lets two logical datasources share one registry name (test_two_logical_datasources_may_share_one_registry_name)', () => {
    const raw = bindingWithDatasource({ type: 'rdbms', connection: 'warehouse' });
    (raw.datasources as Record<string, unknown>).db2 = { type: 'rdbms', connection: 'warehouse' };
    (raw.classBindings as Record<string, unknown>).Line2 = {
      source: 'db2.tables.lines',
      mappings: { lineid: 'line_id' },
    };
    expect(schemaErrors(raw)).toEqual([]);
  });

  it('parser reads connection only (test_parser_reads_connection_only)', () => {
    const raw = bindingWithDatasource({ type: 'rdbms', connection: 'warehouse' });
    const doc = parseBindingDocument(raw, '<inline>', undefined);
    expect(doc.datasources['db'].connection).toBe('warehouse');
  });

  it('parser does not fall back to datasource (test_parser_does_not_fall_back_to_datasource)', () => {
    const raw = bindingWithDatasource({ type: 'rdbms', datasource: 'legacy' });
    const doc = parseBindingDocument(raw, '<inline>', undefined);
    expect(doc.datasources['db'].connection).toBeUndefined();
  });

  it('model has no datasource field (test_model_has_no_datasource_field)', () => {
    const raw = bindingWithDatasource({ type: 'rdbms', connection: 'warehouse' });
    const doc = parseBindingDocument(raw, '<inline>', undefined);
    expect(Object.prototype.hasOwnProperty.call(doc.datasources['db'], 'datasource')).toBe(false);
  });
});
