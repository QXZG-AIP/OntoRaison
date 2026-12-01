/**
 * Explicit-pair validation must never select another same-name ontology.
 *
 * Port of $PY/tests/test_explicit_pair.py (5 cases). Python patches
 * `binding_crossref._resolve_ontology` to raise — a mock unavailable in TS,
 * so disk-bypass is pinned behaviorally instead: every fixture dir carries a
 * decoy ontology (`historical.aol.yaml` / a same-name-but-different-content
 * file) that a buggy discovery WOULD find. Each assertion names which branch
 * of the decoy proves discovery did not run (e.g. B27's `found_versions`
 * listing only the explicit side, or B1 firing despite a on-disk name match).
 * Plus the Task 9 contract case: memory APIs (validateContent single-binding,
 * validatePairContent) never touch disk even when a matching ontology sits on
 * disk in the label directory (M8).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validate, validateContent, validatePair, validatePairContent } from '../src/index.js';
import { fixturesDir } from './helpers.js';

const MODEL = `ontology: local.pair
version: 1.0.0
displayName: 配对
classes:
  Device:
    displayName: 设备
    properties:
      deviceId: {type: string, description: 标识}
`;
const BINDING = `binding: local.pair.test
boundOntology: local.pair
boundOntologyVersion: 1.0.0
datasources:
  fixture:
    type: rdbms
    connection: fixture
    tables:
      devices:
        keys: {primary: [device_id]}
        columns:
          device_id: {type: string}
classBindings:
  Device:
    source: fixture.tables.devices
    mappings: {deviceId: device_id}
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aol-pair-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Python check(): selected pair + a decoy historical ontology in one dir. */
function check(model = MODEL, binding = BINDING) {
  const ontologyPath = join(dir, 'selected.aol.yaml');
  const mappingPath = join(dir, 'selected.aol.binding.yaml');
  writeFileSync(ontologyPath, model);
  writeFileSync(mappingPath, binding);
  writeFileSync(join(dir, 'historical.aol.yaml'), MODEL);
  return validatePair(ontologyPath, mappingPath);
}

describe('explicit pair (paths)', () => {
  it('exact pair does not discover other files', () => {
    expect(check().errorCount).toBe(0);
  });

  it('removed property cannot fall back to the historical model', () => {
    const report = check(MODEL.replace('deviceId:', 'newId:'));
    expect(report.allFindings.some((f) => f.ruleId === 'B4')).toBe(true);
    expect(report.errorCount).toBeGreaterThan(0);
  });

  it('version mismatch cannot fall back to the matching history', () => {
    const report = check(MODEL.replace('version: 1.0.0', 'version: 2.0.0'));
    const b27 = report.allFindings.filter((f) => f.ruleId === 'B27');
    expect(b27.length).toBe(1);
    expect(report.errorCount).toBeGreaterThan(0);
    // Discovery would have merged historical (1.0.0) into the candidates;
    // listing only the explicit side's 2.0.0 proves the disk was never globbed.
    expect(b27[0].context).toEqual({
      bound_ontology: 'local.pair',
      declared_version: '1.0.0',
      found_versions: '2.0.0',
    });
  });

  it('wrong name is rejected even when a historical match exists', () => {
    const report = check(MODEL.replace('ontology: local.pair', 'ontology: local.other'));
    // historical.aol.yaml carries the matching name — B1 still fires because
    // explicit-pair semantics never discover files.
    expect(report.allFindings.some((f) => f.ruleId === 'B1')).toBe(true);
  });

  it('schema failure is reported as invalid pair', () => {
    expect(check(undefined, BINDING.replace('type: rdbms', 'type: unsupported')).errorCount).toBeGreaterThan(0);
  });
});

describe('memory APIs never touch disk (M8)', () => {

  it('validateContent single binding ignores a same-name ontology in its label dir', () => {
    // Decoy: `ontology: test.binding` @ 1.0.0 WITHOUT the classes the binding
    // maps. A buggy disk-discovery branch would resolve it (exact match) and
    // raise B2/B4 errors for the missing Person/Employee classes. The memory
    // contract (null resolution) must produce zero cross-document findings.
    writeFileSync(
      join(dir, 'test.binding.aol.yaml'),
      'ontology: test.binding\nversion: 1.0.0\nclasses:\n  Unrelated:\n    properties:\n      x: {type: string}\n',
    );
    const report = validateContent(readFileSync(`${fixturesDir}/binding/valid_basic.aol.binding.yaml`, 'utf-8'), {
      type: 'binding',
      filePath: join(dir, 'erp.aol.binding.yaml'),
    });
    expect(report.allFindings.filter((f) => /^B\d+$/.test(f.ruleId))).toEqual([]);
    expect(report.fileReports).toHaveLength(1);
    expect(report.fileReports[0].filePath).toBe(join(dir, 'erp.aol.binding.yaml'));
  });

  it('validatePairContent ignores a same-name ontology file sitting on disk', () => {
    // Same decoy layout as the path wrong-name case, but through the memory
    // pair entry: B1 must fire (name mismatch against the PASSED ontology)
    // despite historical.aol.yaml matching by name AND version on disk.
    writeFileSync(join(dir, 'historical.aol.yaml'), MODEL);
    const report = validatePairContent(
      MODEL.replace('ontology: local.pair', 'ontology: local.other'),
      BINDING,
      { bindingPath: join(dir, 'selected.aol.binding.yaml') },
    );
    const bindingFindings = report.fileReports[1].findings;
    expect(bindingFindings.map((f) => f.ruleId)).toEqual(['B1']);
    expect(bindingFindings[0].message.startsWith("Cannot find ontology 'local.pair'")).toBe(true);
  });
});
