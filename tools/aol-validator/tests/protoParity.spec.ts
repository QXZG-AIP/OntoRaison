/**
 * `__proto__` prototype-pollution parity with the Python reference (Task 6
 * review finding).
 *
 * Python dict keys are plain data, so a term literally named `__proto__`
 * is stored and iterated like any other name. JS object literals route
 * `obj['__proto__'] = …` to the prototype setter, losing the entry and
 * making `'__proto__' in obj` true even when undeclared. The parsers build
 * every collected dictionary with null prototypes (`newDict()`), restoring
 * Python semantics end to end.
 *
 * Expected (ruleId, severity, message) triples below were generated with the
 * read-only probe (verbatim, in finding order):
 *
 *   $ cd $PY && PYTHONPATH=src python3 - <<'EOF'
 *   from aol_validator import validate
 *   for f in ('classes', 'metrics'):
 *       rep = validate(f'/tmp/proto_probe/{f}.aol.yaml')
 *       print(f, [(fi.rule_id, fi.severity.value, fi.message) for fi in rep.all_findings])
 *   EOF
 *   classes [('R9', 'error', "Relationship 'worksFor' to 'Missing' does not resolve to a declared class."),
 *            ('R30', 'error', "Relationship 'worksFor' to 'Missing' does not reference a declared class."),
 *            ('R18', 'error', 'min (10) > max (5).')]
 *   metrics [('R10', 'error', "Name '__proto__' is used as both a class and a metric.")]
 *
 * Before the null-prototype fix the TS pipeline instead emitted (for the
 * classes doc) R9+R30 on the resolvable `from: __proto__` endpoint and no
 * R18 (the class was swallowed into the prototype), i.e. 4 findings vs 3.
 */
import { describe, expect, it } from 'vitest';
import type { ValidationReport } from '../src/report.js';
import { validateContent } from '../src/index.js';
import { parseAolContent } from '../src/parser.js';

/** The review probe document: a class named `__proto__` plus a resolvable
 * `from: __proto__` endpoint and a min>max property inside the polluted class. */
const CLASSES_PROBE = `
ontology: test.proto.parity
classes:
  Person: {}
  __proto__:
    properties:
      age: { type: integer, min: 10, max: 5 }
relationships:
  worksFor: { from: __proto__, to: Missing }
`;

const EXPECTED_CLASSES_PROBE: [string, string, string][] = [
  ['R9', 'error', "Relationship 'worksFor' to 'Missing' does not resolve to a declared class."],
  ['R30', 'error', "Relationship 'worksFor' to 'Missing' does not reference a declared class."],
  ['R18', 'error', 'min (10) > max (5).'],
];

/** Metrics-side probe: a metric named `__proto__` colliding with a class of
 * the same name (R10) and referenced from `derivedFrom` — Python's dict keys
 * keep it, so neither the R55 "undeclared base" false positive nor a lost
 * R10 collision may appear. */
const METRICS_PROBE = `
ontology: test.proto.metrics
classes:
  __proto__: {}
  Person: {}
metrics:
  base:
    displayName: base
    description: d
    guidance: g
    facts: [__proto__]
  __proto__:
    displayName: p
    description: d
    guidance: g
    facts: [Person]
  derived:
    displayName: x
    description: d
    guidance: g
    facts: [Person]
    derivedFrom: [__proto__]
`;

const EXPECTED_METRICS_PROBE: [string, string, string][] = [
  ['R10', 'error', "Name '__proto__' is used as both a class and a metric."],
];

function triples(report: ValidationReport): [string, string, string][] {
  return report.allFindings.map((f) => [f.ruleId, f.severity, f.message]);
}

describe('__proto__ parity with Python', () => {
  it('findings on the classes probe match the Python reference run', () => {
    const report = validateContent(CLASSES_PROBE, { filePath: 'classes.aol.yaml' });
    expect(triples(report)).toEqual(EXPECTED_CLASSES_PROBE);
  });

  it('keeps `__proto__` as an own key of the parsed classes map', () => {
    const doc = parseAolContent(CLASSES_PROBE, 'classes.aol.yaml');
    // Python: classes keys == ['Person', '__proto__'] — the polluted class is
    // stored (own key, insertion order), and its property constraints reach R18.
    expect(Object.keys(doc.classes)).toEqual(['Person', '__proto__']);
    expect(doc.classes['__proto__'].properties['age'].minVal).toBe(10);
    expect(doc.classes['__proto__'].properties['age'].maxVal).toBe(5);
  });

  it('findings on the metrics probe match the Python reference run', () => {
    const report = validateContent(METRICS_PROBE, { filePath: 'metrics.aol.yaml' });
    expect(triples(report)).toEqual(EXPECTED_METRICS_PROBE);
  });

  it('keeps `__proto__` as an own key of the parsed metrics and classes maps', () => {
    const doc = parseAolContent(METRICS_PROBE, 'metrics.aol.yaml');
    // Python: metrics keys == ['base', '__proto__', 'derived'].
    expect(Object.keys(doc.metrics)).toEqual(['base', '__proto__', 'derived']);
    expect(Object.keys(doc.classes)).toEqual(['__proto__', 'Person']);
  });

  it('keeps `__proto__` as an own key of the parsed individuals map', () => {
    const yaml = `
ontology: test.proto.individuals
classes:
  OrderStatus: {}
individuals:
  Pending:
    type: OrderStatus
  __proto__:
    type: OrderStatus
`;
    const doc = parseAolContent(yaml, 'individuals.aol.yaml');
    expect(Object.keys(doc.individuals)).toEqual(['Pending', '__proto__']);
    expect(Object.getPrototypeOf(doc.individuals)).toBeNull();
    expect(doc.individuals['__proto__'].typeRef).toBe('OrderStatus');
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'typeRef')).toBe(false);
  });
});
