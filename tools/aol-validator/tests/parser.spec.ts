import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Severity, validateContent } from '../src/index.js';
import type { SourceLocation } from '../src/model.js';
import { loadAolFile, parseAolContent, parseAolDocument } from '../src/parser.js';
import { buildLineMap } from '../src/sourceMapping.js';
import { fixturesDir, loadFixture } from './helpers.js';

// All expected line/column values below were generated from the Python
// original (ruamel.yaml lc semantics):
//   cd $PY && PYTHONPATH=src python3 -c \
//     "from aol_validator.source_mapping import build_line_map_from_yaml; ..."
// run against the same fixture files.

const validBasicPath = `${fixturesDir}/valid_basic.yaml`;
const validBasicContent = readFileSync(validBasicPath, 'utf-8');
const productionLineContent = readFileSync(`${fixturesDir}/production-line.aol.yaml`, 'utf-8');

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'aol-parser-'));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('parseAolContent — valid_basic.yaml (a)', () => {
  const doc = parseAolContent(validBasicContent, validBasicPath);

  it('parses top-level fields', () => {
    expect(doc.ontology).toBe('test.basic');
    expect(doc.version).toBe('1.0.0');
    expect(doc.description).toBe('A minimal valid AOL ontology for testing.');
    expect(doc.displayName).toBeUndefined();
    expect(doc.location).toEqual({
      filePath: validBasicPath,
      line: 1,
      column: 0,
      endLine: -1,
      key: '(root)',
    } satisfies SourceLocation);
    expect(doc.rawData).toBeInstanceOf(Object);
    expect(doc.rawData['ontology']).toBe('test.basic');
  });

  it('parses imports (short-string form)', () => {
    expect(doc.imports).toHaveLength(1);
    expect(doc.imports[0].module).toBe('test.external');
    expect(doc.imports[0].version).toBeUndefined();
    expect(doc.imports[0].alias).toBeUndefined();
    expect(doc.imports[0].url).toBeUndefined();
    expect(doc.imports[0].location?.key).toBe('imports[0]');
    expect(doc.imports[0].location?.line).toBe(-1);
  });

  it('parses classes with defaults', () => {
    expect(Object.keys(doc.classes)).toEqual(['Thing', 'Person', 'Organization']);
    const thing = doc.classes['Thing'];
    expect(thing.name).toBe('Thing');
    expect(thing.instantiable).toBe(true);
    expect(thing.instantiableExplicit).toBe(false);
    expect(thing.description).toBe('Root class');
    expect(thing.aliases).toEqual([]);
    expect(Object.keys(doc.classes['Organization'].properties)).toEqual(['name']);
  });

  it('parses property constraints', () => {
    const name = doc.classes['Thing'].properties['name'];
    expect(name.typeRef).toBe('string');
    expect(name.required).toBe(true);
    expect(name.minLength).toBe(1);
    expect(name.maxLength).toBe(100);
    expect(name.unique).toBe(false);
    expect(name.minVal).toBeUndefined();
    expect(name.maxVal).toBeUndefined();
    expect(name.items).toBeUndefined();

    const age = doc.classes['Person'].properties['age'];
    expect(age.typeRef).toBe('integer');
    expect(age.required).toBe(false);
    expect(age.minVal).toBe(0);
    expect(age.maxVal).toBe(150);
  });

  it('parses relationships', () => {
    expect(Object.keys(doc.relationships)).toEqual(['worksFor', 'friendOf']);
    const worksFor = doc.relationships['worksFor'];
    expect(worksFor.fromClass).toBe('Person');
    expect(worksFor.toClass).toBe('Organization');
    expect(worksFor.cardinality).toBe('many-to-one');
    expect(worksFor.description).toBe('Employment relationship');
    expect(worksFor.properties).toEqual({});

    const friendOf = doc.relationships['friendOf'];
    expect(friendOf.fromClass).toBe('Person');
    expect(friendOf.toClass).toBe('Person');
    expect(friendOf.cardinality).toBe('many-to-many');
    expect(friendOf.description).toBeUndefined();
  });

  it('leaves metrics and standards empty', () => {
    expect(doc.metrics).toEqual({});
    expect(doc.standards).toEqual({});
  });
});

