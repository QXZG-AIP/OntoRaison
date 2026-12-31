import { bindingTypeFamily } from '@ontology/shared';
import { isMap, isNode, isScalar, isSeq, parseDocument, visit } from 'yaml';
import type { Document, Node, ParsedNode, YAMLMap } from 'yaml';
import type { OntologyDataProperty, OntologyMetadata, OntologyModel, OntologyRelationship } from '../model';

export interface PropertyDeletionImpact {
  blocked: boolean;
  reason?: string;
  mappings: string[];
}

export interface ClassDeletionImpact {
  classBindings: string[];
  relationshipBindings: string[];
  datasourceResources: string[];
  emptyDatasourceAliases: string[];
}

interface StringMap {
  [key: string]: unknown;
}

export interface BindingMetadata {
  binding: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description: string;
}

export interface BindingColumn {
  name: string;
  type: string;
}

export type BindingSourceKind = 'tables' | 'views' | 'queries';

export interface BindingSource {
  /** `<datasource>.<kind>.<name>`, the form used by `source` / `datasource` references. */
  path: string;
  datasource: string;
  kind: BindingSourceKind;
  name: string;
  primaryKeys: string[];
  columns: BindingColumn[];
}

const SOURCE_KINDS: BindingSourceKind[] = ['tables', 'views', 'queries'];

/** Translation keys describing each `datasources.<alias>.<kind>` section. */
export const SOURCE_KIND_LOCALE_KEYS = {
  tables: 'com_ui_ontology_binding_table',
  views: 'com_ui_ontology_binding_source_view',
  queries: 'com_ui_ontology_binding_source_query',
} as const;

export interface BindingDatasource {
  alias: string;
  type: string;
  connection: string;
}

export interface ClassBindingMapping {
  property: string;
  column: string;
}

export interface ClassBinding {
  className: string;
  source: string;
  primaryKeys: string[];
  mappings: ClassBindingMapping[];
}

export interface RelationshipBindingEnd {
  className: string;
  datasource: string;
  keys: string[];
  joinOn: string[];
  toValueMap?: Record<string, string>;
  fromValueMap?: Record<string, string>;
}

/** AOL v0.9.0 M2M topology. */
export interface RelationshipBindingBridge {
  datasource: string;
  sourceJoinOn: string[];
  targetJoinOn: string[];
}

/** AOL v0.9.0 edge-property mapping. */
export interface RelationshipBindingProps {
  datasource: string;
  mappings: ClassBindingMapping[];
}

export interface RelationshipBinding {
  name: string;
  source: RelationshipBindingEnd;
  target: RelationshipBindingEnd;
  bridge?: RelationshipBindingBridge;
  props?: RelationshipBindingProps;
}

export interface BindingModel {
  metadata: BindingMetadata;
  datasources: BindingDatasource[];
  sourcesByPath: Map<string, BindingSource>;
  classBindings: Map<string, ClassBinding>;
  relationshipBindings: RelationshipBinding[];
  error: string | null;
}

export type BindingIssueLevel = 'error' | 'warning';

export interface BindingIssue {
  level: BindingIssueLevel;
  key: string;
  params?: Record<string, string>;
}

export class BindingModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BindingModelError';
  }
}

type EditableDocument = Document.Parsed<ParsedNode, true>;

const EMPTY_METADATA: BindingMetadata = {
  binding: '',
  boundOntology: '',
  boundOntologyVersion: '',
  description: '',
};

function emptyModel(error: string | null): BindingModel {
  return {
    metadata: EMPTY_METADATA,
    datasources: [],
    sourcesByPath: new Map(),
    classBindings: new Map(),
    relationshipBindings: [],
    error,
  };
}

function asStringMap(value: unknown): StringMap | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as StringMap;
}

function readString(value: unknown): string {
  if (typeof value === 'number') {
    return String(value);
  }
  return typeof value === 'string' ? value.trim() : '';
}

function readStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  return Array.isArray(value) ? value.map(readString).filter(Boolean) : [];
}

function readStringMap(value: unknown): Record<string, string> | undefined {
  const map = asStringMap(value);
  if (!map) return undefined;
  const entries = Object.entries(map)
    .map(([key, raw]) => [key, readString(raw)] as const)
    .filter(([key, mapped]) => key && mapped);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function readColumnType(value: unknown): string {
  return typeof value === 'string' ? value.trim() : readString(asStringMap(value)?.type);
}

function parseSources(datasources: StringMap): BindingSource[] {
  return Object.entries(datasources).flatMap(([alias, rawDatasource]) => {
    const datasource = asStringMap(rawDatasource) ?? {};
    return SOURCE_KINDS.flatMap((kind) => {
      const entries = asStringMap(datasource[kind]) ?? {};
      return Object.entries(entries).map(([name, rawSource]) => {
        const source = asStringMap(rawSource) ?? {};
        const columns = asStringMap(source.columns) ?? {};
        return {
          path: `${alias}.${kind}.${name}`,
          datasource: alias,
          kind,
          name,
          primaryKeys: readStrings(asStringMap(source.keys)?.primary),
          columns: Object.entries(columns).map(([column, rawColumn]) => ({
            name: column,
            type: readColumnType(rawColumn),
          })),
        };
      });
    });
  });
}

function parseRelationshipEnd(value: unknown): RelationshipBindingEnd {
  const end = asStringMap(value) ?? {};
  const parsed: RelationshipBindingEnd = {
    className: readString(end.class),
    datasource: readString(end.datasource),
    keys: readStrings(end.keys),
    joinOn: readStrings(end.joinOn),
  };
  const toValueMap = readStringMap(end.toValueMap);
  const fromValueMap = readStringMap(end.fromValueMap);
  if (toValueMap) parsed.toValueMap = toValueMap;
  if (fromValueMap) parsed.fromValueMap = fromValueMap;
  return parsed;
}

function parseRelationshipBridge(value: unknown): RelationshipBindingBridge | undefined {
  const bridge = asStringMap(value);
  if (!bridge) return undefined;
  return {
    datasource: readString(bridge.datasource),
    sourceJoinOn: readStrings(bridge.sourceJoinOn),
    targetJoinOn: readStrings(bridge.targetJoinOn),
  };
}

function parseRelationshipProps(value: unknown): RelationshipBindingProps | undefined {
  const props = asStringMap(value);
  if (!props) return undefined;
  return {
    datasource: readString(props.datasource),
    mappings: Object.entries(asStringMap(props.mappings) ?? {}).map(([property, column]) => ({
      property,
      column: readString(column),
    })),
  };
}

export function parseBinding(source: string): BindingModel {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    return emptyModel(document.errors[0].message);
  }
  const root = asStringMap(document.toJS());
  if (!root) {
    return emptyModel('The YAML root must be an object.');
  }

  const rawDatasources = asStringMap(root.datasources) ?? {};
  const sources = parseSources(rawDatasources);
  const classBindings = new Map<string, ClassBinding>();
  for (const [className, rawBinding] of Object.entries(asStringMap(root.classBindings) ?? {})) {
    const binding = asStringMap(rawBinding) ?? {};
    classBindings.set(className, {
      className,
      source: readString(binding.source),
      primaryKeys: readStrings(asStringMap(binding.keys)?.primary),
      mappings: Object.entries(asStringMap(binding.mappings) ?? {}).map(([property, column]) => ({
        property,
        column: readString(column),
      })),
    });
  }

  return {
    metadata: {
      binding: readString(root.binding),
      boundOntology: readString(root.boundOntology),
      boundOntologyVersion: readString(root.boundOntologyVersion),
      description: readString(root.description),
    },
    datasources: Object.entries(rawDatasources).map(([alias, rawDatasource]) => {
      const datasource = asStringMap(rawDatasource) ?? {};
      return {
        alias,
        type: readString(datasource.type),
        connection: readString(datasource.connection),
      };
    }),
    sourcesByPath: new Map(sources.map((source) => [source.path, source])),
    classBindings,
    relationshipBindings: Object.entries(asStringMap(root.relationshipBindings) ?? {}).map(
      ([name, rawBinding]) => {
        const binding = asStringMap(rawBinding) ?? {};
        return {
          name,
          source: parseRelationshipEnd(binding.source),
          target: parseRelationshipEnd(binding.target),
          bridge: parseRelationshipBridge(binding.bridge),
          props: parseRelationshipProps(binding.props),
        };
      },
    ),
    error: null,
  };
}

