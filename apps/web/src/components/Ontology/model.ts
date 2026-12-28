import { isMap, isPair, isScalar, isSeq, parseDocument, visit } from 'yaml';
import {
  ONTOLOGY_CARDINALITY_SET,
  ONTOLOGY_PRIMITIVE_TYPE_SET,
} from 'librechat-data-provider';
import type { Document, Node, Pair, ParsedNode, YAMLMap, YAMLSeq } from 'yaml';
import { isValidOntologyIdentifier, isValidOntologyModuleName } from './issues';
import { metricIssues } from './metric/validate';

interface StringMap {
  [key: string]: unknown;
}

export interface OntologyClass {
  name: string;
  displayName: string;
  /** AOL v0.9.0 term aliases. They are search metadata, not identifiers. */
  aliases?: string[];
  /** AOL labels (domains): grouping/filter metadata, not identifiers. */
  labels?: string[];
  description: string;
  abstract: boolean;
  instantiable: boolean;
  propertyCount: number;
  functionCount: number;
  external: boolean;
}

export interface OntologyMetadata {
  ontology: string;
  version: string;
  displayName: string;
  description: string;
}

export interface OntologyDataProperty {
  id: string;
  name: string;
  owner: string;
  datatype: string;
  values: string[];
  description: string;
  required: boolean;
}

export type OntologyRelationshipKind = 'relationship' | 'inheritance';

export interface OntologyRelationship {
  id: string;
  name: string;
  definitionName: string;
  displayName: string;
  from: string;
  to: string;
  cardinality: string;
  description: string;
  properties?: OntologyRelationshipProperty[];
  kind: OntologyRelationshipKind;
  /** AOL labels (domains): grouping/filter metadata, not identifiers. */
  labels?: string[];
}

/** A property carried by an instantiated relationship edge (AOL v0.9.0). */
export interface OntologyRelationshipProperty {
  name: string;
  datatype: string;
  description: string;
  required: boolean;
}

export interface OntologyFunction {
  id: string;
  name: string;
  owner: string;
  displayName: string;
  description: string;
  definition: string;
}

export type OntologyMetricReferenceField =
  | 'facts'
  | 'dimensions'
  | 'timeDimensions'
  | 'derivedFrom'
  | 'judgedBy';

export const ONTOLOGY_METRIC_REFERENCE_FIELDS: readonly OntologyMetricReferenceField[] = [
  'facts',
  'dimensions',
  'timeDimensions',
  'derivedFrom',
  'judgedBy',
];

/** Top-level AOL metric (v0.7.0): references classes, other metrics and standards by name. */
export interface OntologyMetric {
  id: string;
  name: string;
  displayName: string;
  aliases?: string[];
  /** AOL labels (domains): grouping/filter metadata, not identifiers. */
  labels?: string[];
  description: string;
  guidance: string;
  facts: string[];
  /** Class names or `Class.prop` references. */
  dimensions: string[];
  /** date/datetime data property references (`Class.prop`). */
  timeDimensions: string[];
  derivedFrom: string[];
  judgedBy: string[];
}

/** Top-level AOL evaluation standard (v0.7.0). */
export interface OntologyStandard {
  id: string;
  name: string;
  displayName: string;
  description: string;
  definition: string;
  /** AOL labels (domains): grouping/filter metadata, not identifiers. */
  labels?: string[];
}

/** Top-level AOL named individual (v0.10.0). `properties` is a value map, not constraints. */
export interface OntologyIndividual {
  id: string;
  name: string;
  displayName: string;
  typeRef: string;
  description: string;
  aliases: string[];
  labels: string[];
  properties: Record<string, unknown>;
}

/** Counts of pre-v0.7.0 layouts (class-level metrics, metric-embedded standards). */
export interface OntologyLegacyMetrics {
  classMetrics: number;
  embeddedStandards: number;
}

export interface OntologyModel {
  metadata: OntologyMetadata;
  classes: OntologyClass[];
  properties: OntologyDataProperty[];
  relationships: OntologyRelationship[];
  functions: OntologyFunction[];
  metrics: OntologyMetric[];
  standards: OntologyStandard[];
  individuals: OntologyIndividual[];
  legacyMetrics: OntologyLegacyMetrics;
  error: string | null;
}

export type OntologyMetadataUpdate = OntologyMetadata;

export interface OntologyClassUpdate {
  name: string;
  displayName: string;
  /** Omit to leave the existing aliases untouched; an empty list removes them. */
  aliases?: readonly string[];
  /** Omit to leave the existing labels untouched; an empty list removes them. */
  labels?: readonly string[];
  description: string;
  abstract: boolean;
  instantiable: boolean;
}

export interface OntologyDataPropertyUpdate {
  name: string;
  datatype: string;
  values: string[];
  description: string;
  required: boolean;
}

export interface OntologyRelationshipUpdate {
  name: string;
  displayName: string;
  from: string;
  to: string;
  description: string;
  cardinality: string;
  /** Omit to leave the existing labels untouched; an empty list removes them. */
  labels?: readonly string[];
}

export interface OntologyDefinitionUpdate {
  name: string;
  displayName: string;
  description: string;
  definition: string;
}

export interface OntologyStandardUpdate extends OntologyDefinitionUpdate {
  /** Omit to leave the existing labels untouched; an empty list removes them. */
  labels?: readonly string[];
}

export interface OntologyIndividualUpdate {
  name: string;
  displayName: string;
  typeRef: string;
  description: string;
  aliases: readonly string[];
  labels: readonly string[];
  properties: Record<string, unknown>;
}

export interface OntologyMetricUpdate {
  name: string;
  displayName: string;
  /** Omit to leave the existing aliases untouched; an empty list removes them. */
  aliases?: readonly string[];
  /** Omit to leave the existing labels untouched; an empty list removes them. */
  labels?: readonly string[];
  description: string;
  guidance: string;
}

export interface OntologyMutationResult {
  source: string;
  name: string;
}

export class OntologyModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OntologyModelError';
  }
}

function asStringMap(value: unknown): StringMap | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as StringMap;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function countMapEntries(value: unknown): number {
  return Object.keys(asStringMap(value) ?? {}).length;
}

function readDatatype(value: unknown): string {
  const definition = asStringMap(value);
  if (!definition) {
    return 'undefined';
  }
  const type = readString(definition.type) || 'undefined';
  if (type !== 'array') {
    return type;
  }
  const itemType = readString(asStringMap(definition.items)?.type);
  return itemType ? `array<${itemType}>` : type;
}

