import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(import.meta.dirname, 'aol-eq.mjs');
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const VENDORED_ONTOLOGY = path.resolve(
  import.meta.dirname,
  '../subskills/agent-ontology-language/references/production-line.aol.yaml',
);

/** Run the comparator and return { status, stdout, stderr }. */
function run(kind, local, remote) {
  const result = spawnSync(process.execPath, [SCRIPT, '--kind', kind, local, remote], {
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function scratch(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'aol-eq-'));
  const written = {};
  for (const [name, content] of Object.entries(files)) {
    written[name] = path.join(dir, name);
    writeFileSync(written[name], content, 'utf8');
  }
  return written;
}

const ONTOLOGY_A = `ontology: t.a
version: 1.0.0
imports: [Shared]
classes:
  C:
    displayName: 类
    properties:
      id: { type: string, required: false }
relationships:
  r1: { from: C, to: C }
`;

/** Same semantic document: reordered keys, explicit import form, defaults present. */
const ONTOLOGY_B = `version: 1.0.0
imports:
  - module: Shared
classes:
  C:
    displayName: 类
    properties:
      id: { type: string }
relationships:
  r1:
    from: C
    to: C
    cardinality: many-to-many
ontology: t.a
`;

test('identical ontology files compare equal', () => {
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'b.aol.yaml': ONTOLOGY_A });
  const result = run('ontology', files['a.aol.yaml'], files['b.aol.yaml']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'EQUAL');
});

test('ontology normalizations treat shorthand, defaults and key order as equal', () => {
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'b.aol.yaml': ONTOLOGY_B });
  const result = run('ontology', files['a.aol.yaml'], files['b.aol.yaml']);
  assert.equal(result.status, 0, result.stdout);
});

test('timeDimensions order is not significant', () => {
  const withMetric = (timeDimensions) => `ontology: t.a
version: 1.0.0
classes:
  C:
    properties:
      startedAt: { type: datetime }
      closedAt: { type: datetime }
metrics:
  M:
    displayName: 指标
    description: 描述
    guidance: 指南
    facts: [C]
    dimensions: [C]
    timeDimensions: [${timeDimensions}]
`;
  const files = scratch({
    'a.aol.yaml': withMetric('C.startedAt, C.closedAt'),
    'b.aol.yaml': withMetric('C.closedAt, C.startedAt'),
  });
  const result = run('ontology', files['a.aol.yaml'], files['b.aol.yaml']);
  assert.equal(result.status, 0, result.stdout);
});

test('a changed property type reports the differing path', () => {
  const changed = ONTOLOGY_A.replace('type: string', 'type: integer');
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'b.aol.yaml': changed });
  const result = run('ontology', files['a.aol.yaml'], files['b.aol.yaml']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\$\.classes\.C\.properties\.id\.type/);
});

test('a class present on one side only is reported with its side', () => {
  const extra = ONTOLOGY_A.replace(
    'relationships:',
    '  D:\n    displayName: 另一个类\nrelationships:',
  );
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'b.aol.yaml': extra });
  const result = run('ontology', files['a.aol.yaml'], files['b.aol.yaml']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\$\.classes\.D\.displayName \(only remote\)/);
});

test('binding normalizations: single primary string, class order, empty mappings', () => {
  const base = `binding: t.a.pg
boundOntology: t.a
boundOntologyVersion: 1.0.0
datasources:
  db: { type: rdbms, connection: c1 }
classBindings:
  C:
    source: db.tables.c
    keys: { primary: id }
    mappings: { id: id }
  D:
    source: db.tables.d
    mappings: {}
`;
  const reordered = `binding: t.a.pg
boundOntology: t.a
boundOntologyVersion: 1.0.0
datasources:
  db: { type: rdbms, connection: c1 }
classBindings:
  D:
    source: db.tables.d
  C:
    keys: { primary: [id] }
    mappings: { id: id }
    source: db.tables.c
`;
  const files = scratch({ 'a.aol.binding.yaml': base, 'b.aol.binding.yaml': reordered });
  const result = run('binding', files['a.aol.binding.yaml'], files['b.aol.binding.yaml']);
  assert.equal(result.status, 0, result.stdout);
});

test('explicit identity mappings are not treated as removable', () => {
  const withMapping = `binding: t.a.pg
boundOntology: t.a
boundOntologyVersion: 1.0.0
datasources:
  db: { type: rdbms, connection: c1 }
classBindings:
  C:
    source: db.tables.c
    mappings: { id: id }
`;
  const withoutMapping = withMapping.replace('    mappings: { id: id }\n', '');
  const files = scratch({
    'a.aol.binding.yaml': withMapping,
    'b.aol.binding.yaml': withoutMapping,
  });
  const result = run('binding', files['a.aol.binding.yaml'], files['b.aol.binding.yaml']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\$\.classBindings\.C\.mappings/);
});

test('unparseable YAML exits 2 with an error on stderr', () => {
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'bad.aol.yaml': 'a: [1\n' });
  const result = run('ontology', files['a.aol.yaml'], files['bad.aol.yaml']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^error: /);
});

test('a non-mapping root is a parse failure', () => {
  const files = scratch({ 'a.aol.yaml': ONTOLOGY_A, 'list.aol.yaml': '- one\n- two\n' });
  const result = run('ontology', files['a.aol.yaml'], files['list.aol.yaml']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /top-level document .* must be a mapping/);
});

test('bad usage exits 2', () => {
  const result = run('sideways', 'a', 'b');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--kind must be/);
});

test('the vendored example files compare equal to themselves', () => {
  const binding = path.resolve(
    import.meta.dirname,
    '../subskills/aol-data-binding/references/erp.pg.aol.binding.yaml',
  );
  assert.equal(run('ontology', VENDORED_ONTOLOGY, VENDORED_ONTOLOGY).status, 0);
  assert.equal(run('binding', binding, binding).status, 0);
});

/** Copy the script into an isolated skill-shaped tree and run it there. */
function copyScript(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  const scripts = path.join(dir, 'scripts');
  mkdirSync(scripts);
  const copied = path.join(scripts, 'aol-eq.mjs');
  cpSync(SCRIPT, copied);
  return { dir, copied };
}

function runCopy(script, env) {
  return spawnSync(process.execPath, [script, '--kind', 'ontology', VENDORED_ONTOLOGY, VENDORED_ONTOLOGY], {
    encoding: 'utf8',
    env,
  });
}

test('a copied script resolves yaml via ../.ontology-checkout', () => {
  const { dir, copied } = copyScript('aol-eq-copy-');
  writeFileSync(path.join(dir, '.ontology-checkout'), `${REPO_ROOT}\n`);
  const env = { ...process.env };
  delete env.ONTOLOGY_REPO_ROOT;
  const result = runCopy(copied, env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'EQUAL');
});

test('a copied script resolves yaml via ONTOLOGY_REPO_ROOT', () => {
  const { copied } = copyScript('aol-eq-env-');
  const result = runCopy(copied, { ...process.env, ONTOLOGY_REPO_ROOT: REPO_ROOT });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'EQUAL');
});

test('a copied script without a repo anchor exits 3', () => {
  const { copied } = copyScript('aol-eq-none-');
  const env = { ...process.env };
  delete env.ONTOLOGY_REPO_ROOT;
  const result = runCopy(copied, env);
  assert.equal(result.status, 3);
  assert.match(result.stderr, /yaml/);
});