/**
 * Replace only the binding's `boundOntologyVersion`, preserving comments and
 * formatting in the rest of the document. Invalid YAML is returned unchanged.
 */
export function setBindingOntologyVersion(source: string, version: string): string {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    return source;
  }
  document.setIn(['boundOntologyVersion'], version);
  return document.toString({ lineWidth: 0 });
}

const SOURCE_PATH = /^([A-Za-z_][A-Za-z0-9_-]*)\.(tables|views|queries)\.([\p{L}\p{M}\p{N}_-]+)$/u;

/**
 * Resolves a `source` / `datasource` path. Tables and views live in the database,
 * so their declaration in the binding file is optional; when it is missing, the
 * alias, kind and name are taken from the path itself.
 */
export function resolveSource(model: BindingModel, path: string): BindingSource | undefined {
  const declared = model.sourcesByPath.get(path);
  if (declared) {
    return declared;
  }
  const match = SOURCE_PATH.exec(path.trim());
  if (!match) {
    return undefined;
  }
  return {
    path,
    datasource: match[1],
    kind: match[2] as BindingSourceKind,
    name: match[3],
    primaryKeys: [],
    columns: [],
  };
}

export function isBindingTable(
  model: BindingModel,
  source: string,
  connection: string,
  table: string,
): boolean {
  const bound = resolveSource(model, source);
  return bound?.kind === 'tables' && bound.name === table &&
    (model.datasources.find((item) => item.alias === bound.datasource)?.connection || bound.datasource) === connection;
}

export function relationshipsUsingBindingSource(
  model: BindingModel,
  className: string,
  source: string,
  relationships: readonly OntologyRelationship[] = [],
): string[] {
  const bound = resolveSource(model, source);
  const connection = model.datasources.find((item) => item.alias === bound?.datasource)?.connection || bound?.datasource;
  return model.relationshipBindings.filter((relationship) => {
    const classes = relationshipEndClasses(relationship, relationships);
    return (['source', 'target'] as const).some((side) => {
      const end = relationship[side];
      return classes[side] === className && (
        end.datasource === source || end.datasource === bound?.datasource ||
        (bound?.kind === 'tables' && connection != null && isBindingTable(model, end.datasource, connection, bound.name))
      );
    });
  }).map(({ name }) => name);
}

function relationshipEndClasses(binding: RelationshipBinding, ontology: readonly OntologyRelationship[]) {
  const candidates = ontology.filter((edge) => edge.kind === 'relationship' && edge.definitionName === binding.name &&
    (!binding.source.className || binding.source.className === edge.from) &&
    (!binding.target.className || binding.target.className === edge.to));
  const from = new Set(candidates.map(({ from }) => from));
  const to = new Set(candidates.map(({ to }) => to));
  return {
    source: binding.source.className || (from.size === 1 ? [...from][0] : ''),
    target: binding.target.className || (to.size === 1 ? [...to][0] : ''),
  };
}

function parseEditableDocument(source: string): EditableDocument {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new BindingModelError(document.errors[0].message);
  }
  if (!isMap(document.contents)) {
    throw new BindingModelError('The YAML root must be an object.');
  }
  return document;
}

function getMap(document: EditableDocument, path: string[]): YAMLMap | null {
  const value = document.getIn(path, true);
  return isMap(value) ? value : null;
}

function ensureMap(document: EditableDocument, path: string[]): YAMLMap {
  const existing = getMap(document, path);
  if (existing) {
    return existing;
  }
  document.setIn(path, document.createNode({}));
  return getMap(document, path) as YAMLMap;
}