function parseRelationships(rawRelationships: StringMap): OntologyRelationship[] {
  const relationships: OntologyRelationship[] = [];
  for (const [definitionName, rawDefinition] of Object.entries(rawRelationships)) {
    const definition = asStringMap(rawDefinition);
    if (!definition) {
      continue;
    }
    const cardinality = readString(definition.cardinality);
    const displayName = readString(definition.displayName);
    const description = readString(definition.description);
    const properties = Object.entries(asStringMap(definition.properties) ?? {}).map(
      ([name, rawProperty]) => {
        const property = asStringMap(rawProperty);
        return {
          name,
          datatype: readDatatype(rawProperty),
          description: readString(property?.description),
          required: property?.required === true,
        };
      },
    );
    if (Array.isArray(definition.pairs)) {
      let pairIndex = 0;
      for (const rawPair of definition.pairs) {
        const pair = asStringMap(rawPair);
        const from = readString(pair?.from);
        const to = readString(pair?.to);
        if (!from || !to) {
          continue;
        }
        relationships.push({
          id: `relationship:${definitionName}:${pairIndex}`,
          name: definitionName,
          definitionName,
          displayName,
          from,
          to,
          cardinality: readString(pair?.cardinality) || cardinality,
          description: readString(pair?.description) || description,
          properties,
          kind: 'relationship',
          labels: readStrings(definition.labels),
        });
        pairIndex += 1;
      }
      continue;
    }

    const fromNames = readStrings(definition.from);
    const toNames = readStrings(definition.to);
    let edgeIndex = 0;
    for (const from of fromNames) {
      for (const to of toNames) {
        relationships.push({
          id: `relationship:${definitionName}:${edgeIndex}`,
          name: definitionName,
          definitionName,
          displayName,
          from,
          to,
          cardinality,
          description,
          properties,
          kind: 'relationship',
          labels: readStrings(definition.labels),
        });
        edgeIndex += 1;
      }
    }
  }
  return relationships;
}

function emptyOntologyModel(error: string): OntologyModel {
  return {
    metadata: { ontology: '', version: '', displayName: '', description: '' },
    classes: [],
    properties: [],
    relationships: [],
    functions: [],
    metrics: [],
    standards: [],
    individuals: [],
    legacyMetrics: { classMetrics: 0, embeddedStandards: 0 },
    error,
  };
}

function parseMetrics(rawMetrics: StringMap): OntologyMetric[] {
  return Object.entries(rawMetrics).map(([name, rawMetric]) => {
    const definition = asStringMap(rawMetric) ?? {};
    return {
      id: `metric:${name}`,
      name,
      displayName: readString(definition.displayName),
      aliases: readStrings(definition.aliases),
      labels: readStrings(definition.labels),
      description: readString(definition.description),
      guidance: readString(definition.guidance),
      facts: readStrings(definition.facts),
      dimensions: readStrings(definition.dimensions),
      timeDimensions: readStrings(definition.timeDimensions),
      derivedFrom: readStrings(definition.derivedFrom),
      judgedBy: readStrings(definition.judgedBy),
    };
  });
}

function parseStandards(rawStandards: StringMap): OntologyStandard[] {
  return Object.entries(rawStandards).map(([name, rawStandard]) => {
    const definition = asStringMap(rawStandard) ?? {};
    return {
      id: `standard:${name}`,
      name,
      displayName: readString(definition.displayName),
      description: readString(definition.description),
      definition: readString(definition.definition),
      labels: readStrings(definition.labels),
    };
  });
}

function parseIndividuals(rawIndividuals: StringMap): OntologyIndividual[] {
  return Object.entries(rawIndividuals).map(([name, rawIndividual]) => {
    const definition = asStringMap(rawIndividual) ?? {};
    return {
      id: `individual:${name}`,
      name,
      displayName: readString(definition.displayName) || name,
      typeRef: readString(definition.type),
      description: readString(definition.description),
      aliases: readStrings(definition.aliases),
      labels: readStrings(definition.labels),
      properties: asStringMap(definition.properties) ?? {},
    };
  });
}

function countEmbeddedStandards(rawMetrics: StringMap): number {
  return Object.values(rawMetrics).reduce<number>(
    (total, rawMetric) => total + countMapEntries(asStringMap(rawMetric)?.standards),
    0,
  );
}

export function parseOntology(source: string): OntologyModel {
  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    return emptyOntologyModel(document.errors[0].message);
  }

  const root = asStringMap(document.toJS() as unknown);
  if (!root) {
    return emptyOntologyModel('The YAML root must be an object.');
  }
  const rawClasses = asStringMap(root.classes) ?? {};
  const metadata: OntologyMetadata = {
    ontology: readString(root.ontology),
    version: readString(root.version),
    displayName: readString(root.displayName),
    description: readString(root.description),
  };
  const classes: OntologyClass[] = [];
  const properties: OntologyDataProperty[] = [];
  const relationships: OntologyRelationship[] = [];
  const functions: OntologyFunction[] = [];
  const rawMetrics = asStringMap(root.metrics) ?? {};
  const legacyMetrics: OntologyLegacyMetrics = {
    classMetrics: 0,
    embeddedStandards: countEmbeddedStandards(rawMetrics),
  };
  for (const [name, rawDefinition] of Object.entries(rawClasses)) {
    const definition = asStringMap(rawDefinition) ?? {};
    const rawProperties = asStringMap(definition.properties) ?? {};
    const rawFunctions = asStringMap(definition.functions) ?? {};
    const rawClassMetrics = asStringMap(definition.metrics) ?? {};
    legacyMetrics.classMetrics += countMapEntries(rawClassMetrics);
    legacyMetrics.embeddedStandards += countEmbeddedStandards(rawClassMetrics);
    classes.push({
      name,
      displayName: readString(definition.displayName),
      aliases: readStrings(definition.aliases),
      labels: readStrings(definition.labels),
      description: readString(definition.description),
      abstract: definition.abstract === true,
      instantiable: definition.instantiable !== false,
      propertyCount: countMapEntries(rawProperties),
      functionCount: countMapEntries(rawFunctions),
      external: false,
    });
    for (const [propertyName, rawProperty] of Object.entries(rawProperties)) {
      const property = asStringMap(rawProperty);
      properties.push({
        id: `property:${name}:${propertyName}`,
        name: propertyName,
        owner: name,
        datatype: readDatatype(rawProperty),
        values: readStrings(property?.values),
        description: readString(property?.description),
        required: property?.required === true,
      });
    }
    for (const [functionName, rawFunction] of Object.entries(rawFunctions)) {
      const functionDefinition = asStringMap(rawFunction) ?? {};
      functions.push({
        id: `function:${name}:${functionName}`,
        name: functionName,
        owner: name,
        displayName: readString(functionDefinition.displayName),
        description: readString(functionDefinition.description),
        definition: readString(functionDefinition.definition),
      });
    }
    const parents = readStrings(definition.subclassOf);
    for (let index = 0; index < parents.length; index++) {
      relationships.push({
        id: `inheritance:${name}:${index}`,
        name: 'subclassOf',
        definitionName: 'subclassOf',
        displayName: '',
        from: name,
        to: parents[index],
        cardinality: '',
        description: '',
        properties: [],
        kind: 'inheritance',
      });
    }
  }
  relationships.push(...parseRelationships(asStringMap(root.relationships) ?? {}));

  const classNames = new Set(classes.map((item) => item.name));
  for (const relationship of relationships) {
    for (const name of [relationship.from, relationship.to]) {
      if (classNames.has(name)) {
        continue;
      }
      classNames.add(name);
      classes.push({
        name,
        displayName: '',
        aliases: [],
        labels: [],
        description: '',
        abstract: false,
        instantiable: true,
        propertyCount: 0,
        functionCount: 0,
        external: true,
      });
    }
  }

  return {
    metadata,
    classes,
    properties,
    relationships,
    functions,
    metrics: parseMetrics(rawMetrics),
    standards: parseStandards(asStringMap(root.standards) ?? {}),
    individuals: parseIndividuals(asStringMap(root.individuals) ?? {}),
    legacyMetrics,
    error: null,
  };
}