describe('buildLineMap / locate — valid_basic.yaml (b)', () => {
  const { raw, lineMap } = buildLineMap(validBasicContent, validBasicPath);

  it('returns the plain object tree', () => {
    expect(raw['ontology']).toBe('test.basic');
    expect(raw['imports']).toEqual(['test.external']);
  });

  it.each([
    // generated from Python original
    [['classes', 'Person'], 10, 2, 'Person'],
    [['relationships', 'worksFor'], 38, 2, 'worksFor'],
    [['classes', 'Thing', 'properties', 'name'], 13, 6, 'name'],
    [['imports', '0'], 7, 2, '0'],
    [['classes'], 2, 0, 'classes'],
  ] as const)('locate(%j) → line %i column %i key %s', (p, line, column, key) => {
    expect(lineMap.locate(...p)).toEqual({
      filePath: validBasicPath,
      line,
      column,
      endLine: -1,
      key,
    } satisfies SourceLocation);
  });

  it('falls back to parent paths for unknown keys', () => {
    // generated from Python original: ('classes',) → line 2 column 0
    const loc = lineMap.locate('classes', 'Nonexistent');
    expect(loc).toBeDefined();
    expect(loc?.line).toBe(2);
    expect(loc?.column).toBe(0);
    expect(loc?.key).toBe('classes');
    expect(lineMap.locate('totally', 'unknown')).toBeUndefined();
    expect(lineMap.locate()).toBeUndefined();
  });

  it('attaches locations to parsed definitions', () => {
    const doc = parseAolContent(validBasicContent, validBasicPath);
    // generated from Python original
    expect(doc.classes['Person'].location).toEqual({
      filePath: validBasicPath,
      line: 10,
      column: 2,
      endLine: -1,
      key: 'Person',
    } satisfies SourceLocation);
    expect(doc.relationships['worksFor'].location?.line).toBe(38);
    expect(doc.classes['Thing'].properties['name'].location?.line).toBe(13);
  });
});

describe('buildLineMap — production-line.aol.yaml (b)', () => {
  const { lineMap } = buildLineMap(productionLineContent, `${fixturesDir}/production-line.aol.yaml`);

  it.each([
    // generated from Python original
    [['metrics', 'throughput'], 203, 2, 'throughput'],
    [['standards', 'attainmentGrade'], 355, 2, 'attainmentGrade'],
    [['classes', 'Line', 'functions', 'get_top_takt_problems'], 52, 6, 'get_top_takt_problems'],
    [['classes', 'Line', 'properties', 'lineid'], 49, 6, 'lineid'],
    // flow mapping `{ type: string, required: true }` records at the `{`
    [['classes', 'Line', 'properties', 'lineid', 'type'], 49, 14, 'type'],
    // flow sequence `[Cycle]` records at the `[`
    [['metrics', 'throughput', 'facts', '0'], 207, 11, '0'],
    [['metrics', 'throughput', 'timeDimensions', '1'], 209, 20, '1'],
  ] as const)('locate(%j) → line %i column %i key %s', (p, line, column, key) => {
    const loc = lineMap.locate(...p);
    expect(loc?.line).toBe(line);
    expect(loc?.column).toBe(column);
    expect(loc?.key).toBe(key);
  });
});

