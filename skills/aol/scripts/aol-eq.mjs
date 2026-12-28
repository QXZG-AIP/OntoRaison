#!/usr/bin/env node
/**
 * Semantic comparator for AOL ontology / data-binding documents.
 *
 * Usage:
 *   node aol-eq.mjs --kind {ontology|binding} <local> <remote>
 *
 * Exit codes:
 *   0  documents are equivalent
 *   1  documents differ (one diff path per line on stdout)
 *   2  parse failure or bad usage
 *   3  runtime dependency (the `yaml` parser) is unavailable
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Lists whose order carries no meaning. Sorted before comparing. */
const SET_LIKE_KEYS = new Set([
  'imports',
  'judgedBy',
  'dimensions',
  'timeDimensions',
  'facts',
  'joinOn',
  'columns',
  'primary',
  'display',
  'incremental',
]);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function anchorsFor(repoRoot) {
  return [
    pathToFileURL(path.join(repoRoot, 'tools', 'aol-validator', 'dist', 'index.js')),
    pathToFileURL(path.join(repoRoot, 'package.json')),
  ];
}

/**
 * The installer drops `.ontology-checkout` next to the copied skill so a script
 * living in `~/.claude/skills/aol/scripts/` can still resolve the
 * checkout's `yaml` dependency.
 */
