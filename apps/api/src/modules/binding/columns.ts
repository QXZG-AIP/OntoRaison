import yaml from 'js-yaml';
import { bindingTypeFamily as typeFamily } from '@ontology/shared';
import type { BindingValidationIssue } from './validate.js';

export { typeFamily };

type StringMap = Record<string, unknown>;

export type LiveColumn = {
  name: string;
  type: string;
};

export type ColumnLookup =
  | { columns: LiveColumn[] }
  | { error: string };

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

function propertyDatatype(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  const definition = asStringMap(value);
  return readString(definition?.type);
}

function ontologyDefinitions(ontologyContent: string): StringMap {
  let rootValue: unknown;
  try {
    rootValue = yaml.load(ontologyContent);
  } catch {
    return {};
  }
  return asStringMap(rootValue) ?? {};
}

type SourceKind = 'tables' | 'views' | 'queries';

const SOURCE_KINDS = new Set<SourceKind>(['tables', 'views', 'queries']);

function sourceParts(source: string): { alias: string; kind: SourceKind; name: string } | null {
  const parts = source.split('.').map((part) => part.trim());
  if (parts.length !== 3 || !parts[0] || !parts[2]) {
    return null;
  }
  const kind = parts[1] as SourceKind;
  if (!SOURCE_KINDS.has(kind)) {
    return null;
  }
  return { alias: parts[0], kind, name: parts[2] };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item) => readString(item)).filter(Boolean);
}

/**
 * A named query declares its projection in the binding file, so its columns are
 * read from `datasources.<alias>.queries.<name>.columns` instead of the database.
 */
function queryColumns(datasource: StringMap | null, queryName: string): ColumnLookup {
  const query = asStringMap(asStringMap(datasource?.queries)?.[queryName]);
  if (!query) {
    return { error: 'query_not_found' };
  }
  const columns = asStringMap(query.columns);
  if (!columns) {
    return { columns: [] };
  }
  return {
    columns: Object.entries(columns).flatMap(([name, raw]) => {
      const type = propertyDatatype(raw);
      return name && type ? [{ name, type }] : [];
    }),
  };
}

function endpointNames(value: unknown): string[] {
  return typeof value === 'string' ? [value.trim()] : stringList(value);
}

function findColumn(columns: LiveColumn[], name: string): LiveColumn | undefined {
  return columns.find((column) => column.name.toLowerCase() === name.toLowerCase());
}

function validKeyList(names: string[]): boolean {
  return names.length > 0 && new Set(names.map((name) => name.toLowerCase())).size === names.length;
}

function validJoin(left: LiveColumn[], leftNames: string[], right: LiveColumn[], rightNames: string[]): boolean {
  return leftNames.length === rightNames.length && validKeyList(leftNames) && validKeyList(rightNames) &&
    leftNames.every((name, index) => {
      const leftColumn = findColumn(left, name);
      const rightColumn = findColumn(right, rightNames[index]);
      if (!leftColumn || !rightColumn) return false;
      const leftType = typeFamily(leftColumn.type);
      const rightType = typeFamily(rightColumn.type);
      return !leftType || !rightType || leftType === rightType;
    });
}

function matchesRelationship(definition: StringMap | null, from: string, to: string): boolean {
  if (!definition || !from || !to) return false;
  if (Array.isArray(definition.pairs)) {
    return definition.pairs.some((value) => {
      const pair = asStringMap(value);
      return readString(pair?.from) === from && readString(pair?.to) === to;
    });
  }
  return endpointNames(definition.from).includes(from) && endpointNames(definition.to).includes(to);
}

function mappedPropertyType(classes: StringMap, className: string, property: string): string {
  const pending = [className];
  const visited = new Set<string>();
  for (const name of pending) {
    if (visited.has(name) || !Object.hasOwn(classes, name)) continue;
    visited.add(name);
    const definition = asStringMap(classes[name]);
    const properties = asStringMap(definition?.properties);
    if (properties && Object.hasOwn(properties, property)) return propertyDatatype(properties[property]);
    const parents = definition?.subclassOf;
    pending.push(...(typeof parents === 'string' ? [parents] : stringList(parents)));
  }
  return '';
}

/**
 * Checks every class-binding field against the columns of the named source:
 * a live datasource table/view, or the projection a named query declares.
 * A wrong name or a different type family is an issue.
 */