function serialize(document: EditableDocument): string {
  const relationships = getMap(document, ['relationshipBindings']);
  for (const { value: relationship } of relationships?.items ?? []) {
    if (!isMap(relationship)) continue;
    for (const side of ['source', 'target']) {
      const endpoint = relationship.get(side, true);
      if (!isMap(endpoint)) continue;
      for (const field of ['keys', 'joinOn']) {
        const columns = endpoint.get(field, true);
        if (!isSeq(columns) || !columns.items.length) continue;
        columns.flow = false;
        endpoint.flow = false;
        relationship.flow = false;
        if (relationships) relationships.flow = false;
        if (isMap(document.contents)) document.contents.flow = false;
      }
    }
  }
  return document.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/** Pretty-print binding YAML with the same serialize rules as editor writes. */
export function formatBindingYaml(source: string): string {
  try {
    return serialize(parseEditableDocument(source));
  } catch {
    return source;
  }
}

/** Materialize aliases whose original values would otherwise change with this edit. */
function detachBindingAliases(document: EditableDocument, path: string[]): void {
  const target = document.getIn(path, true);
  if (!isNode(target)) return;
  const anchors = new Set<Node>();
  let containsAlias = false;
  visit(target, {
    Node: (_key, node) => { if (node.anchor) anchors.add(node); },
    Alias: () => { containsAlias = true; },
  });
  if (anchors.size) {
    visit(document, {
      Alias: (_key, alias, parents) => {
        if (parents.includes(target)) return;
        const anchor = alias.resolve(document);
        if (anchor && anchors.has(anchor)) return document.createNode(alias.toJS(document));
      },
    });
  }
  if (containsAlias) document.setIn(path, document.createNode(target.toJS(document)));
}

function editClassBinding(
  source: string,
  className: string,
  edit: (document: EditableDocument, path: string[]) => void,
): string {
  const document = parseEditableDocument(source);
  const path = ['classBindings', className];
  ensureMap(document, path);
  edit(document, path);
  return serialize(document);
}

function setFlowList(document: EditableDocument, path: string[], values: string[]): void {
  document.setIn(path, document.createNode(values, { flow: true }));
}

/** Resolve the table for older bindings that stored only the datasource alias. */
export function relationshipBindingTable(
  model: BindingModel | null,
  end: RelationshipBindingEnd | undefined,
  className: string,
): BindingSource | undefined {
  if (!model) return undefined;
  const resolveTable = (path: string) => {
    const source = resolveSource(model, path);
    return source?.kind === 'tables' ? source : undefined;
  };
  const classTable = resolveTable(model.classBindings.get(className)?.source ?? '');
  if (!end?.datasource) return classTable;
  if (end.datasource.includes('.')) return resolveTable(end.datasource);
  if (classTable?.datasource === end.datasource) return classTable;
  const tables = [...model.sourcesByPath.values()].filter(
    (table) => table.kind === 'tables' && table.datasource === end.datasource,
  );
  return tables.length === 1 ? tables[0] : undefined;
}

function writeValueMap(
  document: EditableDocument,
  path: string[],
  key: 'toValueMap' | 'fromValueMap',
  map: Record<string, string> | undefined,
): void {
  if (map && Object.keys(map).length) {
    document.setIn([...path, key], document.createNode(map));
    return;
  }
  document.deleteIn([...path, key]);
}

function writeRelationshipEnd(
  document: EditableDocument,
  path: string[],
  end: RelationshipBindingEnd,
): void {
  ensureMap(document, path);
  document.setIn([...path, 'class'], end.className);
  document.setIn([...path, 'datasource'], end.datasource);
  setFlowList(document, [...path, 'keys'], end.keys);
  if (end.joinOn.length) {
    setFlowList(document, [...path, 'joinOn'], end.joinOn);
  } else {
    document.deleteIn([...path, 'joinOn']);
  }
  writeValueMap(document, path, 'toValueMap', end.toValueMap);
  writeValueMap(document, path, 'fromValueMap', end.fromValueMap);
}

export interface RelationshipTableSelection {
  datasource: BindingDatasourceOption;
  alias?: string;
  table: DatabaseSchemaTable;
}

export function setRelationshipBinding(
  content: string,
  metadata: OntologyMetadata,
  binding: RelationshipBinding,
  tables: Record<'source' | 'target', RelationshipTableSelection>,
): string {
  const document = parseEditableDocument(content.trim() || createBindingSkeleton(metadata));
  const path = ['relationshipBindings', binding.name];
  ensureMap(document, path);
  for (const side of ['source', 'target'] as const) {
    const { datasource, table, alias: existingAlias } = tables[side];
    const end = binding[side];
    const baseAlias = existingAlias || bindingAlias(datasource.name);
    let alias = baseAlias;
    let suffix = 2;
    while (getMap(document, ['datasources', alias]) &&
      (document.getIn(['datasources', alias, 'connection']) || alias) !== datasource.name) {
      alias = `${baseAlias}_${suffix++}`;
    }
    const datasourcePath = ['datasources', alias];
    const datasourceNode = ensureMap(document, datasourcePath);
    if (!datasourceNode.has('connection')) datasourceNode.set('connection', datasource.name);
    if (!datasourceNode.has('type')) datasourceNode.set('type', bindingDatasourceType(datasource.dbtype));
    const tablePath = [...datasourcePath, 'tables', table.name];
    const tableNode = ensureMap(document, tablePath);
    const primary = table.columns.filter((column) => column.primary).map((column) => column.name);
    if (!tableNode.has('keys')) {
      setFlowList(document, [...tablePath, 'keys', 'primary'], primary);
    }
    const columns = ensureMap(document, [...tablePath, 'columns']);
    const selectedColumns = new Set([...primary, ...end.keys, ...end.joinOn]);
    for (const column of table.columns) {
      if (selectedColumns.has(column.name) && !columns.has(column.name)) {
        columns.set(column.name, document.createNode({ type: inferType(column.type) ?? 'string' }));
      }
    }
    writeRelationshipEnd(document, [...path, side], {
      ...end,
      datasource: `${alias}.tables.${table.name}`,
    });
  }
  return serialize(document);
}

export function removeRelationshipBinding(content: string, name: string): string {
  return editOntologyBindings(content, { classBindings: [], relationshipBindings: [name] });
}

const BINDING_SECTIONS = ['classBindings', 'relationshipBindings'] as const;
export type BindingRemovals = Record<(typeof BINDING_SECTIONS)[number], string[]>;

function bindingValuesEqual(left: unknown, right: unknown): boolean {
  const sorted = (_key: string, value: unknown) => {
    const map = asStringMap(value);
    return map ? Object.fromEntries(Object.keys(map).sort().map((name) => [name, map[name]])) : value;
  };
  return JSON.stringify(left, sorted) === JSON.stringify(right, sorted);
}

/** Replay changed binding entries without overwriting later edits to other entries. */
export function replayBindingDraftChange(content: string, from: string, to: string): string {
  if (from === to || content === to) return content;
  if (content === from && to.trim()) return to;
  if (!content.trim()) throw new BindingModelError('The binding changed after this edit.');
  const document = parseEditableDocument(content);
  const read = (value: string) => value.trim() ? asStringMap(parseEditableDocument(value).toJS()) ?? {} : {};
  const previous = read(from);
  const next = read(to);
  const current = asStringMap(document.toJS()) ?? {};
  for (const section of BINDING_SECTIONS) {
    const before = asStringMap(previous[section]) ?? {};
    const after = asStringMap(next[section]) ?? {};
    const entries = asStringMap(current[section]) ?? {};
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (bindingValuesEqual(before[name], after[name]) || bindingValuesEqual(entries[name], after[name])) continue;
      if (!bindingValuesEqual(entries[name], before[name])) throw new BindingModelError('The binding changed after this edit.');
      const path = [section, name];
      detachBindingAliases(document, path);
      if (Object.hasOwn(after, name)) document.setIn(path, document.createNode(after[name]));
      else document.deleteIn(path);
    }
  }
  // Resource declarations may now be shared. Restore missing additions on redo and retain those in use on undo.
  const restoreResources = (path: string[], before: StringMap, after: StringMap) => {
    for (const [name, value] of Object.entries(after)) {
      const nextPath = [...path, name];
      if (!Object.hasOwn(before, name) && !document.hasIn(nextPath)) {
        document.setIn(nextPath, document.createNode(value));
      } else {
        const nested = asStringMap(value);
        if (nested && getMap(document, nextPath)) restoreResources(nextPath, asStringMap(before[name]) ?? {}, nested);
      }
    }
  };
  restoreResources(['datasources'], asStringMap(previous.datasources) ?? {}, asStringMap(next.datasources) ?? {});
  return serialize(document);
}

