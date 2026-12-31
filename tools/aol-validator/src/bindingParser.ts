/**
 * Parser: load .aol.binding.yaml / .aol.binding.json files into
 * BindingDocument.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/binding_parser.py.
 * YAML loading reuses `buildLineMap` (the shared ruamel-`.lc` parity layer);
 * the Python `ImportError` fallback to plain PyYAML has no counterpart here
 * because the `yaml` package is a hard dependency. The Python helpers'
 * `dict`-section crash on non-mapping input (`.items()` AttributeError)
 * follows the established parser.ts convention: guarded to `{}` at the
 * call/loop sites so structural problems surface as findings, not crashes.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { SourceLocation } from './model.js';
import { LineInfoMap, buildLineMap } from './sourceMapping.js';
import { isRecord } from './typeGuards.js';
import { dictGet, dictOpt, fallbackLocation } from './parser.js';
import { newDict } from './utils.js';
import type {
  BindingDocument,
  BridgeDef,
  ClassBindingDef,
  ColumnDef,
  DatasourceDef,
  KeysDef,
  PropsDef,
  QueryDef,
  RelationshipBindingDef,
  ResourceDef,
  SourceTargetDef,
} from './bindingModel.js';

// ── Shared helpers (Python dict semantics) ──────────────────────────────────

/** `raw.get(key, {})` narrowed to a mapping; non-mappings behave as absent. */
function dictMap(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = dictGet<unknown>(raw, key, {});
  return isRecord(value) ? value : {};
}

/** `[str(v) for v in x] if isinstance(x, list) else []` (binding_parser.py idiom). */
function strList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}

/** `{str(k): str(v)}` for a mapping; absent/non-mapping stays omitted. */
function strMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const out = newDict<string>();
  for (const [k, v] of Object.entries(value)) {
    out[String(k)] = String(v);
  }
  return out;
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Load and parse a single .aol.binding.yaml or .aol.binding.json file.
 *
 * Throws (mirroring binding_parser.py):
 * - `File not found: {path}` if the file does not exist (FileNotFoundError).
 * - `Unsupported file format: {suffix}. Expected .aol.binding.yaml or
 *   .aol.binding.json` if the format is not recognised (ValueError).
 */