export async function collectBindingColumnIssues(
  bindingContent: string,
  ontologyContent: string,
  lookup: (connectionName: string, tableName: string) => Promise<ColumnLookup>,
): Promise<string[]> {
  let rootValue: unknown;
  try {
    rootValue = yaml.load(bindingContent);
  } catch {
    return [];
  }
  const root = asStringMap(rootValue);
  const classBindings = asStringMap(root?.classBindings) ?? {};
  const relationshipBindings = asStringMap(root?.relationshipBindings) ?? {};
  const datasources = asStringMap(root?.datasources);

  const definitions = ontologyDefinitions(ontologyContent);
  const classes = asStringMap(definitions.classes) ?? {};
  const relationships = asStringMap(definitions.relationships) ?? {};
  const issues: string[] = [];
  const seen = new Map<string, ColumnLookup>();

  const loadColumns = async (source: NonNullable<ReturnType<typeof sourceParts>>) => {
    const datasource = asStringMap(datasources?.[source.alias]);
    const connectionName = readString(datasource?.connection) || source.alias;
    const cacheAlias = source.kind === 'queries' ? source.alias : connectionName;
    const cacheKey = `${cacheAlias}\n${source.kind}\n${source.name}`;
    let loaded = seen.get(cacheKey);
    if (!loaded) {
      loaded = source.kind === 'queries'
        ? queryColumns(datasource, source.name)
        : await lookup(connectionName, source.name);
      seen.set(cacheKey, loaded);
    }
    if ('error' in loaded) {
      issues.push(loaded.error === 'not_found'
        ? `Binding datasource “${connectionName}” was not found.`
          : loaded.error === 'query_not_found'
          ? `Binding query “${source.name}” was not found on datasource “${source.alias}”.`
          : `Binding datasource “${connectionName}” could not be read: ${loaded.error}`);
      return null;
    }
    if (!loaded.columns.length && source.kind !== 'queries') {
      issues.push(`Binding ${source.kind === 'views' ? 'view' : 'table'} “${source.name}” was not found on datasource “${connectionName}”.`);
      return null;
    }
    return { connectionName, columns: loaded.columns };
  };

  for (const [className, rawBinding] of Object.entries(classBindings)) {
    const binding = asStringMap(rawBinding);
    const definition = Object.hasOwn(classes, className) ? asStringMap(classes[className]) : null;
    if (!definition) {
      issues.push(`Binding class “${className}” does not exist.`);
      continue;
    }
    if (!binding) {
      issues.push(`Binding class “${className}” must be an object.`);
      continue;
    }
    const source = sourceParts(readString(binding.source));
    if (!source) {
      issues.push(`Binding source for “${className}” is invalid.`);
      continue;
    }
    const loaded = await loadColumns(source);
    if (!loaded?.columns.length) continue;
    const { connectionName } = loaded;
    const byName = new Map(
      loaded.columns.map((column) => [column.name.toLowerCase(), column]),
    );
    const mapped = new Set<string>();
    const mappings = asStringMap(binding.mappings) ?? {};
    for (const [property, rawColumn] of Object.entries(mappings)) {
      const columnName = readString(rawColumn);
      if (!columnName) {
        continue;
      }
      mapped.add(columnName.toLowerCase());
      const column = byName.get(columnName.toLowerCase());
      if (!column) {
        issues.push(
          `Binding column “${columnName}” does not exist on ${connectionName}.${source.name}.`,
        );
        continue;
      }
      const datatype = mappedPropertyType(classes, className, property);
      if (!datatype) {
        issues.push(`Binding property “${className}.${property}” does not exist or has no type.`);
        continue;
      }
      const propertyFamily = typeFamily(datatype);
      const columnFamily = typeFamily(column.type);
      if (propertyFamily && columnFamily && propertyFamily !== columnFamily) {
        issues.push(
          `Binding column “${column.name}” (${column.type}) does not match property ${className}.${property} (${datatype}).`,
        );
      }
    }
    const keys = asStringMap(binding.keys);
    for (const key of stringList(keys?.primary)) {
      if (mapped.has(key.toLowerCase()) || byName.has(key.toLowerCase())) {
        continue;
      }
      issues.push(
        `Binding column “${key}” does not exist on ${connectionName}.${source.name}.`,
      );
    }
  }

  for (const [name, rawBinding] of Object.entries(relationshipBindings)) {
    const binding = asStringMap(rawBinding);
    const from = asStringMap(binding?.source);
    const to = asStringMap(binding?.target);
    const sourceRef = readString(from?.datasource);
    const targetRef = readString(to?.datasource);
    const sourceTable = sourceParts(sourceRef);
    const targetTable = sourceParts(targetRef);
    const definition = Object.hasOwn(relationships, name) ? asStringMap(relationships[name]) : null;
    const hasBridge = binding != null && Object.hasOwn(binding, 'bridge');
    const sourceClass = readString(from?.class);
    const targetClass = readString(to?.class);
    const endpointsMatch = matchesRelationship(definition, sourceClass, targetClass);
    // Older generated bindings reference a datasource alias on both endpoints.
    if (!hasBridge && definition && (!sourceClass || !targetClass || endpointsMatch) &&
      !sourceTable && !targetTable && datasources &&
      Object.hasOwn(datasources, sourceRef) && Object.hasOwn(datasources, targetRef)) continue;
    if (!sourceTable || !targetTable || !endpointsMatch) {
      issues.push(`Binding relationship “${name}” has invalid endpoints.`);
      continue;
    }
    const sourceKeys = endpointNames(from?.keys).filter(Boolean);
    const targetKeys = endpointNames(to?.keys).filter(Boolean);
    const fromJoin = endpointNames(from?.joinOn).filter(Boolean);
    const toJoin = endpointNames(to?.joinOn).filter(Boolean);
    const left = fromJoin.length ? fromJoin : sourceKeys;
    const right = toJoin.length ? toJoin : targetKeys;
    const invalidJoin = `Binding relationship “${name}” has invalid join columns.`;
    if (!validKeyList(sourceKeys) || !validKeyList(targetKeys) ||
      !validKeyList(left) || !validKeyList(right) || (!hasBridge && left.length !== right.length)) {
      issues.push(invalidJoin);
      continue;
    }
    const source = await loadColumns(sourceTable);
    const target = await loadColumns(targetTable);
    if (!source || !target) continue;
    // B36: a non-empty value map marks an endpoint whose keys name the OPPOSITE
    // resource's column; its own datasource is only a structural placeholder.
    const fromValueMap = asStringMap(from?.fromValueMap);
    const toValueMap = asStringMap(to?.toValueMap);
    const sourceColumns = fromValueMap && Object.keys(fromValueMap).length > 0 ? target.columns : source.columns;
    const targetColumns = toValueMap && Object.keys(toValueMap).length > 0 ? source.columns : target.columns;
    if (sourceKeys.some((key) => !findColumn(sourceColumns, key)) ||
      targetKeys.some((key) => !findColumn(targetColumns, key))) {
      issues.push(invalidJoin);
      continue;
    }
    if (!hasBridge) {
      if (!validJoin(sourceColumns, left, targetColumns, right)) issues.push(invalidJoin);
      continue;
    }

    const bridge = asStringMap(binding?.bridge);
    const bridgeRef = readString(bridge?.datasource);
    const bridgeTable = sourceParts(bridgeRef);
    if (!bridgeTable) {
      issues.push(`Binding relationship “${name}” has an invalid bridge datasource.`);
      continue;
    }
    const bridgeColumns = await loadColumns(bridgeTable);
    if (!bridgeColumns) {
      issues.push(`Binding relationship “${name}” bridge datasource “${bridgeRef}” could not be resolved.`);
      continue;
    }
    const segments = [
      { side: 'source', resource: source, ref: sourceRef, endpoint: left, bridge: endpointNames(bridge?.sourceJoinOn) },
      { side: 'target', resource: target, ref: targetRef, endpoint: right, bridge: endpointNames(bridge?.targetJoinOn) },
    ];
    for (const segment of segments) {
      if (!validJoin(segment.resource.columns, segment.endpoint, bridgeColumns.columns, segment.bridge)) {
        issues.push(`Binding relationship “${name}” has invalid ${segment.side} bridge join columns: ${segment.ref} (${segment.endpoint.join(', ')}) ↔ ${bridgeRef} (${segment.bridge.join(', ')}).`);
      }
    }
  }

  return [...new Set(issues)];
}