export function editOntologyBindings(
  content: string,
  removals: BindingRemovals,
  restoreFrom?: string,
): string {
  if (!content.trim() || !BINDING_SECTIONS.some((section) => removals[section].length)) return content;
  if (restoreFrom && content === editOntologyBindings(restoreFrom, removals)) return restoreFrom;
  const document = parseEditableDocument(content);
  const previousDocument = restoreFrom ? parseEditableDocument(restoreFrom) : null;
  let changed = false;
  for (const section of BINDING_SECTIONS) {
    const previous = previousDocument && getMap(previousDocument, [section]);
    const bindings = getMap(document, [section]);
    for (const name of removals[section]) {
      if (previous?.has(name) && !bindings?.has(name)) {
        ensureMap(document, [section]).set(name, previous.get(name, true));
        changed = true;
      } else if (!previousDocument && bindings?.delete(name)) {
        changed = true;
      }
    }
  }
  return changed ? serialize(document) : content;
}

export function orphanedOntologyBindings(binding: BindingModel, ontology: OntologyModel): BindingRemovals | null {
  if (ontology.error || binding.error) return null;
  const classNames = new Set(ontology.classes.filter((item) => !item.external).map((item) => item.name));
  const relationships = new Map<string, Set<string>>();
  for (const edge of ontology.relationships) {
    if (edge.kind !== 'relationship') continue;
    const pairs = relationships.get(edge.definitionName) ?? new Set<string>();
    pairs.add(JSON.stringify([edge.from, edge.to]));
    relationships.set(edge.definitionName, pairs);
  }
  const removals = {
    classBindings: [...binding.classBindings.keys()].filter((name) => !classNames.has(name)),
    relationshipBindings: binding.relationshipBindings.flatMap(({ name, source, target }) => {
      const pairs = relationships.get(name);
      const missingPair = source.className && target.className &&
        !pairs?.has(JSON.stringify([source.className, target.className]));
      return !pairs || missingPair ? [name] : [];
    }),
  };
  return BINDING_SECTIONS.some((section) => removals[section].length) ? removals : null;
}

/** Auto-remove only bindings made orphaned by this graph edit. */
export function deletedOntologyBindings(
  content: string,
  before: OntologyModel,
  after: OntologyModel,
): BindingRemovals | null {
  if (!content.trim() || before.error || after.error) return null;
  const binding = parseBinding(content);
  if (binding.error) throw new BindingModelError(binding.error);
  const removals = orphanedOntologyBindings(binding, after);
  if (!removals) return null;
  const previous = orphanedOntologyBindings(binding, before);
  for (const section of BINDING_SECTIONS) {
    const alreadyOrphaned = new Set(previous?.[section]);
    removals[section] = removals[section].filter((name) => !alreadyOrphaned.has(name));
  }
  return BINDING_SECTIONS.some((section) => removals[section].length) ? removals : null;
}

/** Creates `classBindings.<class>` pointing at `tablePath`, seeding keys from the table. */
export function createClassBinding(
  source: string,
  className: string,
  table: BindingSource,
): string {
  return editClassBinding(source, className, (document, path) => {
    document.setIn([...path, 'source'], table.path);
    setFlowList(document, [...path, 'keys', 'primary'], table.primaryKeys);
    ensureMap(document, [...path, 'mappings']);
  });
}

export function setClassBindingSource(
  source: string,
  className: string,
  table: BindingSource,
): string {
  return editClassBinding(source, className, (document, path) => {
    document.setIn([...path, 'source'], table.path);
    setFlowList(document, [...path, 'keys', 'primary'], table.primaryKeys);
  });
}

/** Changes only the entity's primary keys, since its source may be shared. */
export function setClassBindingPrimaryKeys(source: string, className: string, keys: string[]): string {
  return editClassBinding(source, className, (document, path) => {
    setFlowList(document, [...path, 'keys', 'primary'], keys);
  });
}

/** Sets (or clears, when `column` is empty) the column mapped to one class property. */
export function setClassBindingMapping(
  source: string,
  className: string,
  property: string,
  column: string,
): string {
  return editClassBinding(source, className, (document, path) => {
    const mappingsPath = [...path, 'mappings'];
    if (column) {
      ensureMap(document, mappingsPath).set(property, column);
      return;
    }
    getMap(document, mappingsPath)?.delete(property);
  });
}

function bindingFromContent(modelOrContent: BindingModel | string): BindingModel {
  return typeof modelOrContent === 'string' ? parseBinding(modelOrContent) : modelOrContent;
}

/** True when the property maps to a column listed in `keys.primary`. */
export function isPropertyPrimaryKeyMapping(
  modelOrContent: BindingModel | string,
  className: string,
  property: string,
): boolean {
  const model = bindingFromContent(modelOrContent);
  if (model.error) return false;
  const classBinding = model.classBindings.get(className);
  if (!classBinding) return false;
  const mapping = classBinding.mappings.find((item) => item.property === property);
  if (!mapping?.column) return false;
  return classBinding.primaryKeys.includes(mapping.column);
}

/** Plan binding changes when an ontology data property is removed. */
export function planPropertyDeletionImpact(
  content: string,
  className: string,
  property: string,
): PropertyDeletionImpact {
  if (isPropertyPrimaryKeyMapping(content, className, property)) {
    return {
      blocked: true,
      reason: 'This property maps to a primary key column and cannot be removed.',
      mappings: [],
    };
  }
  const model = parseBinding(content);
  const classBinding = model.classBindings.get(className);
  if (!classBinding) {
    return { blocked: false, mappings: [], reason: 'No class binding; no mapping to remove.' };
  }
  if (!classBinding.mappings.some((item) => item.property === property)) {
    return { blocked: false, mappings: [], reason: 'No binding mapping for this property.' };
  }
  return { blocked: false, mappings: [`classBindings.${className}.mappings.${property}`] };
}

/** Remove one `mappings.<property>` entry when present. */
export function removeClassBindingMapping(content: string, className: string, property: string): string {
  if (!content.trim()) return content;
  const model = parseBinding(content);
  if (model.error) throw new BindingModelError(model.error);
  const classBinding = model.classBindings.get(className);
  if (!classBinding?.mappings.some((item) => item.property === property)) {
    return content;
  }
  return setClassBindingMapping(content, className, property, '');
}

function collectDatasourceReferences(model: BindingModel): Set<string> {
  const references = new Set<string>();
  const add = (path: string) => {
    const trimmed = readString(path);
    if (trimmed && SOURCE_PATH.test(trimmed)) references.add(trimmed);
  };
  for (const classBinding of model.classBindings.values()) add(classBinding.source);
  for (const relationship of model.relationshipBindings) {
    add(relationship.source.datasource);
    add(relationship.target.datasource);
    add(relationship.bridge?.datasource ?? '');
    add(relationship.props?.datasource ?? '');
  }
  return references;
}

function datasourceResourcePath(source: BindingSource): string {
  return `datasources.${source.datasource}.${source.kind}.${source.name}`;
}