export function loadBindingFile(filePath: string): BindingDocument {
  const resolved = path.resolve(filePath);

  if (!existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  const suffix = path.extname(resolved).toLowerCase();
  const nameLower = path.basename(resolved).toLowerCase();

  let raw: Record<string, unknown>;
  let lineMap: LineInfoMap;

  // Precedence-critical: the `.aol.binding.` name test is ANDed with the
  // endswith checks (binding_parser.py:46-50).
  if (
    suffix === '.yaml' ||
    suffix === '.yml' ||
    (nameLower.includes('.aol.binding.') &&
      (nameLower.endsWith('.yaml') || nameLower.endsWith('.yml')))
  ) {
    ({ raw, lineMap } = loadYamlFile(resolved));
  } else if (
    suffix === '.json' ||
    (nameLower.includes('.aol.binding.') && nameLower.endsWith('.json'))
  ) {
    ({ raw, lineMap } = loadJsonFile(resolved));
  } else {
    throw new Error(
      `Unsupported file format: ${path.extname(resolved)}. ` +
        `Expected .aol.binding.yaml or .aol.binding.json`,
    );
  }

  return parseBindingDocument(raw, resolved, lineMap);
}

/** In-memory counterpart of loadBindingFile (no Python equivalent; brief contract). */
export function parseBindingContent(content: string, filePath = '<binding>'): BindingDocument {
  const { raw, lineMap } = buildLineMap(content, filePath);
  return parseBindingDocument(raw, filePath, lineMap);
}

/** Load a YAML file with line tracking (`_load_yaml`). */
function loadYamlFile(filePath: string): { raw: Record<string, unknown>; lineMap: LineInfoMap } {
  const content = readFileSync(filePath, 'utf-8');
  return buildLineMap(content, filePath);
}

/** Load a JSON file. Line numbers are not tracked for JSON in v1 (`_load_json`). */
function loadJsonFile(filePath: string): { raw: Record<string, unknown>; lineMap: LineInfoMap } {
  const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  return { raw, lineMap: new LineInfoMap(filePath) };
}

// ── Document parser ─────────────────────────────────────────────────────────

/**
 * Parse a raw dict into the internal BindingDocument model
 * (`parse_binding_document`).
 */
export function parseBindingDocument(
  raw: Record<string, unknown>,
  filePath: string,
  lineMap?: LineInfoMap,
): BindingDocument {
  // Deterministic root guard (T13 hardening ③) — mirror of parser.ts:
  // Python's non-dict root crash (`'binding' in 42` TypeError) becomes a
  // PARSE finding in the validate pipeline with this engine wording (M13),
  // so no entry point can leak `Cannot use 'in' operator …` messages.
  if (!isRecord(raw)) {
    throw new TypeError('Document root must be an object');
  }
  const map = lineMap ?? new LineInfoMap(filePath);

  const doc: BindingDocument = {
    binding: dictGet(raw, 'binding', ''),
    boundOntology: dictGet(raw, 'boundOntology', ''),
    boundOntologyVersion: dictGet(raw, 'boundOntologyVersion', ''),
    description: dictOpt<string>(raw, 'description'),
    datasources: parseDatasources(dictGet(raw, 'datasources', {}), filePath, map),
    classBindings: parseClassBindings(dictGet(raw, 'classBindings', {}), filePath, map),
    relationshipBindings: parseRelationshipBindings(
      dictGet(raw, 'relationshipBindings', {}),
      filePath,
      map,
    ),
    rawData: raw,
    location: { filePath, line: 1, column: 0, endLine: -1, key: '(root)' },
  };

  return doc;
}

// ── Datasource parsing ──────────────────────────────────────────────────────

/** Parse the `datasources` section (`_parse_datasources`). */
function parseDatasources(
  rawDs: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
): Record<string, DatasourceDef> {
  const datasources = newDict<DatasourceDef>();
  for (const [name, entry] of Object.entries(rawDs)) {
    if (!isRecord(entry)) {
      continue;
    }
    const loc = lineMap.locate('datasources', name) ?? fallbackLocation(filePath, `datasources.${name}`);

    // `connection`: None unless the value is a plain string.
    const connectionRaw = dictOpt<string>(entry, 'connection');
    const connection = typeof connectionRaw === 'string' ? connectionRaw : undefined;

    const ds: DatasourceDef = {
      name,
      type: dictGet(entry, 'type', 'rdbms'),
      description: dictOpt<string>(entry, 'description'),
      connection,
      tables: {},
      views: {},
      queries: {},
      location: loc,
    };

    // Parse tables, views, queries
    ds.tables = parseResourceMap(
      dictMap(entry, 'tables'),
      filePath,
      lineMap,
      ['datasources', name, 'tables'],
    );
    ds.views = parseResourceMap(
      dictMap(entry, 'views'),
      filePath,
      lineMap,
      ['datasources', name, 'views'],
    );
    ds.queries = parseQueries(
      dictMap(entry, 'queries'),
      filePath,
      lineMap,
      ['datasources', name, 'queries'],
    );

    datasources[name] = ds;
  }
  return datasources;
}

/** Parse a `tables` or `views` map (`_parse_resource_map`). */
function parseResourceMap(
  rawMap: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, ResourceDef> {
  const resources = newDict<ResourceDef>();
  for (const [name, entry] of Object.entries(rawMap)) {
    if (!isRecord(entry)) {
      continue;
    }
    const resPath = [...basePath, name];
    const loc = lineMap.locate(...resPath) ?? fallbackLocation(filePath, resPath.join('.'));
    resources[name] = {
      name,
      description: dictOpt<string>(entry, 'description'),
      keys: parseKeys(dictGet<unknown>(entry, 'keys', null), filePath, lineMap, [...resPath, 'keys']),
      columns: parseColumns(
        dictMap(entry, 'columns'),
        filePath,
        lineMap,
        [...resPath, 'columns'],
      ),
      location: loc,
    };
  }
  return resources;
}

/** Parse a `queries` map (`_parse_queries`). */
function parseQueries(
  rawMap: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, QueryDef> {
  const queries = newDict<QueryDef>();
  for (const [name, entry] of Object.entries(rawMap)) {
    if (!isRecord(entry)) {
      continue;
    }
    const qPath = [...basePath, name];
    const loc = lineMap.locate(...qPath) ?? fallbackLocation(filePath, qPath.join('.'));
    queries[name] = {
      name,
      description: dictOpt<string>(entry, 'description'),
      sql: dictGet(entry, 'sql', ''),
      keys: parseKeys(dictGet<unknown>(entry, 'keys', null), filePath, lineMap, [...qPath, 'keys']),
      columns: parseColumns(dictMap(entry, 'columns'), filePath, lineMap, [...qPath, 'columns']),
      location: loc,
    };
  }
  return queries;
}

// ── Keys parsing ────────────────────────────────────────────────────────────

/** Parse a `keys` block, normalising `primary` to `string[]` (`_parse_keys`). */
function parseKeys(
  rawKeys: unknown,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): KeysDef | undefined {
  if (!isRecord(rawKeys)) {
    return undefined;
  }

  const loc = lineMap.locate(...basePath) ?? fallbackLocation(filePath, basePath.join('.'));

  const primaryRaw = dictGet<unknown>(rawKeys, 'primary', []);
  let primary: string[];
  if (typeof primaryRaw === 'string') {
    primary = [primaryRaw];
  } else if (Array.isArray(primaryRaw)) {
    primary = strList(primaryRaw);
  } else {
    primary = [];
  }

  return {
    primary,
    display: dictOpt<string>(rawKeys, 'display'),
    incremental: dictOpt<string>(rawKeys, 'incremental'),
    location: loc,
  };
}

// ── Columns parsing ─────────────────────────────────────────────────────────

/** Parse a `columns` map (`_parse_columns`). */
function parseColumns(
  rawCols: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, ColumnDef> {
  const columns = newDict<ColumnDef>();
  for (const [name, entry] of Object.entries(rawCols)) {
    if (!isRecord(entry)) {
      continue;
    }
    const colPath = [...basePath, name];
    const loc = lineMap.locate(...colPath) ?? fallbackLocation(filePath, colPath.join('.'));
    columns[name] = {
      type: dictOpt<string>(entry, 'type'),
      description: dictOpt<string>(entry, 'description'),
      location: loc,
    };
  }
  return columns;
}

// ── Class bindings parsing ──────────────────────────────────────────────────

/** Parse the `classBindings` section (`_parse_class_bindings`). */
function parseClassBindings(
  rawCb: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
): Record<string, ClassBindingDef> {
  const bindings = newDict<ClassBindingDef>();
  for (const [className, entry] of Object.entries(rawCb)) {
    if (!isRecord(entry)) {
      continue;
    }
    const cbPath = ['classBindings', className];
    const loc = lineMap.locate(...cbPath) ?? fallbackLocation(filePath, `classBindings.${className}`);

    const mappings = newDict<string | null>();
    const rawMappings = dictGet<unknown>(entry, 'mappings', {});
    if (isRecord(rawMappings)) {
      for (const [propName, colName] of Object.entries(rawMappings)) {
        // Value passes through unchanged; `null` marks an explicit
        // exclusion and is distinct from an absent key.
        mappings[propName] = colName === undefined ? null : (colName as string | null);
      }
    }

    bindings[className] = {
      className,
      source: dictGet(entry, 'source', ''),
      description: dictOpt<string>(entry, 'description'),
      keys: parseKeys(dictGet<unknown>(entry, 'keys', null), filePath, lineMap, [...cbPath, 'keys']),
      mappings,
      location: loc,
    };
  }
  return bindings;
}

// ── Relationship bindings parsing ───────────────────────────────────────────

/** Parse the `relationshipBindings` section (`_parse_relationship_bindings`). */
function parseRelationshipBindings(
  rawRb: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
): Record<string, RelationshipBindingDef> {
  const bindings = newDict<RelationshipBindingDef>();
  for (const [relName, entry] of Object.entries(rawRb)) {
    if (!isRecord(entry)) {
      continue;
    }
    const rbPath = ['relationshipBindings', relName];
    const loc =
      lineMap.locate(...rbPath) ?? fallbackLocation(filePath, `relationshipBindings.${relName}`);

    bindings[relName] = {
      relationshipName: relName,
      source: parseSourceTarget(
        dictGet<unknown>(entry, 'source', null),
        filePath,
        lineMap,
        [...rbPath, 'source'],
      ),
      target: parseSourceTarget(
        dictGet<unknown>(entry, 'target', null),
        filePath,
        lineMap,
        [...rbPath, 'target'],
      ),
      bridge: parseBridge(
        dictGet<unknown>(entry, 'bridge', null),
        filePath,
        lineMap,
        [...rbPath, 'bridge'],
      ),
      props: parseProps(
        dictGet<unknown>(entry, 'props', null),
        filePath,
        lineMap,
        [...rbPath, 'props'],
      ),
      location: loc,
    };
  }
  return bindings;
}

/** Parse a `source` or `target` block in a relationship binding (`_parse_source_target`). */
function parseSourceTarget(
  rawSt: unknown,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): SourceTargetDef | undefined {
  if (!isRecord(rawSt)) {
    return undefined;
  }

  const loc = lineMap.locate(...basePath) ?? fallbackLocation(filePath, basePath.join('.'));

  const parsed: SourceTargetDef = {
    className: dictGet(rawSt, 'class', ''),
    datasource: dictGet(rawSt, 'datasource', ''),
    keys: strList(dictGet<unknown>(rawSt, 'keys', [])),
    joinOn: strList(dictGet<unknown>(rawSt, 'joinOn', [])),
    location: loc,
  };
  const toValueMap = strMap(dictGet<unknown>(rawSt, 'toValueMap', undefined));
  const fromValueMap = strMap(dictGet<unknown>(rawSt, 'fromValueMap', undefined));
  if (toValueMap !== undefined) parsed.toValueMap = toValueMap;
  if (fromValueMap !== undefined) parsed.fromValueMap = fromValueMap;
  return parsed;
}

/** Parse a `bridge` block in a relationship binding (`_parse_bridge`). */
function parseBridge(
  rawBridge: unknown,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): BridgeDef | undefined {
  if (!isRecord(rawBridge)) {
    return undefined;
  }

  const loc = lineMap.locate(...basePath) ?? fallbackLocation(filePath, basePath.join('.'));

  return {
    datasource: dictGet(rawBridge, 'datasource', ''),
    sourceJoinOn: strList(dictGet<unknown>(rawBridge, 'sourceJoinOn', [])),
    targetJoinOn: strList(dictGet<unknown>(rawBridge, 'targetJoinOn', [])),
    location: loc,
  };
}

/** Parse an edge-property `props` block in a relationship binding (`_parse_props`). */
function parseProps(
  rawProps: unknown,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): PropsDef | undefined {
  if (!isRecord(rawProps)) {
    return undefined;
  }

  const loc = lineMap.locate(...basePath) ?? fallbackLocation(filePath, basePath.join('.'));

  const mappings = newDict<string>();
  const rawMappings = dictGet<unknown>(rawProps, 'mappings', {});
  if (isRecord(rawMappings)) {
    for (const [propName, colName] of Object.entries(rawMappings)) {
      if (colName !== null) {
        mappings[propName] = String(colName);
      }
    }
  }

  return {
    datasource: dictGet(rawProps, 'datasource', ''),
    mappings,
    location: loc,
  };
}
