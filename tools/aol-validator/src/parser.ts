/**
 * Parser: load .aol.yaml / .aol.json files into the internal AolDocument model.
 *
 * TypeScript port of $PY/src/aol_validator/parser.py — function-by-function
 * (load_aol_file / _load_yaml / _load_json / parse_document / _parse_imports /
 * _parse_classes / _parse_relationships / _parse_property_constraints /
 * _parse_single_property_constraint / _parse_functions / _parse_standards /
 * _parse_metrics), preserving type coercions, defaults, and error messages.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  AolDocument,
  ClassDef,
  FunctionDef,
  ImportDef,
  IndividualDef,
  MetricDef,
  PropertyConstraint,
  RelationshipDef,
  SourceLocation,
  StandardDef,
} from './model.js';
import { buildLineMap, LineInfoMap } from './sourceMapping.js';
import { isRecord } from './typeGuards.js';
import { newDict } from './utils.js';

// ── Shared helpers (Python dict semantics) ──────────────────────────────────

/** `raw.get(key, default)` — key presence decides, value returned as-is. */
export function dictGet<T>(raw: Record<string, unknown>, key: string, defaultValue: T): T {
  return key in raw ? (raw[key] as T) : defaultValue;
}

/** `raw.get(key)` with Python `None` mapped to `undefined` (TS optional fields). */
export function dictOpt<T>(raw: Record<string, unknown>, key: string): T | undefined {
  const value = raw[key];
  return value === null || value === undefined ? undefined : (value as T);
}

/** `raw.get(key, '')` normalized so explicit YAML nulls behave like the default. */
function dictStr(raw: Record<string, unknown>, key: string, defaultValue = ''): string {
  const value = dictGet(raw, key, defaultValue);
  return value === null || value === undefined ? defaultValue : (value as string);
}

/**
 * `list(raw.get(key) or [])` for the list-valued model fields — full Python
 * coercion fidelity: falsy → `[]`, arrays copy, strings expand to single
 * characters, mappings yield their keys, and non-iterable scalars raise
 * TypeError (e.g. `list(3)` → "'int' object is not iterable") so the caller
 * records a PARSE finding instead of silently accepting bad input.
 */
function dictList(raw: Record<string, unknown>, key: string): string[] {
  const value = raw[key];
  if (!value) return [];
  if (Array.isArray(value)) return [...value];
  if (typeof value === 'string') return [...value];
  if (isRecord(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) return Object.keys(value);
  }
  const pyType =
    typeof value === 'number'
      ? Number.isInteger(value)
        ? 'int'
        : 'float'
      : typeof value === 'boolean'
        ? 'bool'
        : Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
  throw new TypeError(`'${pyType}' object is not iterable`);
}

/**
 * Python `value or ""` — unlike JS `||`, empty arrays/objects are falsy in
 * Python and coerce to `''`; non-empty truthy values (e.g. arrays in invalid
 * fixtures) pass through unchanged for the R rules to flag.
 */
function orEmptyString(value: unknown): string {
  if (Array.isArray(value)) return value.length === 0 ? '' : (value as unknown as string);
  if (isRecord(value)) return Object.keys(value).length === 0 ? '' : (value as unknown as string);
  return (value || '') as string;
}