export type EditableOntologyDocument = Document.Parsed<ParsedNode, true>;

export function parseEditableDocument(source: string): Document.Parsed<ParsedNode, true> {
  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    throw new OntologyModelError(document.errors[0].message);
  }
  if (!isMap(document.contents)) {
    throw new OntologyModelError('The YAML root must be an object.');
  }
  return document;
}

export function getMap(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
): YAMLMap | null {
  const value = document.getIn(path, true);
  return isMap(value) ? value : null;
}

function ensureMap(document: Document.Parsed<ParsedNode, true>, path: string[]): YAMLMap {
  const existing = getMap(document, path);
  if (existing) {
    return existing;
  }
  document.setIn(path, document.createNode({}));
  const created = getMap(document, path);
  if (!created) {
    throw new OntologyModelError(`Could not create ${path.join('.')}.`);
  }
  return created;
}

export function pairKey(pair: Pair): string {
  return isScalar(pair.key) && typeof pair.key.value === 'string' ? pair.key.value : '';
}

function nearestPairKey(path: readonly (Document | Node | Pair)[]): string {
  for (let index = path.length - 1; index >= 0; index--) {
    const item = path[index];
    if (isPair(item)) {
      return pairKey(item);
    }
  }
  return '';
}

/** Returns the replacement reference, or null to drop it from the list. */
type ReferenceRewrite = (value: string) => string | null;

/** Rewrites name references inside top-level `metrics.<name>.<field>` lists. */
function rewriteMetricReferences(
  document: Document.Parsed<ParsedNode, true>,
  fields: readonly OntologyMetricReferenceField[],
  rewrite: ReferenceRewrite,
): void {
  const metrics = getMap(document, ['metrics']);
  if (!metrics) {
    return;
  }
  for (const metricPair of metrics.items) {
    if (!isMap(metricPair.value)) {
      continue;
    }
    for (const field of fields) {
      const node = metricPair.value.get(field, true);
      if (isScalar(node) && typeof node.value === 'string') {
        const next = rewrite(node.value);
        if (next === null) {
          metricPair.value.delete(field);
        } else {
          node.value = next;
        }
        continue;
      }
      if (!isSeq(node)) {
        continue;
      }
      node.items = node.items.filter((item) => {
        if (!isScalar(item) || typeof item.value !== 'string') {
          return true;
        }
        const next = rewrite(item.value);
        if (next === null) {
          return false;
        }
        item.value = next;
        return true;
      });
    }
  }
}

function renameExact(originalName: string, nextName: string): ReferenceRewrite {
  return (value) => (value === originalName ? nextName : value);
}

function dropExact(name: string): ReferenceRewrite {
  return (value) => (value === name ? null : value);
}

function renameClassReferences(
  document: Document.Parsed<ParsedNode, true>,
  originalName: string,
  nextName: string,
): void {
  const referenceKeys = new Set(['from', 'to', 'subclassOf', 'type', 'items']);
  visit(document, {
    Scalar: (key, node, path) => {
      if (
        key === 'key' ||
        node.value !== originalName ||
        !referenceKeys.has(nearestPairKey(path))
      ) {
        return;
      }
      node.value = nextName;
    },
  });
  rewriteMetricReferences(document, ['facts'], renameExact(originalName, nextName));
  rewriteMetricReferences(document, ['dimensions', 'timeDimensions'], (value) => {
    if (value === originalName) {
      return nextName;
    }
    return value.startsWith(`${originalName}.`)
      ? `${nextName}${value.slice(originalName.length)}`
      : value;
  });
}

const TERM_SECTIONS = ['classes', 'relationships', 'metrics', 'standards', 'individuals'] as const;

export type OntologyTermSection = (typeof TERM_SECTIONS)[number];

/** R10: classes, relationships, metrics, standards and individuals share one namespace. */
function termSectionOf(
  document: Document.Parsed<ParsedNode, true>,
  name: string,
): OntologyTermSection | null {
  return TERM_SECTIONS.find((section) => getMap(document, [section])?.has(name)) ?? null;
}

function assertTermNameAvailable(
  document: Document.Parsed<ParsedNode, true>,
  name: string,
  section: OntologyTermSection,
): void {
  const existing = termSectionOf(document, name);
  if (existing && existing !== section) {
    throw new OntologyModelError(`Name “${name}” is already used in ${existing}.`);
  }
}

function uniqueTermName(document: Document.Parsed<ParsedNode, true>, baseName: string): string {
  if (!termSectionOf(document, baseName)) {
    return baseName;
  }
  let index = 2;
  while (termSectionOf(document, `${baseName}${index}`)) {
    index += 1;
  }
  return `${baseName}${index}`;
}

/**
 * Keep one property field per line. Property maps are where an ontology carries
 * most of its semantic detail, so flow style becomes difficult to scan once a
 * class has more than a handful of properties.
 */
function formatPropertyMapsBlock(properties: YAMLMap | null): void {
  if (!properties) {
    return;
  }
  for (const item of properties.items) {
    if (!isMap(item.value)) {
      continue;
    }
    item.value.flow = false;
    const itemsNode = item.value.get('items', true);
    if (isMap(itemsNode)) {
      itemsNode.flow = false;
    }
  }
}

/** Keep metric reference lists compact: `facts: [Cycle]`. */
function markMetricReferencesFlow(metrics: YAMLMap | null): void {
  for (const metricPair of metrics?.items ?? []) {
    if (!isMap(metricPair.value)) {
      continue;
    }
    for (const field of ONTOLOGY_METRIC_REFERENCE_FIELDS) {
      const node = metricPair.value.get(field, true);
      if (isSeq(node)) {
        node.flow = true;
      }
    }
  }
}

function formatOntologyDocument(document: Document.Parsed<ParsedNode, true>): void {
  markMetricReferencesFlow(getMap(document, ['metrics']));
  const classes = getMap(document, ['classes']);
  if (!classes) {
    return;
  }
  for (const classPair of classes.items) {
    const className = pairKey(classPair);
    if (!className) {
      continue;
    }
    formatPropertyMapsBlock(getMap(document, ['classes', className, 'properties']));
  }
}

export function serialize(document: Document.Parsed<ParsedNode, true>): string {
  formatOntologyDocument(document);
  return document.toString({ lineWidth: 0 });
}

/** Pretty-print AOL YAML with compact property maps (same style used after graph edits). */
export function formatOntologyYaml(source: string): string {
  return serialize(parseEditableDocument(source));
}

function createFlowMapNode(
  document: Document.Parsed<ParsedNode, true>,
  value: Record<string, unknown>,
) {
  return document.createNode(value, { flow: true });
}

function requireName(name: string, label: string): string {
  const normalized = name.trim();
  if (!normalized) {
    throw new OntologyModelError(`${label} is required.`);
  }
  return normalized;
}