function planDatasourcePrune(binding: BindingModel, remainingRefs: Set<string>): Pick<ClassDeletionImpact, 'datasourceResources' | 'emptyDatasourceAliases'> {
  const datasourceResources: string[] = [];
  const aliasesWithKeptResources = new Set<string>();

  for (const source of binding.sourcesByPath.values()) {
    if (remainingRefs.has(source.path)) {
      aliasesWithKeptResources.add(source.datasource);
      continue;
    }
    datasourceResources.push(datasourceResourcePath(source));
  }

  const emptyDatasourceAliases = binding.datasources
    .map(({ alias }) => alias)
    .filter((alias) => {
      const declared = [...binding.sourcesByPath.values()].some((source) => source.datasource === alias);
      if (!declared) return false;
      const kept = [...binding.sourcesByPath.values()].some(
        (source) => source.datasource === alias && remainingRefs.has(source.path),
      );
      return !kept && !aliasesWithKeptResources.has(alias);
    });

  return {
    datasourceResources: [...new Set(datasourceResources)].sort(),
    emptyDatasourceAliases: [...new Set(emptyDatasourceAliases)].sort(),
  };
}

/** Compute binding removals and datasource prune targets after a class delete. */
export function planClassDeletionImpact(
  content: string,
  ontologyAfterOrClassName: OntologyModel | string,
  ontologyBefore?: OntologyModel,
): ClassDeletionImpact {
  const emptyImpact: ClassDeletionImpact = {
    classBindings: [],
    relationshipBindings: [],
    datasourceResources: [],
    emptyDatasourceAliases: [],
  };
  if (!content.trim()) return emptyImpact;
  const binding = parseBinding(content);
  if (binding.error) throw new BindingModelError(binding.error);

  let removals: BindingRemovals = { classBindings: [], relationshipBindings: [] };
  if (typeof ontologyAfterOrClassName === 'string') {
    const className = ontologyAfterOrClassName;
    removals = {
      classBindings: binding.classBindings.has(className) ? [className] : [],
      relationshipBindings: binding.relationshipBindings
        .filter((relationship) => relationship.source.className === className || relationship.target.className === className)
        .map((relationship) => relationship.name),
    };
  } else if (ontologyBefore) {
    removals = deletedOntologyBindings(content, ontologyBefore, ontologyAfterOrClassName) ?? removals;
  } else {
    removals = orphanedOntologyBindings(binding, ontologyAfterOrClassName) ?? removals;
  }

  const remainingClassBindings = new Map(binding.classBindings);
  for (const name of removals.classBindings) remainingClassBindings.delete(name);
  const remainingRelationships = binding.relationshipBindings.filter(
    (relationship) => !removals.relationshipBindings.includes(relationship.name),
  );
  const remainingRefs = collectDatasourceReferences({
    ...binding,
    classBindings: remainingClassBindings,
    relationshipBindings: remainingRelationships,
  });
  const prune = planDatasourcePrune(binding, remainingRefs);

  return {
    classBindings: [...removals.classBindings].sort(),
    relationshipBindings: [...removals.relationshipBindings].sort(),
    ...prune,
  };
}

/** Remove class/relationship bindings then prune unreferenced datasource resources. */
export function applyClassDeletionToBinding(content: string, impact: ClassDeletionImpact): string {
  if (!content.trim()) return content;
  if (!impact.classBindings.length && !impact.relationshipBindings.length &&
    !impact.datasourceResources.length && !impact.emptyDatasourceAliases.length) {
    return content;
  }
  let next = content;
  if (impact.classBindings.length || impact.relationshipBindings.length) {
    next = editOntologyBindings(next, {
      classBindings: impact.classBindings,
      relationshipBindings: impact.relationshipBindings,
    });
  }
  if (!impact.datasourceResources.length && !impact.emptyDatasourceAliases.length) {
    return next;
  }
  const document = parseEditableDocument(next);
  let changed = false;
  for (const resourcePath of impact.datasourceResources) {
    const [, alias, kind, name] = resourcePath.split('.');
    if (!alias || !kind || !name) continue;
    const path = ['datasources', alias, kind, name];
    if (document.hasIn(path)) {
      document.deleteIn(path);
      changed = true;
    }
  }
  for (const alias of impact.emptyDatasourceAliases) {
    const datasource = getMap(document, ['datasources', alias]);
    if (!datasource) continue;
    const hasResources = SOURCE_KINDS.some((kind) => (getMap(document, ['datasources', alias, kind])?.items.length ?? 0) > 0);
    if (!hasResources) {
      document.deleteIn(['datasources', alias]);
      changed = true;
    }
  }
  return changed || impact.classBindings.length || impact.relationshipBindings.length ? serialize(document) : next;
}

/** Plan and apply binding cleanup after deleting one ontology class. */
export function cascadeRemoveClassFromBinding(
  content: string,
  className: string,
  ontologyAfter: OntologyModel,
  ontologyBefore?: OntologyModel,
): string {
  if (!content.trim()) return content;
  const impact = ontologyBefore
    ? planClassDeletionImpact(content, ontologyAfter, ontologyBefore)
    : planClassDeletionImpact(content, className);
  if (!impact.classBindings.includes(className) && parseBinding(content).classBindings.has(className)) {
    impact.classBindings.push(className);
    impact.classBindings.sort();
  }
  return applyClassDeletionToBinding(content, impact);
}

export function addClassBindingMappings(
  source: string,
  className: string,
  mappings: ClassBindingMapping[],
): string {
  return editClassBinding(source, className, (document, path) => {
    const map = ensureMap(document, [...path, 'mappings']);
    for (const mapping of mappings) {
      map.set(mapping.property, mapping.column);
    }
  });
}

export function removeClassBinding(source: string, className: string): string {
  const document = parseEditableDocument(source);
  getMap(document, ['classBindings'])?.delete(className);
  return serialize(document);
}

export type BindingDatasourceOption = {
  name: string;
  dbtype: string;
};

function bindingAlias(name: string): string {
  const alias = name.trim().replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '');
  return alias || 'datasource';
}

function bindingTableName(className: string): string {
  const name = className.trim().replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '');
  return name || 'table';
}

/** Engines aol-db can query; the binding schema accepts only `rdbms` for them. */
const BINDABLE_DB_TYPES: Record<string, true> = {
  mysql: true, doris: true, hive: true, postgresql: true, clickhouse: true, sqlserver: true, sqlite: true,
};

/** Live dbtype is a dialect; unbindable engines keep their type so the schema rejects the binding. */
function bindingDatasourceType(dbtype: string | undefined): string {
  return dbtype && !BINDABLE_DB_TYPES[dbtype] ? dbtype : 'rdbms';
}