describe('parseAolContent — production-line metrics/standards/functions', () => {
  const doc = parseAolContent(productionLineContent, `${fixturesDir}/production-line.aol.yaml`);

  it('parses metrics with structured references', () => {
    const throughput = doc.metrics['throughput'];
    expect(throughput.name).toBe('throughput');
    expect(throughput.displayName).toBe('产量');
    expect(throughput.facts).toEqual(['Cycle']);
    expect(throughput.judgedBy).toEqual(['attainmentGrade']);
    expect(throughput.aliases).toEqual(['产出量', '好品数']);
    expect(throughput.dimensions).toEqual(['Line', 'Station', 'Asset', 'Shift', 'ProductModel']);
    expect(throughput.timeDimensions).toEqual(['Shift.shiftdate', 'Cycle.starttime']);
    expect(throughput.derivedFrom).toEqual([]);
    expect(throughput.guidance).toContain('产量计算指南');
    // generated from Python original
    expect(throughput.location?.line).toBe(203);
    expect(throughput.location?.column).toBe(2);
  });

  it('parses standards', () => {
    const std = doc.standards['attainmentGrade'];
    expect(std.name).toBe('attainmentGrade');
    expect(std.displayName).toBeTruthy();
    expect(std.description).toBeTruthy();
    expect(std.definition).toBeTruthy();
    // generated from Python original
    expect(std.location?.line).toBe(355);
  });

  it('parses class-level functions', () => {
    const fn = doc.classes['Line'].functions['get_top_takt_problems'];
    expect(fn.name).toBe('get_top_takt_problems');
    expect(fn.displayName).toBe('获取产线top k的节拍问题动作组');
    expect(fn.definition).toContain('功能定义说明');
    // generated from Python original
    expect(fn.location?.line).toBe(52);
    expect(fn.location?.column).toBe(6);
  });

  it('parses flow-mapping property constraints', () => {
    const lineid = doc.classes['Line'].properties['lineid'];
    expect(lineid.typeRef).toBe('string');
    expect(lineid.required).toBe(true);
    // generated from Python original: flow map records at `{`
    expect(lineid.location?.line).toBe(49);
    expect(lineid.location?.column).toBe(6);
  });
});

describe('invalid YAML — Review Focus 1 (c)', () => {
  const dupContent = `ontology: dup.test
classes:
  A:
    description: first
ontology: dup.second
`;

  it('throws on duplicate keys (Python raises DuplicateKeyError)', () => {
    expect(() => parseAolContent(dupContent)).toThrow(/^Invalid YAML:/);
  });

  it('throws on syntactically invalid YAML (Python raises ScannerError)', () => {
    const tabContent = `ontology: x
\tclasses:
      Thing: {}
`;
    expect(() => parseAolContent(tabContent)).toThrow(/^Invalid YAML:/);
  });
});

describe('non-ASCII content line mapping — Review Focus 2 (d)', () => {
  // Chinese characters in values must not shift line/column of later nodes
  // (JS UTF-16 code-unit offsets vs Python character offsets agree for BMP).
  const cnContent = `ontology: cn.test
displayName: 组织本体 —— 中文名称
classes:
  Person:
    displayName: 人员（含中文，双字节）
    description: A person
relationships:
  knows:
    from: Person
    to: Person
`;

  it('locates nodes after Chinese text with Python-identical positions', () => {
    const { lineMap } = buildLineMap(cnContent, 'cn.aol.yaml');
    // generated from Python original
    expect(lineMap.locate('classes', 'Person')).toMatchObject({ line: 4, column: 2, key: 'Person' });
    expect(lineMap.locate('classes', 'Person', 'displayName')).toMatchObject({
      line: 5,
      column: 4,
      key: 'displayName',
    });
    expect(lineMap.locate('relationships', 'knows')).toMatchObject({ line: 8, column: 2, key: 'knows' });
    expect(lineMap.locate('relationships', 'knows', 'from')).toMatchObject({
      line: 9,
      column: 4,
      key: 'from',
    });
  });

  it('parses the Chinese document values intact', () => {
    const doc = parseAolContent(cnContent, 'cn.aol.yaml');
    expect(doc.displayName).toBe('组织本体 —— 中文名称');
    expect(doc.classes['Person'].displayName).toBe('人员（含中文，双字节）');
    expect(doc.relationships['knows'].cardinality).toBe('many-to-many');
  });
});

describe('empty and null content — Review Focus 3 (e)', () => {
  it('normalizes empty content to rawData {}', () => {
    const doc = parseAolContent('');
    expect(doc.rawData).toEqual({});
    expect(doc.ontology).toBe('');
    expect(doc.classes).toEqual({});
    expect(doc.relationships).toEqual({});
    expect(doc.location).toMatchObject({ line: 1, column: 0, key: '(root)' });
  });

  it('normalizes an explicit null root to rawData {}', () => {
    const doc = parseAolContent('null\n');
    expect(doc.rawData).toEqual({});
    expect(doc.ontology).toBe('');
  });

  it('defaults filePath to <content>', () => {
    const doc = parseAolContent('ontology: x');
    expect(doc.location?.filePath).toBe('<content>');
  });
});