/** AOL `termName`: same pattern the schema enforces, including the datatype-keyword ban. */
function requireTermName(name: string, label: string): string {
  const normalized = requireName(name, label);
  if (!isValidOntologyIdentifier(normalized)) {
    throw new OntologyModelError(`${label} “${normalized}” is not a valid term name.`);
  }
  return normalized;
}

function findPair(map: YAMLMap, name: string): Pair | null {
  return map.items.find((item) => pairKey(item) === name) ?? null;
}

function setOptionalString(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  value: string,
): void {
  const normalized = value.trim();
  if (normalized) {
    document.setIn(path, normalized);
  } else {
    document.deleteIn(path);
  }
}

/**
 * Writes a key the AOL schema always lists as present, even when blank. Only
 * safe for plain string keys without a minimum length (description/definition/
 * guidance); displayName is minLength 1 and goes through `setDisplayName`.
 */
function setRequiredString(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  value: string,
): void {
  document.setIn(path, value.trim());
}

/**
 * Writes a displayName only when the incoming value is non-blank. AOL requires
 * displayName to be minLength 1, so clearing the field keeps the current value
 * instead of writing `""` or dropping the key — the two shapes the schema
 * rejects (`iii` / `iiiii` in the reported YAML).
 */
function setDisplayName(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  value: string,
): void {
  const normalized = value.trim();
  if (normalized) {
    document.setIn(path, normalized);
  }
}

/** Trims, drops blanks and duplicates (AOL requires unique, non-empty aliases). */
export function normalizeAliases(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

/**
 * Writes `aliases` as a flow sequence. AOL rejects `aliases: []`, so an empty
 * list removes the key instead.
 */
function setOptionalAliases(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  values: readonly string[] | undefined,
): void {
  if (values === undefined) {
    return;
  }
  const aliases = normalizeAliases(values);
  if (aliases.length === 0) {
    document.deleteIn(path);
    return;
  }
  const node = document.createNode(aliases) as YAMLSeq;
  node.flow = true;
  document.setIn(path, node);
}

/**
 * Trims, drops blanks and duplicates. Same normalization as aliases: the schema
 * requires unique, non-empty label strings (`minItems: 1`, `uniqueItems: true`).
 * The parser keeps raw whitespace, but the editor normalizes before writing so a
 * user cannot accidentally create an invisible label.
 */
export function normalizeLabels(values: readonly string[]): string[] {
  return normalizeAliases(values);
}

/**
 * Writes `labels` as a flow sequence. AOL rejects `labels: []`, so an empty list
 * removes the key instead.
 */
function setOptionalLabels(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  values: readonly string[] | undefined,
): void {
  if (values === undefined) {
    return;
  }
  const labels = normalizeLabels(values);
  if (labels.length === 0) {
    document.deleteIn(path);
    return;
  }
  const node = document.createNode(labels) as YAMLSeq;
  node.flow = true;
  document.setIn(path, node);
}

/**
 * Adds one label (domain) to several classes in a single pass. Existing labels
 * are kept, classes that already carry the label are left untouched, and only
 * the `labels` key is written, so nothing else in a class definition changes.
 */
export function addOntologyLabelToClasses(
  source: string,
  classNames: readonly string[],
  label: string,
): string {
  const [domain] = normalizeLabels([label]);
  if (!domain) {
    throw new OntologyModelError('Domain name cannot be blank.');
  }
  const document = parseEditableDocument(source);
  const classes = getMap(document, ['classes']);
  if (!classes) {
    throw new OntologyModelError('The ontology has no classes section.');
  }
  const data = document.toJS() as { classes?: Record<string, { labels?: unknown }> } | null;
  for (const name of classNames) {
    const pair = findPair(classes, name);
    if (!pair || !isScalar(pair.key)) {
      continue;
    }
    const existing = readStrings(data?.classes?.[name]?.labels);
    if (existing.includes(domain)) {
      continue;
    }
    setOptionalLabels(document, ['classes', name, 'labels'], [...existing, domain]);
  }
  return serialize(document);
}

export function updateOntologyMetadata(source: string, update: OntologyMetadataUpdate): string {
  const document = parseEditableDocument(source);
  const ontology = update.ontology.trim();
  if (ontology && !isValidOntologyModuleName(ontology)) {
    throw new OntologyModelError(`ontology “${ontology}” is not a valid module name.`);
  }
  setOptionalString(document, ['ontology'], update.ontology);
  setOptionalString(document, ['version'], update.version);
  setOptionalString(document, ['displayName'], update.displayName);
  setOptionalString(document, ['description'], update.description);
  return serialize(document);
}

/** `1.0.0` becomes `1.0.1`. The last numeric segment is incremented. */
export function bumpOntologyPatchVersion(version: string): string {
  const trimmed = version.trim();
  const parts = trimmed.split('.');
  const last = parts[parts.length - 1] ?? '';
  if (/^\d+$/.test(last)) {
    parts[parts.length - 1] = String(Number(last) + 1);
    return parts.join('.');
  }
  return trimmed ? `${trimmed}.1` : '0.0.1';
}

function compareNumericVersions(a: string, b: string): number {
  const left = a.split('.').map((part) => {
    const value = Number(part);
    return Number.isFinite(value) ? value : 0;
  });
  const right = b.split('.').map((part) => {
    const value = Number(part);
    return Number.isFinite(value) ? value : 0;
  });
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/** Highest semantic-ish version among the supplied values; empty when none. */
export function maxOntologyVersion(
  versions: Array<string | null | undefined>,
): string {
  let highest = '';
  for (const version of versions) {
    if (!version) {
      continue;
    }
    if (!highest || compareNumericVersions(version, highest) > 0) {
      highest = version;
    }
  }
  return highest;
}

/**
 * Pick the version to publish. A version already seen on the remote/published
 * side must move up; a deliberately newer local version is preserved.
 */
export function nextPublishVersion(
  current: string,
  committed: string | null,
  known: Array<string | null | undefined>,
): string {
  const highestKnown = maxOntologyVersion(known);
  if (highestKnown && compareNumericVersions(current, highestKnown) <= 0) {
    return bumpOntologyPatchVersion(highestKnown);
  }
  if (committed != null && current === committed) {
    return bumpOntologyPatchVersion(current);
  }
  return current;
}

/** Replace the top-level `version` value without rewriting the rest of the document. */
export function setOntologyVersion(source: string, version: string): string {
  const normalized = version.trim();
  if (!/^version:/m.test(source)) {
    const document = parseEditableDocument(source);
    setOptionalString(document, ['version'], normalized);
    return document.toString({ lineWidth: 0 });
  }
  const literal = /[:#\s'"{}[\],]/.test(normalized) ? JSON.stringify(normalized) : normalized;
  return source.replace(/^version:\s*.*$/m, `version: ${literal}`);
}

export function updateOntologyClass(
  source: string,
  originalName: string,
  update: OntologyClassUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const classes = getMap(document, ['classes']);
  if (!classes) {
    throw new OntologyModelError('The ontology has no classes section.');
  }
  const classPair = findPair(classes, originalName);
  if (!classPair || !isScalar(classPair.key)) {
    throw new OntologyModelError('The selected class no longer exists.');
  }

  const name = requireTermName(update.name, 'Class name');
  if (name !== originalName && classes.has(name)) {
    throw new OntologyModelError(`Class “${name}” already exists.`);
  }
  if (name !== originalName) {
    assertTermNameAvailable(document, name, 'classes');
    classPair.key.value = name;
    renameClassReferences(document, originalName, name);
  }

  setOptionalString(document, ['classes', name, 'displayName'], update.displayName);
  setOptionalAliases(document, ['classes', name, 'aliases'], update.aliases);
  setOptionalLabels(document, ['classes', name, 'labels'], update.labels);
  setOptionalString(document, ['classes', name, 'description'], update.description);
  if (update.abstract) {
    document.setIn(['classes', name, 'abstract'], true);
  } else {
    document.deleteIn(['classes', name, 'abstract']);
  }
  if (update.instantiable) {
    document.deleteIn(['classes', name, 'instantiable']);
  } else {
    document.setIn(['classes', name, 'instantiable'], false);
  }
  return { source: serialize(document), name };
}

function setPropertyDatatype(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  datatype: string,
): void {
  const normalized = datatype.trim();
  const arrayMatch = /^array<(.+)>$/.exec(normalized);
  if (arrayMatch) {
    document.setIn([...path, 'type'], 'array');
    document.setIn(
      [...path, 'items'],
      createFlowMapNode(document, { type: arrayMatch[1].trim() }),
    );
    return;
  }
  document.deleteIn([...path, 'items']);
  if (!normalized || normalized === 'undefined') {
    document.deleteIn([...path, 'type']);
    return;
  }
  document.setIn([...path, 'type'], normalized);
}

export function updateOntologyDataProperty(
  source: string,
  owner: string,
  originalName: string,
  update: OntologyDataPropertyUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const properties = getMap(document, ['classes', owner, 'properties']);
  if (!properties) {
    throw new OntologyModelError('The selected property no longer exists.');
  }
  const propertyPair = findPair(properties, originalName);
  if (!propertyPair || !isScalar(propertyPair.key)) {
    throw new OntologyModelError('The selected property no longer exists.');
  }

  const name = requireTermName(update.name, 'Property name');
  if (name !== originalName && properties.has(name)) {
    throw new OntologyModelError(`Property “${name}” already exists on ${owner}.`);
  }
  if (name !== originalName) {
    propertyPair.key.value = name;
    rewriteMetricReferences(
      document,
      ['dimensions', 'timeDimensions'],
      renameExact(`${owner}.${originalName}`, `${owner}.${name}`),
    );
    const individuals = getMap(document, ['individuals']);
    if (individuals) {
      for (const { value } of individuals.items) {
        if (!isMap(value)) continue;
        const type = value.get('type', true);
        if (!isScalar(type) || type.value !== owner) continue;
        const values = value.get('properties', true);
        // Skip when a stale key already uses the target name; renaming would duplicate it.
        if (!isMap(values) || values.has(name)) continue;
        const pair = findPair(values, originalName);
        if (pair && isScalar(pair.key)) pair.key.value = name;
      }
    }
  }
  if (!isMap(propertyPair.value)) {
    document.setIn(['classes', owner, 'properties', name], {});
  }
  const path = ['classes', owner, 'properties', name];
  setPropertyDatatype(document, path, update.datatype);
  setOptionalString(document, [...path, 'description'], update.description);
  if (update.values.length > 0) {
    document.setIn([...path, 'values'], update.values.map((value) => value.trim()).filter(Boolean));
  } else {
    document.deleteIn([...path, 'values']);
  }
  if (update.required) {
    document.setIn([...path, 'required'], true);
  } else {
    document.deleteIn([...path, 'required']);
  }
  return { source: serialize(document), name };
}

export function addOntologyDataProperty(source: string, owner: string): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const classDefinition = getMap(document, ['classes', owner]);
  if (!classDefinition) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  const properties = ensureMap(document, ['classes', owner, 'properties']);
  const name = uniqueName(properties, 'newProperty');
  document.setIn(
    ['classes', owner, 'properties', name],
    createFlowMapNode(document, { type: 'string' }),
  );
  return { source: serialize(document), name };
}

/** Adds named properties without overwriting existing business definitions. */
export function addOntologyDataProperties(
  source: string,
  owner: string,
  propertiesToAdd: Array<{ name: string; datatype: string; required?: boolean }>,
): { source: string; added: string[] } {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['classes', owner])) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  const properties = ensureMap(document, ['classes', owner, 'properties']);
  const added: string[] = [];
  for (const candidate of propertiesToAdd) {
    const name = requireTermName(candidate.name, 'Property name');
    if (properties.has(name)) {
      continue;
    }
    const path = ['classes', owner, 'properties', name];
    // `Document#setIn` does not turn a plain object into a YAML collection.
    // The next nested edit would otherwise fail for new properties.
    document.setIn(path, document.createNode({}));
    setPropertyDatatype(document, path, candidate.datatype || 'string');
    if (candidate.required) {
      document.setIn([...path, 'required'], true);
    }
    added.push(name);
  }
  return { source: serialize(document), added };
}