/** Maps a live column type onto an AOL datatype; callers fall back to string. */
export function inferType(raw: string): string | undefined {
  const type = raw.trim().toLowerCase();
  if (/bool|\bbit\b/.test(type)) return 'boolean';
  if (/date|time/.test(type)) return type === 'date' ? 'date' : 'datetime';
  if (/json/.test(type)) return 'object';
  if (/decimal|numeric|float|double|real/.test(type)) return 'number';
  if (/\b(?:tinyint|smallint|mediumint|int|integer|bigint|serial|bigserial|u?int(?:32|64))\b/.test(type)) return 'integer';
  if (type === 'string' || /char|text|uuid|enum/.test(type)) return 'string';
  const family = bindingTypeFamily(raw);
  if (family === 'text') return 'string';
  if (family === 'number') return 'number';
}

/**
 * Fill a class binding from its properties and one platform datasource.
 * Existing mappings are kept. Missing properties become same-named columns.
 */
export function generateClassBindingTemplate(
  source: string,
  metadata: OntologyMetadata,
  className: string,
  properties: OntologyDataProperty[],
  datasource: BindingDatasourceOption,
): string {
  const document = parseEditableDocument(source.trim() ? source : createBindingSkeleton(metadata));
  const previous = parseBinding(serialize(document)).classBindings.get(className);
  const alias = bindingAlias(datasource.name);
  const table = bindingTableName(className);
  const datasourcePath = ['datasources', alias];
  ensureMap(document, datasourcePath);
  document.setIn([...datasourcePath, 'type'], bindingDatasourceType(datasource.dbtype));
  document.setIn([...datasourcePath, 'connection'], datasource.name);
  const tablePath = [...datasourcePath, 'tables', table];
  ensureMap(document, tablePath);
  const columns = ensureMap(document, [...tablePath, 'columns']);
  const required = properties.filter((property) => property.required).map((property) => property.name);
  const primary =
    previous && previous.primaryKeys.length > 0
      ? previous.primaryKeys
      : required.length > 0
        ? required
        : properties.slice(0, 1).map((property) => property.name);
  setFlowList(document, [...tablePath, 'keys', 'primary'], primary);
  const classPath = ['classBindings', className];
  ensureMap(document, classPath);
  document.setIn([...classPath, 'source'], `${alias}.tables.${table}`);
  setFlowList(document, [...classPath, 'keys', 'primary'], primary);
  const mappings = ensureMap(document, [...classPath, 'mappings']);
  for (const property of properties) {
    if (mappings.get(property.name) == null) {
      mappings.set(property.name, property.name);
    }
    if (columns.get(property.name) == null) {
      columns.set(property.name, document.createNode({ type: property.datatype || 'string' }));
    }
  }
  return serialize(document);
}

/** Point one property at a column, seeding undeclared columns on a table used only by this class. */
export function setClassBindingColumn(
  source: string,
  className: string,
  property: string,
  column: string,
  datatype: string,
): string {
  const mapped = setClassBindingMapping(source, className, property, column);
  if (!column) {
    return mapped;
  }
  const parsed = parseBinding(mapped);
  const binding = parsed.classBindings.get(className);
  const table = binding ? parsed.sourcesByPath.get(binding.source) : undefined;
  if (!binding || !table || table.kind !== 'tables' || table.columns.some((item) => item.name === column)) {
    return mapped;
  }
  const shared = [...parsed.classBindings.values()].some((other) =>
    other.className !== className && other.source === binding.source,
  );
  if (shared) {
    return mapped;
  }
  const document = parseEditableDocument(mapped);
  const columns = ensureMap(document, [
    'datasources',
    table.datasource,
    'tables',
    table.name,
    'columns',
  ]);
  columns.set(column, document.createNode({ type: datatype || 'string' }));
  return serialize(document);
}

export type DatabaseSchemaColumn = {
  name: string;
  type: string;
  primary?: boolean;
};

export type DatabaseSchemaTable = {
  name: string;
  columns: DatabaseSchemaColumn[];
};

export type OntologyBindingClass = {
  name: string;
  external?: boolean;
};

export type OntologyBindingRelationship = {
  name: string;
  from: string;
  to: string;
  kind: string;
};

function columnByName<Column extends BindingColumn>(table: { columns: Column[] }, name: string): Column | undefined {
  const exact = table.columns.find((column) => column.name === name);
  if (exact) return exact;
  const key = normalizeColumnName(name);
  if (!key) return undefined;
  const candidates = table.columns.filter((column) => normalizeColumnName(column.name) === key);
  return candidates.length === 1 ? candidates[0] : undefined;
}

function joinColumns(
  sourceClass: string,
  sourceTable: DatabaseSchemaTable,
  targetTable: DatabaseSchemaTable,
  relationshipName: string,
): string[] {
  const primary = sourceTable.columns.filter((column) => column.primary);
  const keys = primary.length > 0 ? primary : sourceTable.columns.slice(0, 1);
  return keys.flatMap((key) => {
    const genericId = normalizeIdentifier(key.name) === 'id';
    const candidates = [
      `${sourceClass}${key.name}`,
      `${sourceTable.name}${key.name}`,
      relationshipName,
      `${relationshipName}${key.name}`,
      ...(genericId ? [] : [key.name]),
    ];
    for (const candidate of candidates) {
      const column = columnByName(targetTable, candidate);
      if (!column || isTypeMismatch(key.type, column.type)) {
        continue;
      }
      return [column.name];
    }
    return [];
  });
}

/**
 * Builds a binding for every class and relationship that matches a real table.
 * A class matches a table by name. A property maps only when a column has the
 * same name and a compatible type. Unmatched nodes are left out.
 */