export function fallbackLocation(filePath: string, key: string): SourceLocation {
  return { filePath, line: -1, column: -1, endLine: -1, key };
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Load and parse a single .aol.yaml or .aol.json file.
 *
 * Throws (mirroring parser.py):
 * - `File not found: {path}` if the file does not exist (FileNotFoundError).
 * - `Unsupported file format: {suffix}. Expected .aol.yaml or .aol.json`
 *   if the file format is not recognised (ValueError).
 */
export function loadAolFile(filePath: string): AolDocument {
  const resolved = path.resolve(filePath);

  if (!existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }

  const suffix = path.extname(resolved).toLowerCase();
  const nameLower = path.basename(resolved).toLowerCase();

  let raw: Record<string, unknown>;
  let lineMap: LineInfoMap;

  if (suffix === '.yaml' || suffix === '.yml' || nameLower.includes('.aol.yaml')) {
    ({ raw, lineMap } = loadYaml(resolved));
  } else if (suffix === '.json' || nameLower.includes('.aol.json')) {
    ({ raw, lineMap } = loadJson(resolved));
  } else {
    throw new Error(
      `Unsupported file format: ${path.extname(resolved)}. ` +
        `Expected .aol.yaml or .aol.json`,
    );
  }

  return parseAolDocument(raw, resolved, lineMap);
}

/** In-memory counterpart of loadAolFile (no Python equivalent; brief contract). */
export function parseAolContent(content: string, filePath = '<content>'): AolDocument {
  const { raw, lineMap } = buildLineMap(content, filePath);
  return parseAolDocument(raw, filePath, lineMap);
}

/** Load a YAML file with line tracking (`_load_yaml` / `build_line_map_from_yaml`). */
function loadYaml(filePath: string): { raw: Record<string, unknown>; lineMap: LineInfoMap } {
  const content = readFileSync(filePath, 'utf-8');
  return buildLineMap(content, filePath);
}

/** Load a JSON file. Line numbers are not tracked for JSON in v1 (`_load_json`). */
function loadJson(filePath: string): { raw: Record<string, unknown>; lineMap: LineInfoMap } {
  const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  return { raw, lineMap: new LineInfoMap(filePath) };
}

// ── Document parser ─────────────────────────────────────────────────────────

/**
 * Parse a raw dict into the internal AolDocument model (`parse_document`).
 */
export function parseAolDocument(
  raw: Record<string, unknown>,
  filePath: string,
  lineMap?: LineInfoMap,
): AolDocument {
  // Deterministic root guard (T13 hardening ③): the Python original crashes
  // on a non-dict root with an AttributeError inside `.get()` (the validate
  // pipeline lands it as a PARSE finding; the message text is an M13
  // engine-wording difference). Throwing here keeps every entry point
  // (`loadAolFile` / `parseAolContent`) free of V8-internal messages like
  // `Cannot use 'in' operator …`, which callers could mis-map to a bogus
  // YAML line number or echo whole scalar payloads back.
  if (!isRecord(raw)) {
    throw new TypeError('Document root must be an object');
  }
  const map = lineMap ?? new LineInfoMap(filePath);

  const importsRaw = dictGet(raw, 'imports', []);
  const classesRaw = dictGet(raw, 'classes', {});
  const relationshipsRaw = dictGet(raw, 'relationships', {});
  const metricsRaw = dictGet(raw, 'metrics', {});
  const standardsRaw = dictGet(raw, 'standards', {});
  const individualsRaw = dictGet(raw, 'individuals', {});

  const doc: AolDocument = {
    ontology: dictStr(raw, 'ontology'),
    version: dictOpt<string>(raw, 'version'),
    aolVersion: dictOpt<string>(raw, 'aolVersion'),
    description: dictOpt<string>(raw, 'description'),
    displayName: dictOpt<string>(raw, 'displayName'),
    imports: parseImports(Array.isArray(importsRaw) ? importsRaw : [], filePath),
    classes: parseClasses(isRecord(classesRaw) ? classesRaw : {}, filePath, map),
    relationships: parseRelationships(
      isRecord(relationshipsRaw) ? relationshipsRaw : {},
      filePath,
      map,
    ),
    metrics: parseMetrics(isRecord(metricsRaw) ? metricsRaw : {}, filePath, map, ['metrics']),
    standards: parseStandards(
      isRecord(standardsRaw) ? standardsRaw : {},
      filePath,
      map,
      ['standards'],
    ),
    individuals: parseIndividuals(
      isRecord(individualsRaw) ? individualsRaw : {},
      filePath,
      map,
      ['individuals'],
    ),
    location: { filePath, line: 1, column: 0, endLine: -1, key: '(root)' },
    rawData: raw,
  };

  return doc;
}

// ── Import parsing ──────────────────────────────────────────────────────────

/** Parse the `imports` array (`_parse_imports`). */
function parseImports(rawImports: unknown[], filePath: string): ImportDef[] {
  const imports: ImportDef[] = [];
  rawImports.forEach((entry, i) => {
    const loc = fallbackLocation(filePath, `imports[${i}]`);
    if (typeof entry === 'string') {
      imports.push({ module: entry, location: loc });
    } else if (isRecord(entry)) {
      imports.push({
        module: dictStr(entry, 'module'),
        version: dictOpt<string>(entry, 'version'),
        alias: dictOpt<string>(entry, 'alias'),
        url: dictOpt<string>(entry, 'url'),
        location: loc,
      });
    }
    // Other entry types are silently skipped, as in Python.
  });
  return imports;
}

// ── Class parsing ───────────────────────────────────────────────────────────

/** Parse the `classes` section (`_parse_classes`). */
function parseClasses(
  rawClasses: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
): Record<string, ClassDef> {
  const classes = newDict<ClassDef>();
  for (const [name, raw] of Object.entries(rawClasses)) {
    if (!isRecord(raw)) continue;
    const loc = lineMap.locate('classes', name) ?? fallbackLocation(filePath, `classes.${name}`);
    const propertiesRaw = dictGet(raw, 'properties', {});
    const functionsRaw = dictGet(raw, 'functions', {});
    classes[name] = {
      name,
      instantiable: dictGet(raw, 'instantiable', true) as boolean,
      instantiableExplicit: 'instantiable' in raw,
      description: dictOpt<string>(raw, 'description'),
      displayName: dictOpt<string>(raw, 'displayName'),
      aliases: dictList(raw, 'aliases'),
      labels: dictList(raw, 'labels'),
      properties: parsePropertyConstraints(
        isRecord(propertiesRaw) ? propertiesRaw : {},
        filePath,
        lineMap,
        ['classes', name, 'properties'],
      ),
      functions: parseFunctions(
        isRecord(functionsRaw) ? functionsRaw : {},
        filePath,
        lineMap,
        ['classes', name, 'functions'],
      ),
      location: loc,
    };
  }
  return classes;
}

// ── Relationship parsing ────────────────────────────────────────────────────

/** Parse the `relationships` section (`_parse_relationships`). */
function parseRelationships(
  rawRels: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
): Record<string, RelationshipDef> {
  const rels = newDict<RelationshipDef>();
  for (const [name, raw] of Object.entries(rawRels)) {
    if (!isRecord(raw)) continue;
    const loc =
      lineMap.locate('relationships', name) ??
      fallbackLocation(filePath, `relationships.${name}`);
    const propertiesRaw = dictGet(raw, 'properties', {});

    rels[name] = {
      name,
      // Python: raw.get("from") or "" — truthy non-strings (e.g. non-empty
      // arrays in invalid fixtures) are kept as-is for the R rules to flag.
      fromClass: orEmptyString(raw['from']),
      toClass: orEmptyString(raw['to']),
      cardinality: dictGet(raw, 'cardinality', 'many-to-many') as string,
      description: dictOpt<string>(raw, 'description'),
      displayName: dictOpt<string>(raw, 'displayName'),
      labels: dictList(raw, 'labels'),
      properties: parsePropertyConstraints(
        isRecord(propertiesRaw) ? propertiesRaw : {},
        filePath,
        lineMap,
        ['relationships', name, 'properties'],
      ),
      location: loc,
    };
  }
  return rels;
}

// ── Property constraints ────────────────────────────────────────────────────

/** Parse a `properties` block into a dict of PropertyConstraint (`_parse_property_constraints`). */
function parsePropertyConstraints(
  rawProps: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, PropertyConstraint> {
  const props = newDict<PropertyConstraint>();
  for (const [name, raw] of Object.entries(rawProps)) {
    if (!isRecord(raw)) continue;
    const propPath = [...basePath, name];
    const loc = lineMap.locate(...propPath) ?? fallbackLocation(filePath, propPath.join('.'));
    props[name] = parseSinglePropertyConstraint(raw, filePath, lineMap, propPath, loc);
  }
  return props;
}

/** Parse a single property constraint dict (`_parse_single_property_constraint`). */
function parseSinglePropertyConstraint(
  raw: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
  location: SourceLocation,
): PropertyConstraint {
  let items: PropertyConstraint | undefined;
  if ('items' in raw && isRecord(raw['items'])) {
    const itemsPath = [...basePath, 'items'];
    const itemsLoc =
      lineMap.locate(...itemsPath) ?? fallbackLocation(filePath, itemsPath.join('.'));
    items = parseSinglePropertyConstraint(raw['items'], filePath, lineMap, itemsPath, itemsLoc);
  }

  return {
    typeRef: dictOpt<string>(raw, 'type'),
    required: dictGet(raw, 'required', false) as boolean,
    minVal: dictOpt<number>(raw, 'min'),
    maxVal: dictOpt<number>(raw, 'max'),
    minLength: dictOpt<number>(raw, 'minLength'),
    maxLength: dictOpt<number>(raw, 'maxLength'),
    pattern: dictOpt<string>(raw, 'pattern'),
    values: dictOpt<unknown[]>(raw, 'values'),
    items,
    unique: dictGet(raw, 'unique', false) as boolean,
    minCount: dictOpt<number>(raw, 'minCount'),
    maxCount: dictOpt<number>(raw, 'maxCount'),
    default: dictOpt<unknown>(raw, 'default'),
    description: dictOpt<string>(raw, 'description'),
    location,
  };
}

// ── Functions ───────────────────────────────────────────────────────────────

/** Parse a `functions` block (`_parse_functions`). */
function parseFunctions(
  rawFunctions: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, FunctionDef> {
  const functions = newDict<FunctionDef>();
  for (const [name, raw] of Object.entries(rawFunctions)) {
    if (!isRecord(raw)) continue;
    const funcPath = [...basePath, name];
    const loc = lineMap.locate(...funcPath) ?? fallbackLocation(filePath, funcPath.join('.'));
    functions[name] = {
      name,
      displayName: dictStr(raw, 'displayName'),
      description: dictStr(raw, 'description'),
      definition: dictStr(raw, 'definition'),
      location: loc,
    };
  }
  return functions;
}

/** Parse the top-level `standards` registry (`_parse_standards`). */
function parseStandards(
  rawStandards: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, StandardDef> {
  const standards = newDict<StandardDef>();
  for (const [name, raw] of Object.entries(rawStandards)) {
    if (!isRecord(raw)) continue;
    const stdPath = [...basePath, name];
    const loc = lineMap.locate(...stdPath) ?? fallbackLocation(filePath, stdPath.join('.'));
    standards[name] = {
      name,
      displayName: dictStr(raw, 'displayName'),
      description: dictStr(raw, 'description'),
      definition: dictStr(raw, 'definition'),
      labels: dictList(raw, 'labels'),
      location: loc,
    };
  }
  return standards;
}

/** Parse the top-level `individuals` registry. */
function parseIndividuals(
  rawIndividuals: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, IndividualDef> {
  const individuals = newDict<IndividualDef>();
  for (const [name, raw] of Object.entries(rawIndividuals)) {
    if (!isRecord(raw)) continue;
    const indPath = [...basePath, name];
    const loc = lineMap.locate(...indPath) ?? fallbackLocation(filePath, indPath.join('.'));
    const propsRaw = dictGet(raw, 'properties', {});
    individuals[name] = {
      name,
      typeRef: dictStr(raw, 'type'),
      displayName: dictOpt<string>(raw, 'displayName'),
      description: dictOpt<string>(raw, 'description'),
      aliases: dictList(raw, 'aliases'),
      labels: dictList(raw, 'labels'),
      properties: isRecord(propsRaw) ? propsRaw : {},
      location: loc,
    };
  }
  return individuals;
}

/** Parse the top-level `metrics` block (`_parse_metrics`). */
function parseMetrics(
  rawMetrics: Record<string, unknown>,
  filePath: string,
  lineMap: LineInfoMap,
  basePath: string[],
): Record<string, MetricDef> {
  const metrics = newDict<MetricDef>();
  for (const [name, raw] of Object.entries(rawMetrics)) {
    if (!isRecord(raw)) continue;
    const metricPath = [...basePath, name];
    const loc = lineMap.locate(...metricPath) ?? fallbackLocation(filePath, metricPath.join('.'));
    metrics[name] = {
      name,
      displayName: dictStr(raw, 'displayName'),
      description: dictStr(raw, 'description'),
      guidance: dictStr(raw, 'guidance'),
      facts: dictList(raw, 'facts'),
      dimensions: dictList(raw, 'dimensions'),
      timeDimensions: dictList(raw, 'timeDimensions'),
      derivedFrom: dictList(raw, 'derivedFrom'),
      judgedBy: dictList(raw, 'judgedBy'),
      aliases: dictList(raw, 'aliases'),
      labels: dictList(raw, 'labels'),
      location: loc,
    };
  }
  return metrics;
}