export function deleteOntologyDataProperty(
  source: string,
  owner: string,
  propertyName: string,
): string {
  const document = parseEditableDocument(source);
  const properties = getMap(document, ['classes', owner, 'properties']);
  if (!properties?.delete(propertyName)) {
    throw new OntologyModelError('The selected property no longer exists.');
  }
  rewriteMetricReferences(
    document,
    ['dimensions', 'timeDimensions'],
    dropExact(`${owner}.${propertyName}`),
  );
  const individuals = getMap(document, ['individuals']);
  if (individuals) {
    for (const { value } of individuals.items) {
      if (!isMap(value)) continue;
      const type = value.get('type', true);
      if (!isScalar(type) || type.value !== owner) continue;
      const values = value.get('properties', true);
      if (!isMap(values) || !values.delete(propertyName)) continue;
      if (values.items.length === 0) value.delete('properties');
    }
  }
  return serialize(document);
}

function uniqueName(map: YAMLMap | null, baseName: string): string {
  if (!map?.has(baseName)) {
    return baseName;
  }
  let index = 2;
  while (map.has(`${baseName}${index}`)) {
    index += 1;
  }
  return `${baseName}${index}`;
}

export function addOntologyClass(source: string): OntologyMutationResult {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['classes'])) {
    document.set('classes', {});
  }
  const name = uniqueTermName(document, 'NewClass');
  document.setIn(['classes', name], {
    displayName: 'New class',
    description: 'New ontology class',
    properties: {},
  });
  return { source: serialize(document), name };
}