export function generateOntologyBinding(
  metadata: OntologyMetadata,
  classes: OntologyBindingClass[],
  properties: OntologyDataProperty[],
  relationships: OntologyBindingRelationship[],
  datasource: BindingDatasourceOption,
  tables: DatabaseSchemaTable[],
): { yaml: string; classCount: number; relationshipCount: number } {
  const document = parseEditableDocument(createBindingSkeleton(metadata));
  const alias = bindingAlias(datasource.name);
  const datasourcePath = ['datasources', alias];
  ensureMap(document, datasourcePath);
  document.setIn([...datasourcePath, 'type'], bindingDatasourceType(datasource.dbtype));
  document.setIn([...datasourcePath, 'connection'], datasource.name);

  const tablesByName = new Map<string, DatabaseSchemaTable>();
  for (const table of tables) {
    const key = normalizeIdentifier(table.name);
    if (key && !tablesByName.has(key)) {
      tablesByName.set(key, table);
    }
  }
  const matched = new Map<string, { table: DatabaseSchemaTable; source: string }>();

  for (const classItem of classes) {
    if (classItem.external) {
      continue;
    }
    const table = tablesByName.get(normalizeIdentifier(classItem.name));
    if (!table) {
      continue;
    }
    const owned = properties.filter((property) => property.owner === classItem.name);
    const mappings = owned.flatMap((property) => {
      const column = columnByName(table, property.name);
      if (!column || isTypeMismatch(property.datatype, column.type)) {
        return [];
      }
      return [{ property: property.name, column }];
    });
    const primary = table.columns.filter((column) => column.primary).map((column) => column.name);
    const keys = primary;
    const tablePath = [...datasourcePath, 'tables', table.name];
    ensureMap(document, tablePath);
    if (keys.length) setFlowList(document, [...tablePath, 'keys', 'primary'], keys);
    const columns = ensureMap(document, [...tablePath, 'columns']);
    const written = new Set<string>();
    for (const column of table.columns.filter((item) => keys.includes(item.name))) {
      columns.set(column.name, document.createNode({ type: inferType(column.type) ?? 'string' }));
      written.add(column.name);
    }
    for (const mapping of mappings) {
      if (written.has(mapping.column.name)) {
        continue;
      }
      columns.set(mapping.column.name, document.createNode({ type: inferType(mapping.column.type) ?? 'string' }));
      written.add(mapping.column.name);
    }
    const classPath = ['classBindings', classItem.name];
    ensureMap(document, classPath);
    const source = `${alias}.tables.${table.name}`;
    document.setIn([...classPath, 'source'], source);
    if (keys.length) setFlowList(document, [...classPath, 'keys', 'primary'], keys);
    const mappingNode = ensureMap(document, [...classPath, 'mappings']);
    for (const mapping of mappings) {
      mappingNode.set(mapping.property, mapping.column.name);
    }
    matched.set(classItem.name, { table, source });
  }

  let relationshipCount = 0;
  for (const relationship of relationships) {
    if (relationship.kind !== 'relationship') {
      continue;
    }
    const sourceMatch = matched.get(relationship.from);
    const targetMatch = matched.get(relationship.to);
    if (!sourceMatch || !targetMatch) {
      continue;
    }
    const sourceKeys = sourceMatch.table.columns
      .filter((column) => column.primary)
      .map((column) => column.name);
    const targetKeys = targetMatch.table.columns
      .filter((column) => column.primary)
      .map((column) => column.name);
    const targetJoin = joinColumns(relationship.from, sourceMatch.table, targetMatch.table, relationship.name);
    if (!sourceKeys.length || !targetKeys.length || targetJoin.length !== sourceKeys.length ||
      new Set(targetJoin).size !== targetJoin.length) continue;
    const path = ['relationshipBindings', relationship.name];
    if (getMap(document, path)) continue;
    writeRelationshipEnd(document, [...path, 'source'], {
      className: relationship.from, datasource: sourceMatch.source, keys: sourceKeys, joinOn: sourceKeys,
    });
    writeRelationshipEnd(document, [...path, 'target'], {
      className: relationship.to, datasource: targetMatch.source, keys: targetKeys, joinOn: targetJoin,
    });
    const targetColumns = ensureMap(document, ['datasources', alias, 'tables', targetMatch.table.name, 'columns']);
    for (const column of targetMatch.table.columns) {
      if (targetJoin.includes(column.name) && !targetColumns.has(column.name)) {
        targetColumns.set(column.name, document.createNode({ type: inferType(column.type) ?? 'string' }));
      }
    }
    relationshipCount += 1;
  }

  return {
    yaml: serialize(document),
    classCount: matched.size,
    relationshipCount,
  };
}

/**
 * Merges one live table into the binding for an existing class. The caller
 * supplies only approved property/column pairs; existing mappings win so an
 * import can never silently repoint a business property.
 */
export function mergeClassBindingFromTable(
  source: string,
  metadata: OntologyMetadata,
  className: string,
  datasource: BindingDatasourceOption,
  table: DatabaseSchemaTable,
  mappings: ClassBindingMapping[],
): string {
  return writeClassBindingFromTable(source, metadata, className, datasource, table, mappings);
}

/** Uses the mappings and keys confirmed for the new table, preserving shared resources. */
export function replaceClassBindingFromTable(
  source: string,
  metadata: OntologyMetadata,
  className: string,
  datasource: BindingDatasourceOption,
  table: DatabaseSchemaTable,
  mappings: ClassBindingMapping[],
  replacement: { source: string; primaryKeys: string[]; relationships?: readonly OntologyRelationship[] },
): string {
  const columns = new Set(table.columns.map((column) => column.name));
  if (replacement.primaryKeys.some((key) => !columns.has(key)) ||
    mappings.some(({ column }) => !columns.has(column))) {
    throw new BindingModelError('The selected mapping or primary key is not on the new table.');
  }
  const next = writeClassBindingFromTable(source, metadata, className, datasource, table, mappings, replacement);
  return preserveLegacyRelationshipSources(source, next, replacement.relationships ?? []);
}

function preserveLegacyRelationshipSources(source: string, next: string, ontology: readonly OntologyRelationship[]): string {
  const before = parseBinding(source);
  const after = parseBinding(next);
  let document: EditableDocument | undefined;
  for (const relationship of before.relationshipBindings) {
    const classes = relationshipEndClasses(relationship, ontology);
    const legacyEnds = (['source', 'target'] as const).filter((side) => !relationship[side].datasource.includes('.'));
    const endpoints = legacyEnds.map((side) => ({
      side,
      className: classes[side],
      oldTable: relationshipBindingTable(before, relationship[side], classes[side]),
      newTable: relationshipBindingTable(after, relationship[side], classes[side]),
    }));
    if (!endpoints.some(({ oldTable, newTable }) => oldTable && oldTable.path !== newTable?.path)) continue;
    document ??= parseEditableDocument(next);
    const relationshipPath = ['relationshipBindings', relationship.name];
    detachBindingAliases(document, relationshipPath);
    // Specify both legacy endpoints together so the pair can be validated against its original tables.
    for (const { side, className, oldTable } of endpoints) {
      const end = relationship[side];
      const classBinding = before.classBindings.get(className);
      const classKeys = classBinding?.source === oldTable?.path ? classBinding?.primaryKeys : undefined;
      const keys = end.keys.length ? end.keys : classKeys?.length ? classKeys : oldTable?.primaryKeys ?? [];
      if (!className || !oldTable || !keys.length) {
        throw new BindingModelError(`Specify the table and keys for relationship “${relationship.name}” before changing the bound table.`);
      }
      const path = [...relationshipPath, side];
      document.setIn([...path, 'class'], className);
      document.setIn([...path, 'datasource'], oldTable.path);
      if (!end.keys.length) setFlowList(document, [...path, 'keys'], keys);
    }
  }
  return document ? serialize(document) : next;
}