/**
 * AOL v0.9 B28–B33 validation for `relationshipBindings.<rel>.props`.
 *
 * This intentionally sits beside the legacy string validator: callers that have
 * not moved to structured validation retain their existing error contract, while
 * the editor can distinguish hard errors from the B31/B32 warnings.
 */
export async function collectRelationshipPropertyIssues(
  bindingContent: string,
  ontologyContent: string,
  lookup: (connectionName: string, tableName: string) => Promise<ColumnLookup>,
): Promise<BindingValidationIssue[]> {
  let bindingValue: unknown;
  try {
    bindingValue = yaml.load(bindingContent);
  } catch {
    return [];
  }
  const root = asStringMap(bindingValue);
  const datasources = asStringMap(root?.datasources) ?? {};
  const bindings = asStringMap(root?.relationshipBindings) ?? {};
  const ontology = ontologyDefinitions(ontologyContent);
  const relationships = asStringMap(ontology.relationships) ?? {};
  const issues: BindingValidationIssue[] = [];

  const columnsFor = async (path: string): Promise<{ columns: LiveColumn[]; kind: SourceKind } | null> => {
    const source = sourceParts(path);
    if (!source) return null;
    const datasource = asStringMap(datasources[source.alias]);
    const connectionName = readString(datasource?.connection) || source.alias;
    const result = source.kind === 'queries'
      ? queryColumns(datasource, source.name)
      : await lookup(connectionName, source.name);
    if ('error' in result) return null;
    return { columns: result.columns, kind: source.kind };
  };

  for (const [name, rawBinding] of Object.entries(bindings)) {
    const binding = asStringMap(rawBinding);
    const props = asStringMap(binding?.props);
    if (!props) continue;
    const relation = asStringMap(relationships[name]);
    const sourcePath = readString(asStringMap(binding?.source)?.datasource);
    const targetPath = readString(asStringMap(binding?.target)?.datasource);
    const bridgePath = readString(asStringMap(binding?.bridge)?.datasource);
    const propsPath = readString(props.datasource);
    const mappings = asStringMap(props.mappings);
    const relationProperties = asStringMap(relation?.properties) ?? {};
    const prefix = `relationshipBindings.${name}.props`;

    if (!propsPath || !mappings || Object.keys(mappings).length === 0 || !sourceParts(propsPath)) {
      issues.push({
        code: 'B28',
        level: 'error',
        path: prefix,
        message: `${prefix} must declare a datasource path and at least one mapping.`,
      });
      continue;
    }
    const topology = bridgePath ? [bridgePath] : [sourcePath, targetPath];
    if (!topology.includes(propsPath)) {
      issues.push({
        code: 'B33',
        level: 'error',
        path: `${prefix}.datasource`,
        message: `${prefix}.datasource must be a relationship topology resource.`,
      });
    }

    const loaded = await columnsFor(propsPath);
    if (!loaded) {
      issues.push({
        code: 'B28',
        level: 'error',
        path: `${prefix}.datasource`,
        message: `${prefix}.datasource could not be resolved.`,
      });
      continue;
    }
    const columns = new Map(loaded.columns.map((column) => [column.name.toLowerCase(), column]));
    const mapped = new Set<string>();
    for (const [propertyName, rawColumn] of Object.entries(mappings)) {
      const columnName = readString(rawColumn);
      const property = asStringMap(relationProperties[propertyName]);
      if (!property || !columnName) {
        issues.push({
          code: 'B29',
          level: 'error',
          path: `${prefix}.mappings.${propertyName}`,
          message: `${prefix}.mappings.${propertyName} must map a declared relationship property.`,
        });
        continue;
      }
      mapped.add(propertyName);
      const column = columns.get(columnName.toLowerCase());
      if (!column) {
        issues.push({
          code: 'B30',
          level: loaded.kind === 'queries' ? 'error' : 'warning',
          path: `${prefix}.mappings.${propertyName}`,
          message: `${prefix}.mappings.${propertyName} references missing column “${columnName}”.`,
        });
        continue;
      }
      const propertyFamily = typeFamily(propertyDatatype(property));
      const columnFamily = typeFamily(column.type);
      if (propertyFamily && columnFamily && propertyFamily !== columnFamily) {
        issues.push({
          code: 'B32',
          level: 'warning',
          path: `${prefix}.mappings.${propertyName}`,
          message: `${prefix}.mappings.${propertyName} type does not match column “${column.name}”.`,
        });
      }
    }
    for (const [propertyName, rawProperty] of Object.entries(relationProperties)) {
      if (asStringMap(rawProperty)?.required === true && !mapped.has(propertyName)) {
        issues.push({
          code: 'B31',
          level: 'warning',
          path: prefix,
          message: `${prefix} does not map required relationship property “${propertyName}”.`,
        });
      }
    }
  }
  return issues;
}