export function addOntologyClassNamed(
  source: string,
  className: string,
  options?: { displayName?: string; description?: string; aliases?: readonly string[]; labels?: readonly string[] },
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['classes'])) {
    document.set('classes', {});
  }
  const classes = getMap(document, ['classes']);
  const name = requireTermName(className, 'Class name');
  if (classes?.has(name)) {
    throw new OntologyModelError(`Class “${name}” already exists.`);
  }
  assertTermNameAvailable(document, name, 'classes');
  // A real YAML node (not a plain object) so `aliases` can be written inside it.
  document.setIn(
    ['classes', name],
    document.createNode({
      displayName: options?.displayName?.trim() || name,
      description: options?.description?.trim() || '',
      properties: {},
    }),
  );
  setOptionalAliases(document, ['classes', name, 'aliases'], options?.aliases);
  setOptionalLabels(document, ['classes', name, 'labels'], options?.labels);
  return { source: serialize(document), name };
}

function removeScalarFromSequence(sequence: YAMLSeq, value: string): void {
  sequence.items = sequence.items.filter((item) => !(isScalar(item) && item.value === value));
}

function sequenceIsEmpty(sequence: YAMLSeq): boolean {
  return sequence.items.length === 0;
}

function removeInheritanceReferences(classes: YAMLMap, className: string): void {
  for (const classPair of classes.items) {
    if (!isMap(classPair.value)) {
      continue;
    }
    const inheritance = classPair.value.get('subclassOf', true);
    if (isScalar(inheritance) && inheritance.value === className) {
      classPair.value.delete('subclassOf');
      continue;
    }
    if (!isSeq(inheritance)) {
      continue;
    }
    removeScalarFromSequence(inheritance, className);
    if (sequenceIsEmpty(inheritance)) {
      classPair.value.delete('subclassOf');
    }
  }
}

function nodeContainsString(node: Node | null, value: string): boolean {
  if (isScalar(node)) {
    return node.value === value;
  }
  if (!isSeq(node)) {
    return false;
  }
  return node.items.some((item) => isScalar(item) && item.value === value);
}

function removeRelationshipReferences(relationships: YAMLMap, className: string): void {
  relationships.items = relationships.items.filter((relationshipPair) => {
    if (!isMap(relationshipPair.value)) {
      return true;
    }
    const pairs = relationshipPair.value.get('pairs', true);
    if (isSeq(pairs)) {
      pairs.items = pairs.items.filter((pairNode) => {
        if (!isMap(pairNode)) {
          return true;
        }
        return (
          !nodeContainsString(pairNode.get('from', true) ?? null, className) &&
          !nodeContainsString(pairNode.get('to', true) ?? null, className)
        );
      });
      return !sequenceIsEmpty(pairs);
    }
    return (
      !nodeContainsString(relationshipPair.value.get('from', true) ?? null, className) &&
      !nodeContainsString(relationshipPair.value.get('to', true) ?? null, className)
    );
  });
}

export function deleteOntologyClass(source: string, className: string): string {
  const document = parseEditableDocument(source);
  const classes = getMap(document, ['classes']);
  if (!classes?.delete(className)) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  removeInheritanceReferences(classes, className);
  const relationships = getMap(document, ['relationships']);
  if (relationships) {
    removeRelationshipReferences(relationships, className);
  }
  rewriteMetricReferences(document, ['facts'], dropExact(className));
  rewriteMetricReferences(document, ['dimensions', 'timeDimensions'], (value) =>
    value === className || value.startsWith(`${className}.`) ? null : value,
  );
  const individuals = getMap(document, ['individuals']);
  if (individuals) {
    for (const { key, value } of [...individuals.items]) {
      if (!isScalar(key) || typeof key.value !== 'string') continue;
      const type = isMap(value) ? value.get('type', true) : null;
      if (isScalar(type) && type.value === className) individuals.delete(key.value);
    }
  }
  return serialize(document);
}

export function addOntologyRelationship(
  source: string,
  from: string,
  to: string,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const section = document.get('relationships', true);
  if (section && !isMap(section) &&
    !(isScalar(section) && section.value == null) && !(isSeq(section) && section.items.length === 0)) {
    throw new OntologyModelError('The relationships section must map relationship names to definitions.');
  }
  const relationships = ensureMap(document, ['relationships']);
  const name = uniqueTermName(document, 'relatedTo');
  relationships.set(name, document.createNode({ displayName: name, from, to }));
  return { source: serialize(document), name };
}

export function updateOntologyRelationship(
  source: string,
  originalName: string,
  update: OntologyRelationshipUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const relationships = getMap(document, ['relationships']);
  if (!relationships) {
    throw new OntologyModelError('The ontology has no relationships section.');
  }
  const relationshipPair = findPair(relationships, originalName);
  if (!relationshipPair || !isScalar(relationshipPair.key)) {
    throw new OntologyModelError('The selected relationship no longer exists.');
  }

  const name = requireTermName(update.name, 'Relationship name');
  if (name !== originalName && relationships.has(name)) {
    throw new OntologyModelError(`Relationship “${name}” already exists.`);
  }
  if (name !== originalName) {
    assertTermNameAvailable(document, name, 'relationships');
    relationshipPair.key.value = name;
  }
  const from = requireName(update.from, 'Relationship source');
  const to = requireName(update.to, 'Relationship target');
  const classes = getMap(document, ['classes']);
  if (!classes?.has(from) || !classes.has(to)) {
    throw new OntologyModelError('Relationship endpoints must reference defined classes.');
  }
  const cardinality = update.cardinality.trim();
  setOptionalString(document, ['relationships', name, 'displayName'], update.displayName);
  setOptionalString(document, ['relationships', name, 'description'], update.description);
  setOptionalLabels(document, ['relationships', name, 'labels'], update.labels);
  document.setIn(['relationships', name, 'from'], from);
  document.setIn(['relationships', name, 'to'], to);
  if (cardinality) {
    document.setIn(['relationships', name, 'cardinality'], cardinality);
  } else {
    document.deleteIn(['relationships', name, 'cardinality']);
  }
  return { source: serialize(document), name };
}

export function deleteOntologyRelationship(
  source: string,
  relationship: OntologyRelationship,
): string {
  const document = parseEditableDocument(source);
  if (relationship.kind === 'relationship') {
    document.deleteIn(['relationships', relationship.definitionName]);
    return serialize(document);
  }

  const classDefinition = getMap(document, ['classes', relationship.from]);
  if (!classDefinition) {
    throw new OntologyModelError('The selected inheritance no longer exists.');
  }
  const inheritance = classDefinition.get('subclassOf', true);
  if (isScalar(inheritance) && inheritance.value === relationship.to) {
    classDefinition.delete('subclassOf');
  } else if (isSeq(inheritance)) {
    removeScalarFromSequence(inheritance, relationship.to);
    if (sequenceIsEmpty(inheritance)) {
      classDefinition.delete('subclassOf');
    }
  }
  return serialize(document);
}

function renameMapEntry(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  originalName: string,
  nextName: string,
  label: string,
): string {
  const map = getMap(document, path);
  if (!map) {
    throw new OntologyModelError(`The selected ${label.toLocaleLowerCase()} no longer exists.`);
  }
  const pair = findPair(map, originalName);
  if (!pair || !isScalar(pair.key)) {
    throw new OntologyModelError(`The selected ${label.toLocaleLowerCase()} no longer exists.`);
  }
  const name = requireTermName(nextName, `${label} name`);
  if (name !== originalName && map.has(name)) {
    throw new OntologyModelError(`${label} “${name}” already exists.`);
  }
  if (name !== originalName) {
    pair.key.value = name;
  }
  return name;
}