function writeClassBindingFromTable(
  source: string,
  metadata: OntologyMetadata,
  className: string,
  datasource: BindingDatasourceOption,
  table: DatabaseSchemaTable,
  mappings: ClassBindingMapping[],
  replacement?: { source: string; primaryKeys: string[] },
): string {
  const document = parseEditableDocument(source.trim() ? source : createBindingSkeleton(metadata));
  const classPath = ['classBindings', className];
  if (replacement) detachBindingAliases(document, classPath);
  const previous = readString(document.getIn([...classPath, 'source']));
  if (replacement && (!previous || previous !== replacement.source)) {
    throw new BindingModelError('The existing binding changed. Reopen the replacement preview.');
  }
  const suffix = `.tables.${table.name}`;
  const sourceAlias = previous.split('.')[0];
  const previousAlias = previous.endsWith(suffix) ? previous.slice(0, -suffix.length) : '';
  const connectionFor = (alias: string) =>
    readString(document.getIn(['datasources', alias, 'connection'])) || alias;
  let alias = previousAlias && connectionFor(previousAlias) === datasource.name ? previousAlias : '';
  if (!alias) {
    const definitions = getMap(document, ['datasources']);
    const aliases = (definitions?.items ?? []).flatMap(({ key, value }) =>
      isScalar(key) && typeof key.value === 'string' && isMap(value) && connectionFor(key.value) === datasource.name
        ? [key.value]
        : [],
    );
    const baseAlias = bindingAlias(datasource.name);
    alias = aliases.find((candidate) => getMap(document, ['datasources', candidate, 'tables', table.name])) ??
      aliases[0] ?? baseAlias;
    for (let suffix = 2; (definitions?.has(alias) && !aliases.includes(alias)) ||
      (alias === sourceAlias && connectionFor(alias) !== datasource.name); suffix += 1) {
      alias = `${baseAlias}_${suffix}`;
    }
  }
  const datasourcePath = ['datasources', alias];
  const target = `${alias}.tables.${table.name}`;
  if (!replacement && previous && (previous !== target || connectionFor(alias) !== datasource.name)) {
    throw new BindingModelError('Existing binding points to a different table or datasource.');
  }
  const datasourceNode = ensureMap(document, datasourcePath);
  if (!datasourceNode.has('type')) datasourceNode.set('type', bindingDatasourceType(datasource.dbtype));
  if (!datasourceNode.has('connection')) datasourceNode.set('connection', datasource.name);

  const tablePath = [...datasourcePath, 'tables', table.name];
  const tablePrimaryPath = [...tablePath, 'keys', 'primary'];
  const livePrimary = table.columns.filter((column) => column.primary).map((column) => column.name);
  const declaredPrimary = document.getIn(tablePrimaryPath, true);
  const primary = isNode(declaredPrimary) ? readStrings(declaredPrimary.toJS(document)) : livePrimary;
  if (!document.hasIn(tablePath)) {
    setFlowList(document, tablePrimaryPath, primary);
  }
  const columns = ensureMap(document, [...tablePath, 'columns']);
  const selectedColumns = new Set([...primary, ...(replacement?.primaryKeys ?? []), ...mappings.map((mapping) => mapping.column)]);
  for (const column of table.columns) {
    if (selectedColumns.has(column.name) && !columns.has(column.name)) {
      columns.set(column.name, document.createNode({ type: inferType(column.type) ?? 'string' }));
    }
  }

  ensureMap(document, classPath);
  document.setIn([...classPath, 'source'], target);
  const classPrimaryPath = [...classPath, 'keys', 'primary'];
  if (replacement || !document.hasIn(classPrimaryPath)) {
    setFlowList(document, classPrimaryPath, replacement?.primaryKeys ?? primary);
  }
  const mappingsPath = [...classPath, 'mappings'];
  if (replacement) {
    document.setIn(mappingsPath, document.createNode({}));
  }
  const mappingNode = ensureMap(document, mappingsPath);
  for (const mapping of mappings) {
    if (mappingNode.get(mapping.property) == null) {
      mappingNode.set(mapping.property, mapping.column);
    }
  }
  return serialize(document);
}

export function createBindingSkeleton(metadata: OntologyMetadata): string {
  return [
    `binding: ${metadata.ontology}.default`,
    `boundOntology: ${metadata.ontology}`,
    `boundOntologyVersion: ${metadata.version}`,
    `description: ${metadata.displayName} 数据源绑定`,
    '',
    'datasources: {}',
    '',
    'classBindings: {}',
    '',
    'relationshipBindings: {}',
    '',
  ].join('\n');
}

function normalizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeColumnName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\p{Script=Han}]/gu, '');
}

/** Pairs unmapped properties with same-named columns (case / underscore insensitive). */
export function suggestMappings(
  properties: OntologyDataProperty[],
  table: Pick<BindingSource, 'columns'>,
  existing: ClassBindingMapping[],
): ClassBindingMapping[] {
  const mapped = new Set(existing.map((mapping) => mapping.property));
  return properties
    .filter((property) => !mapped.has(property.name))
    .flatMap((property) => {
      const column = columnByName(table, property.name);
      return column && !isTypeMismatch(property.datatype, column.type)
        ? [{ property: property.name, column: column.name }] : [];
    });
}

/** True when both types are known and belong to different families (text / number / boolean / time). */
export function isTypeMismatch(propertyType?: string, columnType?: string): boolean {
  const left = bindingTypeFamily(propertyType ?? '');
  const right = bindingTypeFamily(columnType ?? '');
  return Boolean(left && right && left !== right);
}

export function classBindingIssues(
  binding: ClassBinding,
  table: BindingSource | undefined,
  properties: OntologyDataProperty[],
): BindingIssue[] {
  const issues: BindingIssue[] = [];
  if (!table) {
    issues.push({ level: 'error', key: 'com_ui_ontology_binding_issue_source', params: { source: binding.source } });
    return issues;
  }
  const columns = new Map(table.columns.map((column) => [column.name, column]));
  const propertiesByName = new Map(properties.map((property) => [property.name, property]));
  const mapped = new Set<string>();

  if (binding.primaryKeys.length === 0) {
    issues.push({ level: 'error', key: 'com_ui_ontology_binding_issue_no_keys' });
  }
  for (const key of binding.primaryKeys) {
    if (!columns.has(key)) {
      issues.push({ level: 'error', key: 'com_ui_ontology_binding_issue_key', params: { column: key } });
    }
  }
  for (const mapping of binding.mappings) {
    mapped.add(mapping.property);
    const property = propertiesByName.get(mapping.property);
    const column = columns.get(mapping.column);
    if (!property) {
      issues.push({
        level: 'error',
        key: 'com_ui_ontology_binding_issue_property',
        params: { property: mapping.property },
      });
    }
    if (!column) {
      issues.push({
        level: 'error',
        key: 'com_ui_ontology_binding_issue_column',
        params: { property: mapping.property, column: mapping.column },
      });
    }
    if (property && column && isTypeMismatch(property.datatype, column.type)) {
      issues.push({
        level: 'warning',
        key: 'com_ui_ontology_binding_issue_type',
        params: { property: property.name, type: property.datatype, columnType: column.type },
      });
    }
  }
  for (const property of properties) {
    if (property.required && !mapped.has(property.name)) {
      issues.push({
        level: 'warning',
        key: 'com_ui_ontology_binding_issue_required',
        params: { property: property.name },
      });
    }
  }
  return issues;
}