function pathFromMarker(rel) {
  const marker = fileURLToPath(new URL(rel, import.meta.url));
  if (!existsSync(marker)) {
    return undefined;
  }
  const text = readFileSync(marker, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  return text[0];
}

function markerRepoRoot() {
  return pathFromMarker('../.ontology-checkout');
}

function loadYaml() {
  // Prefer the copy the validator already resolves: it is a declared dependency
  // of @ontology/aol-validator, so it exists whenever the validator is built.
  // Fall back to the workspace root, then to the checkout a launcher or the
  // installer marker points at.
  const anchors = [
    new URL('../../../tools/aol-validator/dist/index.js', import.meta.url),
    new URL('../../../package.json', import.meta.url),
  ];
  const fromEnv = process.env.ONTOLOGY_REPO_ROOT?.trim();
  if (fromEnv) {
    anchors.push(...anchorsFor(fromEnv));
  }
  const marked = markerRepoRoot();
  if (marked) {
    anchors.push(...anchorsFor(marked));
  }
  for (const anchor of anchors) {
    try {
      return createRequire(anchor)('yaml');
    } catch {
      // Try the next anchor.
    }
  }
  return null;
}

function fail(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  let kind;
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--kind') {
      kind = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--kind=')) {
      kind = arg.slice('--kind='.length);
    } else if (arg.startsWith('-')) {
      fail(`unknown option ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  if (kind !== 'ontology' && kind !== 'binding') {
    fail('--kind must be "ontology" or "binding"');
  }
  if (positional.length !== 2) {
    fail('expected exactly two file arguments: <local> <remote>');
  }
  return { kind, localPath: positional[0], remotePath: positional[1] };
}

function loadDocument(YAML, filePath) {
  const text = readFileSync(filePath, 'utf8');
  const doc = filePath.toLowerCase().endsWith('.json') ? JSON.parse(text) : YAML.parse(text);
  if (!isPlainObject(doc)) {
    throw new Error(`top-level document of ${filePath} must be a mapping`);
  }
  return doc;
}

/**
 * A null or empty `mappings` block is the same absence: the serializer drops it,
 * so keeping it would report a phantom difference. Explicit identity mappings
 * are intentionally NOT stripped — the serializer keeps them, and stripping
 * would mask a real mapping change.
 */
function normalizeBinding(doc) {
  if (!isPlainObject(doc.classBindings)) {
    return;
  }
  for (const binding of Object.values(doc.classBindings)) {
    if (!isPlainObject(binding) || !Object.hasOwn(binding, 'mappings')) {
      continue;
    }
    const mappings = binding.mappings;
    if (mappings === null || (isPlainObject(mappings) && Object.keys(mappings).length === 0)) {
      delete binding.mappings;
    }
  }
}

/** `imports` shorthand and the serializer's omitted `cardinality` default. */
function normalizeOntology(doc) {
  if (Array.isArray(doc.imports)) {
    doc.imports = doc.imports.map((item) => (typeof item === 'string' ? { module: item } : item));
  }
  if (isPlainObject(doc.relationships)) {
    for (const rel of Object.values(doc.relationships)) {
      if (isPlainObject(rel) && rel.cardinality === undefined) {
        rel.cardinality = 'many-to-many';
      }
    }
  }
}

/** Stable JSON text so set-like sorting does not depend on key insertion order. */
function stableStringify(node) {
  if (Array.isArray(node)) {
    return `[${node.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (isPlainObject(node)) {
    const parts = Object.keys(node)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(node[key])}`);
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(node ?? null);
}

function canon(node, key) {
  if (Array.isArray(node)) {
    const items = node.map((item) => canon(item, key));
    if (SET_LIKE_KEYS.has(key)) {
      items.sort((a, b) => {
        const left = stableStringify(a);
        const right = stableStringify(b);
        return left < right ? -1 : left > right ? 1 : 0;
      });
    }
    return items;
  }
  if (!isPlainObject(node)) {
    return node;
  }
  const out = {};
  for (const [childKey, childValue] of Object.entries(node)) {
    if (childValue === null || childValue === undefined || childValue === '') {
      continue;
    }
    if (Array.isArray(childValue) && childValue.length === 0) {
      continue;
    }
    if (isPlainObject(childValue) && Object.keys(childValue).length === 0) {
      continue;
    }
    if ((childKey === 'required' || childKey === 'unique') && childValue === false) {
      continue;
    }
    if (childKey === 'keys' && isPlainObject(childValue) && typeof childValue.primary === 'string') {
      out[childKey] = canon({ ...childValue, primary: [childValue.primary] }, childKey);
      continue;
    }
    out[childKey] = canon(childValue, childKey);
  }
  return out;
}

/** Collapse a subtree to the paths a human needs to see. */
function leaves(node, path) {
  if (isPlainObject(node) && Object.keys(node).length > 0) {
    return Object.entries(node).flatMap(([key, value]) => leaves(value, `${path}.${key}`));
  }
  return [path];
}

/** Every path in `node`, each suffixed so the side of the asymmetry is explicit. */
function leavesWithSide(node, path, suffix) {
  return leaves(node, path).map((leaf) => `${leaf}${suffix}`);
}

function diff(left, right, path, out) {
  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of [...keys].sort()) {
      const child = `${path}.${key}`;
      if (!Object.hasOwn(left, key)) {
        out.push(...leavesWithSide(right[key], child, ' (only remote)'));
      } else if (!Object.hasOwn(right, key)) {
        out.push(...leavesWithSide(left[key], child, ' (only local)'));
      } else {
        diff(left[key], right[key], child, out);
      }
    }
    return;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      out.push(`${path} (length ${left.length} != ${right.length})`);
      return;
    }
    for (let i = 0; i < left.length; i += 1) {
      diff(left[i], right[i], `${path}[${i}]`, out);
    }
    return;
  }
  if (typeof left !== typeof right) {
    out.push(`${path} (type ${typeof left} != ${typeof right})`);
    return;
  }
  if (left !== right) {
    out.push(path);
  }
}

function main() {
  const { kind, localPath, remotePath } = parseArgs(process.argv.slice(2));
  const YAML = loadYaml();
  if (!YAML) {
    process.stderr.write(
      'error: cannot resolve the "yaml" parser; run `npm run build:validator` first\n',
    );
    process.exit(3);
  }

  let local;
  let remote;
  try {
    local = loadDocument(YAML, localPath);
    remote = loadDocument(YAML, remotePath);
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }

  if (kind === 'binding') {
    normalizeBinding(local);
    normalizeBinding(remote);
  } else {
    normalizeOntology(local);
    normalizeOntology(remote);
  }

  const canonicalLocal = canon(local, null);
  const canonicalRemote = canon(remote, null);

  if (stableStringify(canonicalLocal) === stableStringify(canonicalRemote)) {
    process.stdout.write('EQUAL\n');
    process.exit(0);
  }

  const out = [];
  diff(canonicalLocal, canonicalRemote, '$', out);
  process.stdout.write(`${out.join('\n')}\n`);
  process.exit(1);
}

main();