describe('.aol.json files — Review Focus 4 (f)', () => {
  it('parses JSON with line -1 locations', () => {
    const dir = makeTempDir();
    const jsonPath = path.join(dir, 'basic.aol.json');
    writeFileSync(
      jsonPath,
      JSON.stringify({
        ontology: 'j.test',
        version: '1.0.0',
        classes: { Thing: { description: 't' } },
        relationships: {},
      }),
    );

    const doc = loadAolFile(jsonPath);
    expect(doc.ontology).toBe('j.test');
    expect(doc.version).toBe('1.0.0');
    expect(doc.classes['Thing'].description).toBe('t');
    expect(doc.classes['Thing'].location).toEqual({
      filePath: jsonPath,
      line: -1,
      column: -1,
      endLine: -1,
      key: 'classes.Thing',
    } satisfies SourceLocation);
    expect(doc.location).toMatchObject({ line: 1, column: 0, key: '(root)' });
  });
});

describe('loadAolFile errors (g)', () => {
  it('rejects unsupported extensions with the parser.py ValueError message', () => {
    const dir = makeTempDir();
    const txtPath = path.join(dir, 'foo.txt');
    writeFileSync(txtPath, 'ontology: x\n');
    let message = '';
    try {
      loadAolFile(txtPath);
    } catch (err) {
      message = (err as Error).message;
    }
    // verbatim from parser.py:
    //   f"Unsupported file format: {file_path.suffix}. "
    //   f"Expected .aol.yaml or .aol.json"
    expect(message).toBe('Unsupported file format: .txt. Expected .aol.yaml or .aol.json');
  });

  it('rejects missing files with the parser.py FileNotFoundError message', () => {
    const dir = makeTempDir();
    const missing = path.join(dir, 'nope.aol.yaml');
    let message = '';
    try {
      loadAolFile(missing);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toBe(`File not found: ${missing}`);
  });
});

describe('parseAolDocument — defaults and edge shapes', () => {
  it('uses fallback locations when no lineMap is given', () => {
    const doc = parseAolDocument(
      { ontology: 'raw.test', classes: { Thing: {} }, relationships: {} },
      'raw.aol.yaml',
    );
    expect(doc.ontology).toBe('raw.test');
    expect(doc.classes['Thing'].location).toEqual({
      filePath: 'raw.aol.yaml',
      line: -1,
      column: -1,
      endLine: -1,
      key: 'classes.Thing',
    } satisfies SourceLocation);
  });

  it('applies relationship cardinality and endpoint defaults', () => {
    const doc = parseAolContent(`ontology: d.test
relationships:
  bare: {}
  nullFrom:
    from: null
    to: null
  emptyFrom:
    from: []
    to: {}
`);
    expect(doc.relationships['bare'].cardinality).toBe('many-to-many');
    expect(doc.relationships['bare'].fromClass).toBe('');
    expect(doc.relationships['bare'].toClass).toBe('');
    expect(doc.relationships['nullFrom'].fromClass).toBe('');
    // Python `or ""`: empty list/dict are falsy → ''
    expect(doc.relationships['emptyFrom'].fromClass).toBe('');
    expect(doc.relationships['emptyFrom'].toClass).toBe('');
  });

  it('keeps non-empty array endpoints as-is for the R rules to flag', () => {
    // invalid_from_array.yaml parity: Python `or ""` keeps truthy arrays
    const doc = parseAolContent(`ontology: arr2.test
relationships:
  worksFor:
    from: [Person, Org]
    to: Person
`);
    expect(doc.relationships['worksFor'].fromClass).toEqual(['Person', 'Org']);
    expect(doc.relationships['worksFor'].toClass).toBe('Person');
  });

  it('honors instantiable / instantiableExplicit semantics', () => {
    const doc = parseAolContent(`ontology: i.test
classes:
  Implicit: {}
  Off:
    instantiable: false
  On:
    instantiable: true
`);
    expect(doc.classes['Implicit'].instantiable).toBe(true);
    expect(doc.classes['Implicit'].instantiableExplicit).toBe(false);
    expect(doc.classes['Off'].instantiable).toBe(false);
    expect(doc.classes['Off'].instantiableExplicit).toBe(true);
    expect(doc.classes['On'].instantiable).toBe(true);
    expect(doc.classes['On'].instantiableExplicit).toBe(true);
  });

  it('parses full-form imports and skips non-string non-dict entries', () => {
    const doc = parseAolContent(`ontology: imp.test
imports:
  - short.mod
  - module: full.mod
    version: '2.0'
    alias: F
    url: https://example.com/full.mod
  - 42
`);
    expect(doc.imports).toHaveLength(2);
    expect(doc.imports[0]).toMatchObject({ module: 'short.mod' });
    expect(doc.imports[1]).toMatchObject({
      module: 'full.mod',
      version: '2.0',
      alias: 'F',
      url: 'https://example.com/full.mod',
    });
    expect(doc.imports[1].location?.key).toBe('imports[1]');
  });

  it('parses nested array items constraints', () => {
    const doc = parseAolContent(`ontology: arr.test
classes:
  Thing:
    properties:
      tags:
        type: array
        unique: true
        minCount: 1
        items:
          type: string
          maxLength: 5
      level:
        type: string
        values: [low, high]
        default: low
`);
    const tags = doc.classes['Thing'].properties['tags'];
    expect(tags.typeRef).toBe('array');
    expect(tags.unique).toBe(true);
    expect(tags.minCount).toBe(1);
    expect(tags.items?.typeRef).toBe('string');
    expect(tags.items?.maxLength).toBe(5);
    // locate succeeds for the items path, so the key is the recorded 'items'
    // (same as Python: line_map.add(..., key_str='items')); the position is
    // the tags map's first token (`type:` on line 6 of the inline content).
    expect(tags.items?.location?.key).toBe('items');
    expect(tags.items?.location?.line).toBe(6);

    const level = doc.classes['Thing'].properties['level'];
    expect(level.values).toEqual(['low', 'high']);
    expect(level.default).toBe('low');
  });

  it('skips non-dict entries in classes/relationships/properties', () => {
    const doc = parseAolContent(`ontology: skip.test
classes:
  Good: {}
  Bad: null
relationships:
  ok:
    from: Good
    to: Good
  broken: 7
`);
    expect(Object.keys(doc.classes)).toEqual(['Good']);
    expect(Object.keys(doc.relationships)).toEqual(['ok']);
  });

  it('normalizes null metric/function text fields to defaults', () => {
    const doc = parseAolContent(`ontology: nulls.test
metrics:
  m1:
    facts: [Thing]
standards:
  s1: {}
`);
    expect(doc.metrics['m1'].displayName).toBe('');
    expect(doc.metrics['m1'].description).toBe('');
    expect(doc.metrics['m1'].guidance).toBe('');
    expect(doc.metrics['m1'].facts).toEqual(['Thing']);
    expect(doc.metrics['m1'].dimensions).toEqual([]);
    expect(doc.standards['s1'].definition).toBe('');
  });
});

describe('loadFixture helper', () => {
  it('loads valid_basic.yaml from the fixtures directory', () => {
    const doc = loadFixture('valid_basic.yaml');
    expect(doc.ontology).toBe('test.basic');
    expect(doc.location?.filePath).toBe(path.join(fixturesDir, 'valid_basic.yaml'));
  });
});

describe('dictList — Python `list(raw.get(k) or [])` coercion parity (carried fix)', () => {
  // Reference behavior replayed against CPython:
  //   list('Foo')            → ['F', 'o', 'o']
  //   list(3)                → TypeError: 'int' object is not iterable
  //   list(True)             → TypeError: 'bool' object is not iterable
  //   list({'a': 1, 'b': 2}) → ['a', 'b']
  //   3 or [] / False or []  → []
  it('expands a string scalar into single characters (facts: Foo)', () => {
    const doc = parseAolContent(`ontology: coerce.test
metrics:
  m1:
    facts: Foo
`);
    expect(doc.metrics['m1'].facts).toEqual(['F', 'o', 'o']);
  });

  it('expands a class-level string alias the same way (aliases: Ab)', () => {
    const doc = parseAolContent(`ontology: coerce.test
classes:
  Person:
    aliases: Ab
`);
    expect(doc.classes['Person'].aliases).toEqual(['A', 'b']);
  });

  it('throws TypeError on a non-iterable int (facts: 3)', () => {
    expect(() =>
      parseAolContent(`ontology: coerce.test
metrics:
  m1:
    facts: 3
`),
    ).toThrow(TypeError);
    expect(() =>
      parseAolContent(`ontology: coerce.test
metrics:
  m1:
    facts: 3
`),
    ).toThrow("'int' object is not iterable");
  });

  it('throws TypeError on a boolean (judgedBy: true)', () => {
    expect(() =>
      parseAolContent(`ontology: coerce.test
metrics:
  m1:
    judgedBy: true
`),
    ).toThrow("'bool' object is not iterable");
  });

  it('yields the keys of a mapping like list(dict) (dimensions: {a: 1, b: 2})', () => {
    const doc = parseAolContent(`ontology: coerce.test
metrics:
  m1:
    dimensions: { a: 1, b: 2 }
`);
    expect(doc.metrics['m1'].dimensions).toEqual(['a', 'b']);
  });

  it('treats falsy scalars as the empty list like Python `or []` (derivedFrom: false)', () => {
    const doc = parseAolContent(`ontology: coerce.test
metrics:
  m1:
    derivedFrom: false
`);
    expect(doc.metrics['m1'].derivedFrom).toEqual([]);
  });
});

describe('non-object document roots — deterministic root guard (T13 hardening ③)', () => {
  const GUARD_MESSAGE = 'Document root must be an object';

  it('parseAolContent throws the guard for scalar and array roots', () => {
    for (const content of ['42', 'hello world', '- 1\n- 2', 'oops line 42 nope']) {
      expect(() => parseAolContent(content)).toThrow(TypeError);
      expect(() => parseAolContent(content)).toThrow(GUARD_MESSAGE);
    }
  });

  it('parseAolDocument throws the guard for non-record raw values', () => {
    expect(() => parseAolDocument([] as unknown as Record<string, unknown>, 'x.aol.yaml')).toThrow(
      GUARD_MESSAGE,
    );
    expect(
      () => parseAolDocument('nope' as unknown as Record<string, unknown>, 'x.aol.yaml'),
    ).toThrow(GUARD_MESSAGE);
    expect(
      () => parseAolDocument(null as unknown as Record<string, unknown>, 'x.aol.yaml'),
    ).toThrow(GUARD_MESSAGE);
  });

  it('loadAolFile routes JSON array files through the guard', () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'array.aol.json');
    writeFileSync(file, '[1, 2]');
    expect(() => loadAolFile(file)).toThrow(GUARD_MESSAGE);
  });

  it('validateContent turns a non-object root into a single PARSE error finding', () => {
    const report = validateContent('- 1\n- 2');
    const findings = report.fileReports[0].findings;
    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('PARSE');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message).toBe(`Failed to parse content: ${GUARD_MESSAGE}`);
  });
});

describe('parseAolContent — aolVersion (advisory spec version)', () => {
  it('extracts aolVersion from the head', () => {
    const doc = parseAolContent('ontology: test.aolversion\naolVersion: 0.9.0\n');
    expect(doc.aolVersion).toBe('0.9.0');
  });

  it('leaves aolVersion undefined when the file does not declare it', () => {
    const doc = parseAolContent('ontology: test.aolversion\n');
    expect(doc.aolVersion).toBeUndefined();
  });
});

describe('parseAolContent — metric timeDimensions', () => {
  it('parses metric timeDimensions', () => {
    const doc = parseAolContent(
      'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n',
      't.aol.yaml',
    );
    expect(doc.metrics['sales'].timeDimensions).toEqual(['Order.orderDate']);
  });

  it('defaults timeDimensions to empty list', () => {
    const doc = parseAolContent(
      'ontology: t\nversion: 1.0.0\nclasses:\n  Order: {}\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n',
      't.aol.yaml',
    );
    expect(doc.metrics['sales'].timeDimensions).toEqual([]);
  });
});