export function addOntologyFunction(source: string, owner: string): OntologyMutationResult {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['classes', owner])) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  const functions = ensureMap(document, ['classes', owner, 'functions']);
  const name = uniqueName(functions, 'newFunction');
  document.setIn(['classes', owner, 'functions', name], {
    displayName: 'New function',
    description: 'New function',
    definition: 'Describe the function semantics.',
  });
  return { source: serialize(document), name };
}

export function updateOntologyFunction(
  source: string,
  owner: string,
  originalName: string,
  update: OntologyDefinitionUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const name = renameMapEntry(
    document,
    ['classes', owner, 'functions'],
    originalName,
    update.name,
    'Function',
  );
  const path = ['classes', owner, 'functions', name];
  setDisplayName(document, [...path, 'displayName'], update.displayName);
  setRequiredString(document, [...path, 'description'], update.description);
  setRequiredString(document, [...path, 'definition'], update.definition);
  return { source: serialize(document), name };
}

export function deleteOntologyFunction(source: string, owner: string, name: string): string {
  const document = parseEditableDocument(source);
  const functions = getMap(document, ['classes', owner, 'functions']);
  if (!functions?.delete(name)) {
    throw new OntologyModelError('The selected function no longer exists.');
  }
  return serialize(document);
}

function termEntryLabel(section: 'metrics' | 'standards' | 'individuals'): string {
  if (section === 'metrics') {
    return 'metric';
  }
  return section === 'standards' ? 'standard' : 'individual';
}

function requireTermEntry(
  document: Document.Parsed<ParsedNode, true>,
  section: 'metrics' | 'standards' | 'individuals',
  name: string,
): YAMLMap {
  const entry = getMap(document, [section, name]);
  if (!entry) {
    throw new OntologyModelError(`The selected ${termEntryLabel(section)} no longer exists.`);
  }
  return entry;
}

function renameTermEntry(
  document: Document.Parsed<ParsedNode, true>,
  section: 'metrics' | 'standards' | 'individuals',
  originalName: string,
  nextName: string,
): string {
  const label = termEntryLabel(section);
  const titled = `${label[0].toUpperCase()}${label.slice(1)}`;
  const name = requireTermName(nextName, `${titled} name`);
  if (name !== originalName) {
    assertTermNameAvailable(document, name, section);
  }
  return renameMapEntry(document, [section], originalName, name, titled);
}

export function setMetricReferences(
  document: Document.Parsed<ParsedNode, true>,
  metric: string,
  field: OntologyMetricReferenceField,
  values: readonly string[],
): void {
  const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (unique.length === 0 && field !== 'facts') {
    document.deleteIn(['metrics', metric, field]);
    return;
  }
  const node = document.createNode(unique) as YAMLSeq;
  node.flow = true;
  document.setIn(['metrics', metric, field], node);
}

/** Reads a metric's reference list from its YAML entry, accepting a scalar or a seq. */
export function readMetricReferences(
  entry: YAMLMap,
  field: OntologyMetricReferenceField,
): string[] {
  const node = entry.get(field, true);
  if (isSeq(node)) {
    return node.items.flatMap((item) =>
      isScalar(item) && typeof item.value === 'string' ? [item.value] : [],
    );
  }
  return isScalar(node) && typeof node.value === 'string' ? [node.value] : [];
}

export function addOntologyMetric(
  source: string,
  options: { fact?: string } = {},
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  ensureMap(document, ['metrics']);
  const name = uniqueTermName(document, 'newMetric');
  document.setIn(
    ['metrics', name],
    document.createNode({
      displayName: 'New metric',
      description: 'New metric',
      guidance: 'Describe how the metric is calculated.',
    }),
  );
  setMetricReferences(document, name, 'facts', options.fact ? [options.fact] : []);
  return { source: serialize(document), name };
}

export function updateOntologyMetric(
  source: string,
  originalName: string,
  update: OntologyMetricUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const name = renameTermEntry(document, 'metrics', originalName, update.name);
  if (name !== originalName) {
    rewriteMetricReferences(document, ['derivedFrom'], renameExact(originalName, name));
  }
  const path = ['metrics', name];
  setDisplayName(document, [...path, 'displayName'], update.displayName);
  setOptionalAliases(document, [...path, 'aliases'], update.aliases);
  setOptionalLabels(document, [...path, 'labels'], update.labels);
  setRequiredString(document, [...path, 'description'], update.description);
  setRequiredString(document, [...path, 'guidance'], update.guidance);
  return { source: serialize(document), name };
}

export function setOntologyMetricReferences(
  source: string,
  metric: string,
  field: OntologyMetricReferenceField,
  values: readonly string[],
): string {
  const document = parseEditableDocument(source);
  requireTermEntry(document, 'metrics', metric);
  setMetricReferences(document, metric, field, values);
  return serialize(document);
}

/**
 * Sets which metrics are judged by a standard, writing through to each metric's
 * `judgedBy` so the reference is stored once, on the metric side.
 */
export function setOntologyStandardMetrics(
  source: string,
  standard: string,
  metricNames: readonly string[],
): string {
  const document = parseEditableDocument(source);
  const metrics = getMap(document, ['metrics']);
  const next = new Set(metricNames.map((name) => name.trim()).filter(Boolean));
  for (const metricPair of metrics?.items ?? []) {
    const entry = metricPair.value;
    const name = pairKey(metricPair);
    if (!name || !isMap(entry)) {
      continue;
    }
    const current = readMetricReferences(entry, 'judgedBy');
    const judged = current.includes(standard);
    if (next.has(name) === judged) {
      continue;
    }
    setMetricReferences(
      document,
      name,
      'judgedBy',
      judged ? current.filter((value) => value !== standard) : [...current, standard],
    );
  }
  return serialize(document);
}

export function deleteOntologyMetric(source: string, name: string): string {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['metrics'])?.delete(name)) {
    throw new OntologyModelError('The selected metric no longer exists.');
  }
  rewriteMetricReferences(document, ['derivedFrom'], dropExact(name));
  return serialize(document);
}

/** Creates a top-level standard; `judgedByMetric` also appends it to that metric's judgedBy. */
export function addOntologyStandard(
  source: string,
  options: { judgedByMetric?: string } = {},
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const metric = options.judgedByMetric
    ? requireTermEntry(document, 'metrics', options.judgedByMetric)
    : null;
  ensureMap(document, ['standards']);
  const name = uniqueTermName(document, 'newStandard');
  document.setIn(
    ['standards', name],
    document.createNode({
      displayName: 'New standard',
      description: 'New standard',
      definition: 'Describe the evaluation standard.',
    }),
  );
  if (metric && options.judgedByMetric) {
    const values = readMetricReferences(metric, 'judgedBy');
    setMetricReferences(document, options.judgedByMetric, 'judgedBy', [...values, name]);
  }
  return { source: serialize(document), name };
}

