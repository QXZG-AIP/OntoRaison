import { validateContent } from '@ontology/aol-validator';
import {
  createEmptyOntologyYaml,
  parseAndValidateOntologyContent,
  slugifyOntologyValue,
} from './validate';

describe('ontology validate', () => {
  it('accepts a valid AOL document and reports stats', () => {
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Plant:
    displayName: Plant
  Line:
    displayName: Line
relationships:
  containsLines:
    from: Plant
    to: Line
    cardinality: one-to-many
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.issues).toEqual([]);
    expect(result.errorCount).toBe(0);
    expect(result.metadata.ontologyKey).toBe('demo.sample');
    // v0.8.0 single-endpoint semantics: one relationship counts as 1.
    expect(result.stats).toEqual({ classCount: 2, relationshipCount: 1 });
  });

  it('reports missing ontology metadata with the legacy wordings', () => {
    // API persistence policy (ledger T5→11): version/displayName stay api-side
    // checks even though the schema only requires `ontology`. The engine's
    // root `required ontology` SCHEMA finding is deduped by the policy check,
    // so exactly the three legacy strings surface.
    const result = parseAndValidateOntologyContent('classes: {}\n');
    expect(result.issues).toEqual([
      'ontology is required.',
      'version is required.',
      'displayName is required.',
    ]);
    expect(result.errorCount).toBe(3);
  });

  it('rejects empty metric facts as an error', () => {
    const content = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
metrics:
  EmptyFacts:
    displayName: Empty
    description: none
    guidance: none
    facts: []
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.errorCount).toBeGreaterThan(0);
  });

  it('rejects ontology content above the 2 MiB limit', () => {
    const content = `ontology: demo\nversion: "1"\ndisplayName: Demo\ndescription: ${'x'.repeat(2 * 1024 * 1024)}\n`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.issues[0]).toBe('Ontology content exceeds the 2 MiB limit.');
    expect(result.errorCount).toBeGreaterThan(0);
  });

  it('reports dangling relationship endpoints', () => {
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Plant:
    displayName: Plant
relationships:
  owns:
    from: Plant
    to: Missing
`;
    const result = parseAndValidateOntologyContent(content);
    // engine wording (M13): R9/R30 semantic rules carry the relationship key.
    expect(
      result.issues.some((issue) => issue.includes("Relationship 'owns'") && /\(line \d+\)/.test(issue)),
    ).toBe(true);
    expect(result.errorCount).toBeGreaterThan(0);
  });

  it('creates an empty yaml template', () => {
    const yaml = createEmptyOntologyYaml('Demo');
    const result = parseAndValidateOntologyContent(yaml);
    expect(result.issues).toEqual([]);
    expect(result.errorCount).toBe(0);
    expect(result.metadata.displayName).toBe('Demo');
  });

  it('creates safe yaml for chinese and reserved scalars', () => {
    // Ruling A: the generated `ontology:` key is ASCII-derived so ANY
    // display name — including non-ASCII or digit-leading ones — produces a
    // schema-valid template instead of a 400.
    for (const name of ['新建本体', 'true', 'null', '123', 'a: b']) {
      const yaml = createEmptyOntologyYaml(name);
      const result = parseAndValidateOntologyContent(yaml);
      expect(result.issues).toEqual([]);
      expect(result.errorCount).toBe(0);
      expect(result.metadata.displayName).toBe(name);
      expect(result.metadata.ontologyKey.length).toBeGreaterThan(0);
    }
  });

  it('derives AOL module-name-grammar keys from any display name', () => {
    for (const name of ['新建本体', 'true', 'null', '123', 'a: b', 'Smoke Test']) {
      const result = parseAndValidateOntologyContent(createEmptyOntologyYaml(name));
      expect(result.metadata.ontologyKey).toMatch(/^[A-Za-z_][A-Za-z0-9_.-]*$/);
    }
    expect(parseAndValidateOntologyContent(createEmptyOntologyYaml('新建本体')).metadata.ontologyKey).toBe(
      'new-ontology',
    );
    expect(parseAndValidateOntologyContent(createEmptyOntologyYaml('123')).metadata.ontologyKey).toBe('o-123');
  });

  it('slugifies labels', () => {
    expect(slugifyOntologyValue('White Body Line')).toBe('white-body-line');
    expect(slugifyOntologyValue('新建本体')).toBe('新建本体');
  });

  it('accepts primitive property types from the schema datatype enum', () => {
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Sensor:
    displayName: Sensor
    properties:
      reading: { type: number }
      precision: { type: integer }
      label: { type: string }
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.issues).toEqual([]);
    expect(result.errorCount).toBe(0);
  });

  it('rejects float and double which are not in the schema datatype enum', () => {
    // engine wording (M13): v0.8.0 schema enum replaces the old shared
    // primitive catalog; `float`/`double` were dropped from the language.
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Sensor:
    displayName: Sensor
    properties:
      reading: { type: float }
      precision: { type: double }
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.errorCount).toBe(2);
    expect(
      result.issues.some(
        (issue) =>
          issue.includes('classes.Sensor.properties.reading.type') &&
          issue.includes('must be equal to one of the allowed values'),
      ),
    ).toBe(true);
  });

  it('rejects shorthand int that is not in the primitive catalog', () => {
    // engine wording (M13): SCHEMA finding flattened as `${key}: ${message}`.
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Sensor:
    displayName: Sensor
    properties:
      count: { type: int }
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.errorCount).toBe(1);
    expect(result.issues[0]).toContain('classes.Sensor.properties.count.type');
    expect(result.issues[0]).toContain('must be equal to one of the allowed values');
  });

  it('rejects undeclared class keys such as subclassOf', () => {
    // engine wording (M13): `subclassOf` is not part of the v0.8.0 classDef,
    // so the schema's additionalProperties:false rejects it outright.
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Dog:
    displayName: Dog
    subclassOf: Animal
`;
    const result = parseAndValidateOntologyContent(content);
    expect(
      result.issues.some(
        (issue) => issue.includes('classes.Dog') && issue.includes('must NOT have additional properties'),
      ),
    ).toBe(true);
  });

  it('maps YAML syntax errors to the legacy line wording', () => {
    const result = parseAndValidateOntologyContent('ontology: [1,\nclasses: {}');
    expect(result.issues).toEqual(['YAML syntax error on line 2.']);
    expect(result.errorCount).toBe(1);
    expect(result.metadata.ontologyKey).toBe('');
    expect(result.stats).toEqual({ classCount: 0, relationshipCount: 0 });
  });

  it('maps non-object roots to the legacy envelope wording without faked line numbers (T13 ①③)', () => {
    // Regression: a scalar/number/array root used to crash the parser with a
    // V8 TypeError whose echo could contain the word `line N` (faked syntax
    // error line numbers) or the whole 400 KB scalar (issue echo blowup).
    for (const content of ['42', 'oops line 42 nope', '- 1\n- 2']) {
      const result = parseAndValidateOntologyContent(content);
      expect(result.issues).toEqual(['The YAML root must be an object.']);
      expect(result.errorCount).toBe(1);
    }
  });

  it('keeps huge scalar-root echoes bounded (T13 ①)', () => {
    const result = parseAndValidateOntologyContent(`${'x'.repeat(400_000)} oops line 7 end`);
    expect(result.issues).toEqual(['The YAML root must be an object.']);
    expect(result.errorCount).toBe(1);
  });

  it('surfaces warning-only documents with errorCount 0 (U6)', () => {
    // R22: `type: array` without an `items` schema is a warning, not an error.
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Sensor:
    displayName: Sensor
    properties:
      tags:
        type: array
`;
    const result = parseAndValidateOntologyContent(content);
    expect(result.errorCount).toBe(0);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues[0]).toContain("no 'items' schema");
    expect(/\(line \d+\)/.test(result.issues[0])).toBe(true);
  });

  it('groups errors before warnings and counts only errors (U6)', () => {
    const content = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Plant:
    displayName: Plant
    properties:
      tags:
        type: array
relationships:
  owns:
    from: Plant
    to: Missing
`;
    const result = parseAndValidateOntologyContent(content);
    // R9 + R30 errors, R22 warning; issues[0] must be an error wording.
    expect(result.errorCount).toBe(2);
    expect(result.issues.length).toBe(3);
    expect(result.issues[0]).toContain("Relationship 'owns'");
    expect(result.issues[2]).toContain("no 'items' schema");
  });

  it('produces zero findings for the empty template against the engine', () => {
    const report = validateContent(createEmptyOntologyYaml('Smoke Test'));
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
  });
});
