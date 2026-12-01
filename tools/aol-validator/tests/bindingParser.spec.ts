/**
 * Tests for the binding parser port of
 * $PY/src/aol_validator/binding_parser.py (BindingDocument model shape).
 *
 * Location expectations follow the shared LineInfoMap contract verified in
 * parser.spec.ts: a child path is recorded at the first token of its
 * *enclosing* collection (ruamel `.lc` ⇔ `yaml` `range[0]` parity).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Severity, validateContent } from '../src/index.js';
import {
  loadBindingFile,
  parseBindingContent,
  parseBindingDocument,
} from '../src/bindingParser.js';
import { fixturesDir } from './helpers.js';

const bindingFixture = (name: string): string => `${fixturesDir}/binding/${name}`;
const validBasicPath = bindingFixture('valid_basic.aol.binding.yaml');
const validRelPath = bindingFixture('valid_relationship_binding.aol.binding.yaml');

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'aol-binding-parser-'));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('loadBindingFile — valid_basic.aol.binding.yaml', () => {
  const doc = loadBindingFile(validBasicPath);

  it('parses the top-level document fields', () => {
    expect(doc.binding).toBe('test.binding.pg');
    expect(doc.boundOntology).toBe('test.binding');
    expect(doc.boundOntologyVersion).toBe('1.0.0');
    expect(doc.description).toBe('Valid basic binding for testing');
    expect(doc.location).toEqual({
      filePath: validBasicPath,
      line: 1,
      column: 0,
      endLine: -1,
      key: '(root)',
    });
    expect(doc.rawData['binding']).toBe('test.binding.pg');
  });

  it('parses the datasource with name/type/connection defaults', () => {
    expect(Object.keys(doc.datasources)).toEqual(['testdb']);
    const ds = doc.datasources.testdb;
    expect(ds.name).toBe('testdb');
    expect(ds.type).toBe('rdbms');
    expect(ds.connection).toBe('testdb');
    expect(ds.description).toBeUndefined();
    expect(Object.keys(ds.tables)).toEqual(['persons', 'employees']);
    expect(Object.keys(ds.views)).toEqual(['active_employees']);
    expect(Object.keys(ds.queries)).toEqual(['employee_summary']);
    // `datasources.testdb` is recorded at the first token of the
    // datasources map (`testdb:` on line 8, 0-indexed column 2).
    expect(ds.location).toEqual({
      filePath: validBasicPath,
      line: 8,
      column: 2,
      endLine: -1,
      key: 'testdb',
    });
  });

  it('parses tables, keys, and columns', () => {
    const persons = doc.datasources.testdb.tables.persons;
    expect(persons.name).toBe('persons');
    expect(persons.description).toBeUndefined();
    expect(persons.keys).toEqual({
      primary: ['id'],
      display: undefined,
      incremental: undefined,
      location: {
        filePath: validBasicPath,
        line: 13,
        column: 8,
        endLine: -1,
        key: 'keys',
      },
    });
    expect(Object.keys(persons.columns)).toEqual(['id', 'name', 'age', 'email']);
    expect(persons.columns.id).toEqual({
      type: 'string',
      description: undefined,
      location: {
        filePath: validBasicPath,
        line: 16,
        column: 10,
        endLine: -1,
        key: 'id',
      },
    });
    expect(persons.columns.age.type).toBe('integer');
    expect(doc.datasources.testdb.tables.employees.columns.salary.type).toBe('number');
  });

  it('parses views (no columns block) and queries (mandatory sql)', () => {
    const view = doc.datasources.testdb.views.active_employees;
    expect(view.name).toBe('active_employees');
    expect(view.keys?.primary).toEqual(['employee_id']);
    expect(view.columns).toEqual({});
    const q = doc.datasources.testdb.queries.employee_summary;
    expect(q.sql).toBe(
      'SELECT employee_id, name, COUNT(*) AS cnt FROM employees GROUP BY employee_id, name',
    );
    expect(q.keys?.primary).toEqual(['employee_id']);
    expect(q.columns.cnt.type).toBe('integer');
  });

  it('parses class bindings with keys and mappings', () => {
    expect(Object.keys(doc.classBindings)).toEqual(['Person', 'Employee']);
    const person = doc.classBindings.Person;
    expect(person.className).toBe('Person');
    expect(person.source).toBe('testdb.tables.persons');
    expect(person.keys).toEqual({
      primary: ['id'],
      display: 'name',
      incremental: undefined,
      location: {
        filePath: validBasicPath,
        line: 57,
        column: 4,
        endLine: -1,
        key: 'keys',
      },
    });
    expect(person.mappings).toEqual({ name: 'name', age: 'age', email: 'email' });
    const employee = doc.classBindings.Employee;
    expect(employee.source).toBe('testdb.tables.employees');
    expect(employee.mappings.employeeId).toBe('employee_id');
    expect(employee.mappings.salary).toBe('salary');
  });

  it('parses relationship bindings with source/target and bridge blocks', () => {
    const doc2 = loadBindingFile(validRelPath);
    expect(Object.keys(doc2.relationshipBindings)).toEqual(['worksFor', 'manages']);

    const worksFor = doc2.relationshipBindings.worksFor;
    expect(worksFor.relationshipName).toBe('worksFor');
    expect(worksFor.source).toEqual({
      className: 'Employee',
      datasource: 'testdb.tables.employees',
      keys: ['employee_id'],
      joinOn: ['org_id'],
      location: {
        filePath: validRelPath,
        line: 59,
        column: 4,
        endLine: -1,
        key: 'source',
      },
    });
    // target without joinOn normalises to the empty list.
    expect(worksFor.target).toEqual({
      className: 'Organization',
      datasource: 'testdb.tables.organizations',
      keys: ['id'],
      joinOn: [],
      location: {
        filePath: validRelPath,
        line: 59,
        column: 4,
        endLine: -1,
        key: 'target',
      },
    });
    expect(worksFor.bridge).toBeUndefined();

    const manages = doc2.relationshipBindings.manages;
    expect(manages.bridge).toEqual({
      datasource: 'testdb.tables.management',
      sourceJoinOn: ['manager_id'],
      targetJoinOn: ['subordinate_id'],
      location: {
        filePath: validRelPath,
        line: 70,
        column: 4,
        endLine: -1,
        key: 'bridge',
      },
    });
    expect(manages.source?.keys).toEqual(['employee_id']);
    expect(manages.source?.joinOn).toEqual([]);
    expect(manages.target?.className).toBe('Employee');
  });
});

describe('loadBindingFile — extension dispatch (binding_parser.py:40-56)', () => {
  it('rejects unsupported extensions with the binding_parser.py ValueError message', () => {
    const dir = makeTempDir();
    const txtPath = path.join(dir, 'foo.txt');
    writeFileSync(txtPath, 'binding: x\n');
    let message = '';
    try {
      loadBindingFile(txtPath);
    } catch (err) {
      message = (err as Error).message;
    }
    // verbatim from binding_parser.py:
    //   f"Unsupported file format: {file_path.suffix}. "
    //   f"Expected .aol.binding.yaml or .aol.binding.json"
    expect(message).toBe(
      'Unsupported file format: .txt. Expected .aol.binding.yaml or .aol.binding.json',
    );
  });

  it('rejects missing files with the FileNotFoundError message', () => {
    const dir = makeTempDir();
    const missing = path.join(dir, 'nope.aol.binding.yaml');
    let message = '';
    try {
      loadBindingFile(missing);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toBe(`File not found: ${missing}`);
  });

  it('loads a .aol.binding.json file with fallback locations (no line tracking)', () => {
    const dir = makeTempDir();
    const jsonPath = path.join(dir, 'erp.aol.binding.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        binding: 'erp.json',
        boundOntology: 'erp',
        boundOntologyVersion: '1.0.0',
        datasources: { pg: { type: 'rdbms', connection: 'pg' } },
      }),
    );
    const doc = loadBindingFile(jsonPath);
    expect(doc.binding).toBe('erp.json');
    // `_load_json` returns an empty LineInfoMap, so every locate() misses
    // and the synthetic fallback location (line/column/endLine -1) is used.
    expect(doc.datasources.pg.location).toEqual({
      filePath: jsonPath,
      line: -1,
      column: -1,
      endLine: -1,
      key: 'datasources.pg',
    });
  });

  it('routes a .aol.binding.yml file through the YAML branch', () => {
    const dir = makeTempDir();
    const ymlPath = path.join(dir, 'x.aol.binding.yml');
    writeFileSync(ymlPath, 'binding: y.yml\nboundOntology: y\nboundOntologyVersion: "1.0.0"\n');
    const doc = loadBindingFile(ymlPath);
    expect(doc.binding).toBe('y.yml');
    expect(doc.boundOntologyVersion).toBe('1.0.0');
  });
});

describe('parseBindingContent — normalisation and exclusions', () => {
  it('keeps explicit null mapping values (exclusions) distinct from absent keys', () => {
    const doc = parseBindingContent(`binding: t.excl
boundOntology: t
boundOntologyVersion: 1.0.0
datasources:
  db:
    type: rdbms
    connection: db
classBindings:
  Person:
    source: db.tables.persons
    mappings:
      name: name
      email: null
`);
    const mappings = doc.classBindings.Person.mappings;
    expect(Object.keys(mappings)).toEqual(['name', 'email']);
    expect(mappings.name).toBe('name');
    expect(mappings.email).toBeNull();
  });

  it('defaults the in-memory file path to <binding> and the root location', () => {
    const doc = parseBindingContent('binding: t\nclassBindings: {}\n');
    expect(doc.location).toEqual({
      filePath: '<binding>',
      line: 1,
      column: 0,
      endLine: -1,
      key: '(root)',
    });
    expect(doc.datasources).toEqual({});
    expect(doc.relationshipBindings).toEqual({});
    expect(doc.boundOntology).toBe('');
  });

  it('normalises keys.primary: single string → array, array → String[], other → []', () => {
    const doc = parseBindingContent(`binding: t.keys
boundOntology: t
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      from_string:
        keys:
          primary: id
      from_mixed_list:
        keys:
          primary: [id, 2, true]
      from_scalar:
        keys:
          primary: 3
`);
    const tables = doc.datasources.db.tables;
    expect(tables.from_string.keys?.primary).toEqual(['id']);
    // engine wording (M13): Python `[str(v) ...]` yields 'True' for bools;
    // JS `String(v)` yields 'true'. Numbers agree ('2' ⇔ str(2)).
    expect(tables.from_mixed_list.keys?.primary).toEqual(['id', '2', 'true']);
    expect(tables.from_scalar.keys?.primary).toEqual([]);
  });

  it('treats a non-dict keys block as absent (Python returns None)', () => {
    const doc = parseBindingContent(`binding: t
datasources:
  db:
    type: rdbms
    tables:
      persons:
        keys: nope
`);
    expect(doc.datasources.db.tables.persons.keys).toBeUndefined();
  });

  it('coerces relationship source/target keys and joinOn lists, non-lists to []', () => {
    const doc = parseBindingContent(`binding: t
relationshipBindings:
  worksFor:
    source:
      class: Employee
      datasource: db.tables.employees
      keys: [employee_id, 7]
      joinOn: nope
    target:
      class: Organization
      datasource: db.tables.organizations
  bridge_only:
    bridge:
      datasource: db.tables.m2m
      sourceJoinOn: [a, b]
      targetJoinOn: 5
`);
    const rb = doc.relationshipBindings;
    expect(rb.worksFor.source?.keys).toEqual(['employee_id', '7']);
    expect(rb.worksFor.source?.joinOn).toEqual([]);
    expect(rb.worksFor.target?.datasource).toBe('db.tables.organizations');
    expect(rb.worksFor.target?.keys).toEqual([]);
    expect(rb.worksFor.bridge).toBeUndefined();
    expect(rb.bridge_only.source).toBeUndefined();
    expect(rb.bridge_only.target).toBeUndefined();
    expect(rb.bridge_only.bridge).toMatchObject({
      datasource: 'db.tables.m2m',
      sourceJoinOn: ['a', 'b'],
      targetJoinOn: [],
    });
  });

  it('skips non-dict section entries like the Python isinstance guards', () => {
    const doc = parseBindingContent(`binding: t
datasources:
  good:
    type: rdbms
  bad: 42
classBindings:
  Person:
    source: x
  Ghost: null
relationshipBindings:
  worksFor: "nope"
`);
    expect(Object.keys(doc.datasources)).toEqual(['good']);
    expect(Object.keys(doc.classBindings)).toEqual(['Person']);
    expect(doc.relationshipBindings).toEqual({});
  });

  it('ignores a non-dict mappings block (empty mappings map)', () => {
    const doc = parseBindingContent(`binding: t
classBindings:
  Person:
    source: db.tables.persons
    mappings: [a, b]
`);
    expect(doc.classBindings.Person.mappings).toEqual({});
  });
});

describe('parseBindingDocument — defaults on a bare raw dict', () => {
  it('defaults all sections to empty and strings to ""', () => {
    const doc = parseBindingDocument({}, '<inline>');
    expect(doc.binding).toBe('');
    expect(doc.boundOntology).toBe('');
    expect(doc.boundOntologyVersion).toBe('');
    expect(doc.description).toBeUndefined();
    expect(doc.datasources).toEqual({});
    expect(doc.classBindings).toEqual({});
    expect(doc.relationshipBindings).toEqual({});
    expect(doc.rawData).toEqual({});
    expect(doc.location).toEqual({
      filePath: '<inline>',
      line: 1,
      column: 0,
      endLine: -1,
      key: '(root)',
    });
  });

  it('builds an empty LineInfoMap when none is passed', () => {
    const doc = parseBindingDocument(
      { datasources: { pg: { type: 'rdbms' } } },
      '<inline>',
    );
    expect(doc.datasources.pg.location).toEqual({
      filePath: '<inline>',
      line: -1,
      column: -1,
      endLine: -1,
      key: 'datasources.pg',
    });
  });
});

describe('non-object document roots — deterministic root guard (T13 hardening ③)', () => {
  const GUARD_MESSAGE = 'Document root must be an object';

  it('parseBindingContent throws the guard for scalar and array roots', () => {
    for (const content of ['42', 'binding', '- 1\n- 2', 'oops line 42 nope']) {
      expect(() => parseBindingContent(content)).toThrow(TypeError);
      expect(() => parseBindingContent(content)).toThrow(GUARD_MESSAGE);
    }
  });

  it('parseBindingDocument throws the guard for non-record raw values', () => {
    expect(
      () => parseBindingDocument([] as unknown as Record<string, unknown>, '<inline>'),
    ).toThrow(GUARD_MESSAGE);
    expect(
      () => parseBindingDocument(7 as unknown as Record<string, unknown>, '<inline>'),
    ).toThrow(GUARD_MESSAGE);
  });

  it('loadBindingFile routes JSON array files through the guard', () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'array.aol.binding.json');
    writeFileSync(file, '[1, 2]');
    expect(() => loadBindingFile(file)).toThrow(GUARD_MESSAGE);
  });

  it('validateContent(binding) turns a non-object root into a single PARSE error finding', () => {
    const report = validateContent('- 1\n- 2', { type: 'binding', filePath: '<binding>' });
    const findings = report.fileReports[0].findings;
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('PARSE');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message).toBe(`Failed to parse content: ${GUARD_MESSAGE}`);
  });
});

describe('loadBindingFile — edge-property props (binding_parser._parse_props)', () => {
  it('parses props on an FK relationship binding', () => {
    const fkPath = bindingFixture('valid_props_fk.aol.binding.yaml');
    const doc = loadBindingFile(fkPath);
    expect(doc.relationshipBindings.worksFor.props).toEqual({
      datasource: 'testdb.tables.employees',
      mappings: { since: 'since_col', role: 'role_col' },
      location: {
        filePath: fkPath,
        line: 41,
        column: 4,
        endLine: -1,
        key: 'props',
      },
    });
  });

  it('parses props on a bridge relationship binding', () => {
    const bridgePath = bindingFixture('valid_props_bridge.aol.binding.yaml');
    const doc = loadBindingFile(bridgePath);
    expect(doc.relationshipBindings.manages.props).toEqual({
      datasource: 'testdb.tables.management',
      mappings: { since: 'since_col' },
      location: {
        filePath: bridgePath,
        line: 33,
        column: 4,
        endLine: -1,
        key: 'props',
      },
    });
  });

  it('leaves props undefined when the block is absent', () => {
    const doc = loadBindingFile(validRelPath);
    for (const rb of Object.values(doc.relationshipBindings)) {
      expect(rb.props).toBeUndefined();
    }
  });
});