export function updateOntologyStandard(
  source: string,
  originalName: string,
  update: OntologyStandardUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const name = renameTermEntry(document, 'standards', originalName, update.name);
  if (name !== originalName) {
    rewriteMetricReferences(document, ['judgedBy'], renameExact(originalName, name));
  }
  const path = ['standards', name];
  setDisplayName(document, [...path, 'displayName'], update.displayName);
  setOptionalLabels(document, [...path, 'labels'], update.labels);
  setRequiredString(document, [...path, 'description'], update.description);
  setRequiredString(document, [...path, 'definition'], update.definition);
  return { source: serialize(document), name };
}

export function deleteOntologyStandard(source: string, name: string): string {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['standards'])?.delete(name)) {
    throw new OntologyModelError('The selected standard no longer exists.');
  }
  rewriteMetricReferences(document, ['judgedBy'], dropExact(name));
  return serialize(document);
}

function setIndividualProperties(
  document: Document.Parsed<ParsedNode, true>,
  path: string[],
  properties: Record<string, unknown>,
): void {
  if (Object.keys(properties).length === 0) {
    document.deleteIn(path);
    return;
  }
  document.setIn(path, document.createNode(properties));
}

/** Creates a top-level individual of `typeRef`; the schema requires `type`. */
export function addOntologyIndividual(source: string, typeRef: string): OntologyMutationResult {
  const document = parseEditableDocument(source);
  const type = requireName(typeRef, 'Individual type');
  ensureMap(document, ['individuals']);
  const name = uniqueTermName(document, 'newIndividual');
  document.setIn(['individuals', name], document.createNode({ type }));
  return { source: serialize(document), name };
}

export function updateOntologyIndividual(
  source: string,
  originalName: string,
  update: OntologyIndividualUpdate,
): OntologyMutationResult {
  const document = parseEditableDocument(source);
  requireTermEntry(document, 'individuals', originalName);
  const name = renameTermEntry(document, 'individuals', originalName, update.name);
  const path = ['individuals', name];
  document.setIn([...path, 'type'], requireName(update.typeRef, 'Individual type'));
  setDisplayName(document, [...path, 'displayName'], update.displayName);
  setOptionalString(document, [...path, 'description'], update.description);
  setOptionalAliases(document, [...path, 'aliases'], update.aliases);
  setOptionalAliases(document, [...path, 'labels'], update.labels);
  setIndividualProperties(document, [...path, 'properties'], update.properties);
  return { source: serialize(document), name };
}

export function deleteOntologyIndividual(source: string, name: string): string {
  const document = parseEditableDocument(source);
  if (!getMap(document, ['individuals'])?.delete(name)) {
    throw new OntologyModelError('The selected individual no longer exists.');
  }
  return serialize(document);
}

const PRIMITIVE_TYPES = ONTOLOGY_PRIMITIVE_TYPE_SET;
const CARDINALITIES = ONTOLOGY_CARDINALITY_SET;

function baseDatatype(datatype: string): string {
  const normalized = datatype.trim().toLowerCase();
  const arrayMatch = /^array<(.+)>$/.exec(normalized);
  return arrayMatch ? arrayMatch[1].trim().toLowerCase() : normalized;
}

/** AOL-oriented semantic checks that complement the YAML parser. */
export function validateOntology(source: string): string[] {
  const model = parseOntology(source);
  if (model.error) {
    return [model.error];
  }
  const issues: string[] = [];
  if (!model.metadata.ontology) {
    issues.push('ontology is required.');
  }
  if (!model.metadata.version) {
    issues.push('version is required.');
  }
  if (!model.metadata.displayName) {
    issues.push('displayName is required.');
  }
  if (model.metadata.ontology && !isValidOntologyModuleName(model.metadata.ontology)) {
    issues.push(`ontology “${model.metadata.ontology}” is not a valid module name.`);
  }
  const definedClasses = new Set(
    model.classes.filter((item) => !item.external).map((item) => item.name),
  );
  for (const item of model.classes) {
    if (!item.external && !isValidOntologyIdentifier(item.name)) {
      issues.push(`Class name “${item.name}” is not a valid term name.`);
    }
    if (item.external) {
      issues.push(`Class “${item.name}” is referenced but not defined.`);
    } else if (!item.displayName) {
      issues.push(`Class “${item.name}” needs displayName.`);
    }
  }
  for (const property of model.properties) {
    if (!isValidOntologyIdentifier(property.name)) {
      issues.push(`Property name “${property.owner}.${property.name}” is not a valid term name.`);
    }
    const datatype = baseDatatype(property.datatype);
    if (!PRIMITIVE_TYPES.has(datatype) && !definedClasses.has(datatype)) {
      issues.push(`Property “${property.owner}.${property.name}” has unknown type “${datatype}”.`);
    }
    if (property.datatype === 'enum' && property.values.length === 0) {
      issues.push(`Enum property “${property.owner}.${property.name}” needs values.`);
    }
  }
  const reportedRelationshipNames = new Set<string>();
  const reportedEdgeProperties = new Set<string>();
  for (const relationship of model.relationships) {
    if (relationship.kind !== 'relationship') {
      continue;
    }
    if (!reportedRelationshipNames.has(relationship.definitionName)) {
      reportedRelationshipNames.add(relationship.definitionName);
      if (!isValidOntologyIdentifier(relationship.name)) {
        issues.push(`Relationship name “${relationship.name}” is not a valid term name.`);
      }
    }
    for (const property of relationship.properties ?? []) {
      const edgeKey = `${relationship.definitionName}.${property.name}`;
      if (reportedEdgeProperties.has(edgeKey) || isValidOntologyIdentifier(property.name)) {
        continue;
      }
      reportedEdgeProperties.add(edgeKey);
      issues.push(`Property name “${relationship.name}.${property.name}” is not a valid term name.`);
    }
    if (!definedClasses.has(relationship.from) || !definedClasses.has(relationship.to)) {
      issues.push(`Relationship “${relationship.name}” has an undefined endpoint.`);
    }
    if (relationship.cardinality && !CARDINALITIES.has(relationship.cardinality)) {
      issues.push(
        `Relationship “${relationship.name}” has unsupported cardinality “${relationship.cardinality}”.`,
      );
    }
  }
  for (const item of model.functions) {
    if (!isValidOntologyIdentifier(item.name)) {
      issues.push(`Function name “${item.owner}.${item.name}” is not a valid term name.`);
    }
    // Only displayName is minLength 1 in the AOL schema; description/definition
    // are plain strings, so an empty definition is a valid draft.
    if (!item.displayName) {
      issues.push(`Function “${item.owner}.${item.name}” needs displayName.`);
    }
  }
  for (const item of model.metrics) {
    if (!isValidOntologyIdentifier(item.name)) {
      issues.push(`Metric name “${item.name}” is not a valid term name.`);
    }
  }
  for (const item of model.standards) {
    if (!isValidOntologyIdentifier(item.name)) {
      issues.push(`Standard name “${item.name}” is not a valid term name.`);
    }
  }
  for (const item of model.individuals) {
    if (!isValidOntologyIdentifier(item.name)) {
      issues.push(`Individual name “${item.name}” is not a valid term name.`);
    }
  }
  for (const item of metricIssues(model)) {
    if (item.level === 'error') {
      issues.push(item.message);
    }
  }
  return issues;
}
