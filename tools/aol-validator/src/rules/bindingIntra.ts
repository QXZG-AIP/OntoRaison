/**
 * Binding intra-document rules: checks that only need the binding file itself.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/binding_intra.py
 * (B6, B8, B10, B14, B15, B17, B19, B20, B22, B28, B30, B32, B33, B36). B8 and
 * B32 read `ontologyDoc`; every other rule here ignores its second argument
 * exactly like the Python default `ontology_doc=None` path.
 *
 * Model dictionaries are own-key only (the parser builds them with
 * `newDict()`), but lookups below still go through `hasOwn`/`getOwn` so the
 * rules keep Python `in` / `dict.get` semantics even if a caller hands in a
 * plain-object document.
 */

import type { AolDocument } from '../model.js';
import type {
  BindingDocument,
  BridgeDef,
  ColumnDef,
  DatasourceDef,
  PropsDef,
  QueryDef,
  RelationshipBindingDef,
  ResourceDef,
  SourceTargetDef,
} from '../bindingModel.js';
import type { SourceLocation } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register, type BindingRuleFn } from './base.js';

const hasOwnProp = Object.prototype.hasOwnProperty;

/** Python `key in dict` — own keys only, never Object.prototype members. */
function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return hasOwnProp.call(obj, key);
}

/** Python `dict.get(key)` — undefined for absent keys on any container. */
function getOwn<T>(obj: Record<string, T>, key: string): T | undefined {
  return hasOwnProp.call(obj, key) ? obj[key] : undefined;
}

/**
 * Python `str.split(".", 2)` — at most two splits; the remainder (dots
 * included) stays in the third part.
 */
function splitDot2(path: string): string[] {
  const first = path.indexOf('.');
  if (first === -1) return [path];
  const second = path.indexOf('.', first + 1);
  if (second === -1) return [path.slice(0, first), path.slice(first + 1)];
  return [path.slice(0, first), path.slice(first + 1, second), path.slice(second + 1)];
}

/** Python `str` repr for the term strings embedded in list reprs. */
function pyReprStr(value: string): string {
  if (value.includes("'") && !value.includes('"')) {
    return `"${value}"`;
  }
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Python list repr, e.g. `['org_id']` — f-strings of List[str]. */
function pyReprList(items: string[]): string {
  return `[${items.map(pyReprStr).join(', ')}]`;
}

// ── Type compatibility table ──────────────────────────────────────────────────

// Per spec §6.1: AOL datatype → compatible DB column types (broad categories).
const COMPATIBLE_TYPES: Record<string, ReadonlySet<string>> = {
  string: new Set(['string', 'uri', 'enum']),
  integer: new Set(['integer', 'number']),
  number: new Set(['number', 'integer']),
  boolean: new Set(['boolean']),
  date: new Set(['date', 'datetime']),
  datetime: new Set(['datetime', 'date']),
  enum: new Set(['enum', 'string']),
  array: new Set(['array']),
  object: new Set(['object']),
  uri: new Set(['uri', 'string']),
};

/** Python `_COMPATIBLE_TYPES.get(prop_type, set())` default arm. */
const EMPTY_TYPE_SET: ReadonlySet<string> = new Set();

/**
 * Resolve a source dot-path to the columns dict of the target resource
 * (`_find_resource_columns`). Returns an empty dict if the path cannot be
 * resolved or columns are not declared.
 */
function findResourceColumns(
  doc: BindingDocument,
  sourcePath: string,
): Record<string, ColumnDef> {
  const parts = splitDot2(sourcePath);
  if (parts.length !== 3) return {};
  const [dsName, resType, resName] = parts;

  const ds = getOwn(doc.datasources, dsName);
  if (ds === undefined) return {};

  let res: ResourceDef | QueryDef | undefined;
  if (resType === 'tables') {
    res = getOwn(ds.tables, resName);
  } else if (resType === 'views') {
    res = getOwn(ds.views, resName);
  } else if (resType === 'queries') {
    res = getOwn(ds.queries, resName);
  } else {
    return {};
  }

  if (res === undefined) return {};
  return res.columns;
}

// ── B6: Source path resolution ───────────────────────────────────────────────

register(
  'B6',
  'source path must resolve within datasources',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Verify every `source` dot-path points to an existing resource. */
    const findings: Finding[] = [];

    for (const cb of Object.values(bindingDoc.classBindings)) {
      const parts = splitDot2(cb.source);
      if (parts.length !== 3) {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `Invalid source path format '${cb.source}' ` +
            `(expected <datasource>.<type>.<name>).`,
          location: cb.location,
          context: { source: cb.source, class: cb.className },
        });
        continue;
      }

      const [dsName, resType, resName] = parts;
      const ds = getOwn(bindingDoc.datasources, dsName);
      if (ds === undefined) {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `Datasource '${dsName}' not found (referenced by class ` +
            `'${cb.className}' source '${cb.source}').`,
          location: cb.location,
          context: { datasource: dsName, class: cb.className },
        });
        continue;
      }

      if (resType !== 'tables' && resType !== 'views' && resType !== 'queries') {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `Unknown resource type '${resType}' in source '${cb.source}' ` +
            `(must be tables, views, or queries).`,
          location: cb.location,
          context: { source: cb.source, class: cb.className },
        });
        continue;
      }

      if (resType === 'tables' && !hasOwn(ds.tables, resName)) {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `Table '${resName}' not found in datasource '${dsName}' ` +
            `(referenced by class '${cb.className}').`,
          location: cb.location,
          context: { datasource: dsName, table: resName, class: cb.className },
        });
      } else if (resType === 'views' && !hasOwn(ds.views, resName)) {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `View '${resName}' not found in datasource '${dsName}' ` +
            `(referenced by class '${cb.className}').`,
          location: cb.location,
          context: { datasource: dsName, view: resName, class: cb.className },
        });
      } else if (resType === 'queries' && !hasOwn(ds.queries, resName)) {
        findings.push({
          ruleId: 'B6',
          severity: Severity.ERROR,
          message:
            `Query '${resName}' not found in datasource '${dsName}' ` +
            `(referenced by class '${cb.className}').`,
          location: cb.location,
          context: { datasource: dsName, query: resName, class: cb.className },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B8: Type compatibility ───────────────────────────────────────────────────

register(
  'B8',
  'AOL property type vs declared column type compatibility',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /**
     * Check that AOL property types are compatible with declared column types.
     *
     * Only runs when both the ontology property and the resource columns are
     * declared. Produces warnings only.
     */
    const findings: Finding[] = [];

    if (!ontologyDoc) {
      return findings;
    }

    for (const cb of Object.values(bindingDoc.classBindings)) {
      const clsDef = getOwn(ontologyDoc.classes, cb.className);
      if (clsDef === undefined) {
        continue; // B2 handles this
      }

      const columns = findResourceColumns(bindingDoc, cb.source);
      if (Object.keys(columns).length === 0) {
        continue; // No column declarations → skip type check
      }

      for (const [propName, colName] of Object.entries(cb.mappings)) {
        if (colName === null) {
          continue; // Explicit exclusion
        }
        const prop = getOwn(clsDef.properties, propName);
        if (prop === undefined || prop.typeRef === undefined) {
          continue;
        }
        const col = getOwn(columns, colName);
        if (col === undefined || col.type === undefined) {
          continue;
        }

        const propType = prop.typeRef;
        const colType = col.type;
        const compatible = getOwn(COMPATIBLE_TYPES, propType) ?? EMPTY_TYPE_SET;
        if (!compatible.has(colType)) {
          findings.push({
            ruleId: 'B8',
            severity: Severity.WARNING,
            message:
              `AOL property '${propName}' type '${propType}' may be ` +
              `incompatible with column '${colName}' declared type '${colType}'.`,
            location: prop.location ?? cb.location,
            context: {
              class: cb.className,
              property: propName,
              property_type: propType,
              column: colName,
              column_type: colType,
            },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B10: Primary key determination ───────────────────────────────────────────

register(
  'B10',
  'keys.primary cannot be determined after fallback',
  ((bindingDoc: BindingDocument): Finding[] => {
    /**
     * Check that every class binding can determine a primary key.
     *
     * Checks two tiers (class-level → resource-level). The third tier
     * (DB metadata auto-discovery) requires a live connection and is not
     * implemented in the static validator.
     */
    const findings: Finding[] = [];

    for (const cb of Object.values(bindingDoc.classBindings)) {
      // Tier 1: class-level
      if (cb.keys && cb.keys.primary.length > 0) {
        continue;
      }

      // Tier 2: resource-level
      const parts = splitDot2(cb.source);
      if (parts.length === 3) {
        const [dsName, resType, resName] = parts;
        const ds = getOwn(bindingDoc.datasources, dsName);
        if (ds) {
          let res: ResourceDef | QueryDef | undefined;
          if (resType === 'tables') {
            res = getOwn(ds.tables, resName);
          } else if (resType === 'views') {
            res = getOwn(ds.views, resName);
          } else if (resType === 'queries') {
            res = getOwn(ds.queries, resName);
          }

          if (res && res.keys && res.keys.primary.length > 0) {
            continue;
          }
        }
      }

      // Neither tier has keys.primary
      findings.push({
        ruleId: 'B10',
        severity: Severity.ERROR,
        message:
          `Primary key cannot be determined for class '${cb.className}' ` +
          `— neither class-level nor resource-level keys.primary is set. ` +
          `Toolchain will attempt DB metadata auto-discovery at runtime.`,
        location: cb.location,
        context: { class: cb.className, source: cb.source },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── Helper: resolve source path ─────────────────────────────────────────────

type ResourceType = 'tables' | 'views' | 'queries';

/**
 * Resolve a source dot-path to (DatasourceDef, resource_type, resource)
 * (`_resolve_resource`). resource_type is one of 'tables', 'views', 'queries'.
 * Returns (undefined, undefined, undefined) if the path cannot be resolved.
 */
function resolveResource(
  doc: BindingDocument,
  sourcePath: string,
): [DatasourceDef | undefined, ResourceType | undefined, ResourceDef | QueryDef | undefined] {
  const parts = splitDot2(sourcePath);
  if (parts.length !== 3) {
    return [undefined, undefined, undefined];
  }
  const [dsName, resType, resName] = parts;

  const ds = getOwn(doc.datasources, dsName);
  if (ds === undefined) {
    return [undefined, undefined, undefined];
  }

  let res: ResourceDef | QueryDef | undefined;
  if (resType === 'tables') {
    res = ds.tables ? getOwn(ds.tables, resName) : undefined;
  } else if (resType === 'views') {
    res = ds.views ? getOwn(ds.views, resName) : undefined;
  } else if (resType === 'queries') {
    res = ds.queries ? getOwn(ds.queries, resName) : undefined;
  } else {
    return [undefined, undefined, undefined];
  }

  return [ds, resType, res];
}

type RelRole = 'source' | 'target' | 'bridge';

/**
 * Yield (rel_name, role, endpoint, fallback_location) for every
 * relationship endpoint (`rb.source` / `rb.target` / `rb.bridge`)
 * (`_iter_rel_endpoints`).
 */
function* iterRelEndpoints(
  bindingDoc: BindingDocument,
): Generator<[string, RelRole, SourceTargetDef | BridgeDef, SourceLocation | undefined]> {
  const roles: RelRole[] = ['source', 'target', 'bridge'];
  for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
    for (const role of roles) {
      const endpoint = role === 'source' ? rb.source : role === 'target' ? rb.target : rb.bridge;
      if (endpoint !== undefined) {
        yield [relName, role, endpoint, rb.location];
      }
    }
  }
}

/**
 * Yield (rel_name, source, target) for FK pairs (no bridge)
 * (`_iter_rel_source_target`). Bridge mode is excluded — its length checks
 * live in B19/B20.
 */
function* iterRelSourceTarget(
  bindingDoc: BindingDocument,
): Generator<[string, SourceTargetDef, SourceTargetDef]> {
  for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
    if (rb.bridge !== undefined) {
      continue;
    }
    if (rb.source && rb.target) {
      yield [relName, rb.source, rb.target];
    }
  }
}

/** Yield (rel_name, bridge, source, target) for bridge mode (`_iter_rel_bridge`). */
function* iterRelBridge(
  bindingDoc: BindingDocument,
): Generator<[string, BridgeDef, SourceTargetDef | undefined, SourceTargetDef | undefined]> {
  for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
    if (rb.bridge === undefined) {
      continue;
    }
    yield [relName, rb.bridge, rb.source, rb.target];
  }
}

// ── B14: relationship binding datasource path resolution ────────────────────

register(
  'B14',
  'relationship binding datasource path must resolve',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Verify every datasource path in relationshipBindings resolves. */
    const findings: Finding[] = [];

    for (const [relName, role, endpoint, loc] of iterRelEndpoints(bindingDoc)) {
      const [, , res] = resolveResource(bindingDoc, endpoint.datasource);
      if (res !== undefined) {
        continue;
      }
      const side = role;
      findings.push({
        ruleId: 'B14',
        severity: Severity.ERROR,
        message:
          `${side}.datasource '${endpoint.datasource}' in ` +
          `relationship '${relName}' does not resolve to a valid resource.`,
        location: endpoint.location ?? loc,
        context: {
          relationship: relName,
          side: side,
          datasource: endpoint.datasource,
        },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B15: source.keys / target.keys must not be empty ────────────────────────

register(
  'B15',
  'source.keys and target.keys must not be empty',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Check that source.keys and target.keys are non-empty. */
    const findings: Finding[] = [];

    for (const [relName, role, endpoint, loc] of iterRelEndpoints(bindingDoc)) {
      if (role === 'bridge') {
        continue;
      }
      if ((endpoint as SourceTargetDef).keys.length > 0) {
        continue;
      }
      const side = role;
      findings.push({
        ruleId: 'B15',
        severity: Severity.ERROR,
        message:
          `${side}.keys is empty in relationship '${relName}' — ` +
          `at least one key column is required to identify ${role} instances.`,
        location: endpoint.location ?? loc,
        context: { relationship: relName, side: side },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B17: source.joinOn vs target.joinOn length mismatch ─────────────────────

register(
  'B17',
  'source.joinOn and target.joinOn must have same length',
  ((bindingDoc: BindingDocument): Finding[] => {
    /**
     * Check that source.joinOn and target.joinOn arrays have the same length
     * (bridge mode excluded — see B19/B20).
     */
    const findings: Finding[] = [];

    for (const [relName, src, tgt] of iterRelSourceTarget(bindingDoc)) {
      if (src.joinOn.length === 0) {
        continue; // B16 handles this
      }

      const targetJoin = tgt.joinOn.length > 0 ? tgt.joinOn : tgt.keys;
      if (src.joinOn.length !== targetJoin.length) {
        const side = 'source';
        findings.push({
          ruleId: 'B17',
          severity: Severity.ERROR,
          message:
            `${side}.joinOn (${src.joinOn.length} columns) and ` +
            `target.joinOn (${targetJoin.length} columns) must have the same ` +
            `length in relationship '${relName}'.`,
          location: src.location ?? tgt.location,
          context: {
            relationship: relName,
            source_join_on: [...src.joinOn],
            target_join_on: [...targetJoin],
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B19: bridge.sourceJoinOn vs source.keys length mismatch ─────────────────

register(
  'B19',
  'bridge.sourceJoinOn must match source.keys length',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Check that bridge.sourceJoinOn and source.keys have the same length. */
    const findings: Finding[] = [];

    for (const [relName, bridge, src] of iterRelBridge(bindingDoc)) {
      if (src === undefined) {
        continue;
      }
      if (bridge.sourceJoinOn.length !== src.keys.length) {
        const side = 'bridge';
        findings.push({
          ruleId: 'B19',
          severity: Severity.ERROR,
          message:
            `${side}.sourceJoinOn (${bridge.sourceJoinOn.length} ` +
            `columns) and source.keys (${src.keys.length} columns) must ` +
            `have the same length in relationship '${relName}'.`,
          location: bridge.location ?? src.location,
          context: {
            relationship: relName,
            source_join_on: [...bridge.sourceJoinOn],
            source_keys: [...src.keys],
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B20: bridge.targetJoinOn vs target.keys length mismatch ─────────────────

register(
  'B20',
  'bridge.targetJoinOn must match target.keys length',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Check that bridge.targetJoinOn and target.keys have the same length. */
    const findings: Finding[] = [];

    for (const [relName, bridge, , tgt] of iterRelBridge(bindingDoc)) {
      if (tgt === undefined) {
        continue;
      }
      if (bridge.targetJoinOn.length !== tgt.keys.length) {
        const side = 'bridge';
        findings.push({
          ruleId: 'B20',
          severity: Severity.ERROR,
          message:
            `${side}.targetJoinOn (${bridge.targetJoinOn.length} ` +
            `columns) and target.keys (${tgt.keys.length} columns) must ` +
            `have the same length in relationship '${relName}'.`,
          location: bridge.location ?? tgt.location,
          context: {
            relationship: relName,
            target_join_on: [...bridge.targetJoinOn],
            target_keys: [...tgt.keys],
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B22: Column existence check (warning / error for named queries) ──────────

register(
  'B22',
  'join/key columns should exist in declared resource columns',
  ((bindingDoc: BindingDocument): Finding[] => {
    /**
     * Check that joinOn/keys columns are declared in the referenced resource.
     *
     * Severity depends on the resource kind:
     * - `queries`: `columns` is the authoritative projection of the inlined
     *   subquery — a missing joinOn/key column makes the relationship JOIN
     *   fail at runtime (ClickHouse UNKNOWN_IDENTIFIER), so it is an ERROR.
     * - `tables`/`views`: `columns` is optional metadata, so a missing
     *   joinOn column stays a WARNING; keys are real table columns and are
     *   not checked.
     *
     * Only checks when resource columns are declared (similar to B8).
     */
    const findings: Finding[] = [];

    // A value-map endpoint's `keys` names the mapped column in the OPPOSITE
    // resource; its own datasource is a structural placeholder. The mapped
    // column is validated on the opposite endpoint as its joinOn.
    const valueMapRoles = new Set<string>();
    for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      if (rb.target?.toValueMap && Object.keys(rb.target.toValueMap).length > 0) {
        valueMapRoles.add(`${relName}\0target`);
      }
      if (rb.source?.fromValueMap && Object.keys(rb.source.fromValueMap).length > 0) {
        valueMapRoles.add(`${relName}\0source`);
      }
    }

    for (const [relName, role, endpoint, loc] of iterRelEndpoints(bindingDoc)) {
      if (valueMapRoles.has(`${relName}\0${role}`)) {
        continue;
      }
      const [, resType, res] = resolveResource(bindingDoc, endpoint.datasource);
      if (!res || Object.keys(res.columns).length === 0) {
        continue;
      }

      let joinCols: string[];
      let keyCols: string[];
      if (role === 'bridge') {
        const bridge = endpoint as BridgeDef;
        joinCols = [...bridge.sourceJoinOn, ...bridge.targetJoinOn];
        keyCols = [];
      } else {
        const st = endpoint as SourceTargetDef;
        if (role === 'source') {
          joinCols = [...st.joinOn];
          keyCols = [...st.keys];
        } else {
          // target
          joinCols = st.joinOn.length > 0 ? [...st.joinOn] : [...st.keys];
          keyCols = [...st.keys];
        }
      }

      let needed: string[];
      let severity: Severity;
      let hint: string;
      if (resType === 'queries') {
        // dict.fromkeys order-preserving dedupe (Python) → Set insertion order.
        needed = [...new Set([...joinCols, ...keyCols])];
        severity = Severity.ERROR;
        hint = 'projected by';
      } else {
        needed = joinCols;
        severity = Severity.WARNING;
        hint = 'declared in';
      }

      const missing = needed.filter((c) => !hasOwn(res.columns, c));
      if (missing.length === 0) {
        continue;
      }

      const side = role;
      findings.push({
        ruleId: 'B22',
        severity,
        message:
          resType === 'queries'
            ? `Column(s) ${pyReprList(missing)} in ${side} of relationship ` +
              `'${relName}' are not ${hint} resource ` +
              `'${endpoint.datasource}' columns — add them to the ` +
              `query's SELECT and columns.`
            : `Column(s) ${pyReprList(missing)} in ${side} of relationship ` +
              `'${relName}' are not declared in resource ` +
              `'${endpoint.datasource}' columns.`,
        location: endpoint.location ?? loc,
        context: {
          relationship: relName,
          side: side,
          columns: [...missing],
          datasource: endpoint.datasource,
          resource_type: resType,
        },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── Edge-property (props) helpers ────────────────────────────────────────────

/** Yield (rel_name, rb, props) for every relationship binding with props (`_iter_rel_props`). */
function* iterRelProps(
  bindingDoc: BindingDocument,
): Generator<[string, RelationshipBindingDef, PropsDef]> {
  for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
    if (rb.props !== undefined) {
      yield [relName, rb, rb.props];
    }
  }
}

/**
 * Datasource paths already present in the relationship's topology JOIN
 * (`_topology_datasources`): the bridge table (M2M), else the source and/or
 * target resources.
 */
function topologyDatasources(rb: RelationshipBindingDef): string[] {
  if (rb.bridge !== undefined) {
    return [rb.bridge.datasource];
  }
  const paths = new Set<string>();
  if (rb.source !== undefined && rb.source.datasource) {
    paths.add(rb.source.datasource);
  }
  if (rb.target !== undefined && rb.target.datasource) {
    paths.add(rb.target.datasource);
  }
  return [...paths];
}

// ── B28: props.datasource path resolution ───────────────────────────────────

register(
  'B28',
  'props.datasource path must resolve',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** Verify props.datasource resolves inside datasources (mirrors B14). */
    const findings: Finding[] = [];

    for (const [relName, rb, props] of iterRelProps(bindingDoc)) {
      const [, , res] = resolveResource(bindingDoc, props.datasource);
      if (res !== undefined) {
        continue;
      }
      findings.push({
        ruleId: 'B28',
        severity: Severity.ERROR,
        message: `props.datasource '${props.datasource}' in relationship ` +
          `'${relName}' does not resolve to a valid resource.`,
        location: props.location ?? rb.location,
        context: { relationship: relName, datasource: props.datasource },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B30: props mapping columns exist in the props resource ──────────────────

register(
  'B30',
  'props mapping columns should exist in the props resource',
  ((bindingDoc: BindingDocument): Finding[] => {
    /**
     * Severity split mirrors B22: queries are authoritative projections
     * (missing column breaks the outer SELECT -> ERROR); tables/views carry
     * optional metadata (-> WARNING). Skipped when columns are undeclared.
     */
    const findings: Finding[] = [];

    for (const [relName, rb, props] of iterRelProps(bindingDoc)) {
      const [, resType, res] = resolveResource(bindingDoc, props.datasource);
      if (!res || Object.keys(res.columns).length === 0) {
        continue;
      }
      const missing = Object.values(props.mappings).filter((c) => !hasOwn(res.columns, c));
      if (missing.length === 0) {
        continue;
      }
      let severity: Severity;
      let hint: string;
      if (resType === 'queries') {
        severity = Severity.ERROR;
        hint = 'projected by';
      } else {
        severity = Severity.WARNING;
        hint = 'declared in';
      }
      findings.push({
        ruleId: 'B30',
        severity,
        message: `props column(s) ${pyReprList(missing)} of relationship ` +
          `'${relName}' are not ${hint} resource ` +
          `'${props.datasource}' columns.`,
        location: props.location ?? rb.location,
        context: {
          relationship: relName,
          columns: [...missing],
          datasource: props.datasource,
          resource_type: resType,
        },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B32: edge-property type vs declared column type ─────────────────────────

register(
  'B32',
  'edge property type vs declared column type compatibility',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Mirrors B8 for relationship-level properties (edge properties). */
    const findings: Finding[] = [];

    if (!ontologyDoc) {
      return findings;
    }

    for (const [relName, rb, props] of iterRelProps(bindingDoc)) {
      const relDef = getOwn(ontologyDoc.relationships, relName);
      if (relDef === undefined) {
        continue; // B11 handles this
      }
      const edgeProps = relDef.properties;

      const columns = findResourceColumns(bindingDoc, props.datasource);
      if (Object.keys(columns).length === 0) {
        continue;
      }

      for (const [propName, colName] of Object.entries(props.mappings)) {
        const pc = getOwn(edgeProps, propName);
        if (pc === undefined || pc.typeRef === undefined) {
          continue; // B29 handles unknown names
        }
        const col = getOwn(columns, colName);
        if (col === undefined || col.type === undefined) {
          continue;
        }
        const compatible = getOwn(COMPATIBLE_TYPES, pc.typeRef) ?? EMPTY_TYPE_SET;
        if (!compatible.has(col.type)) {
          findings.push({
            ruleId: 'B32',
            severity: Severity.WARNING,
            message: `Edge property '${relName}.${propName}' type ` +
              `'${pc.typeRef}' may be incompatible with column ` +
              `'${colName}' declared type '${col.type}'.`,
            location: pc.location ?? props.location ?? rb.location,
            context: {
              relationship: relName,
              property: propName,
              property_type: pc.typeRef,
              column: colName,
              column_type: col.type,
            },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B33: props.datasource must be a topology resource ───────────────────────

register(
  'B33',
  'props.datasource must equal one of the topology resources',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** A-type props ride the topology JOIN: the datasource must be the bridge
     * table (M2M) or the source/target resource (FK modes). Independent edge
     * tables (B-type, joinOn syntax) are deferred. */
    const findings: Finding[] = [];

    for (const [relName, rb, props] of iterRelProps(bindingDoc)) {
      const allowed = topologyDatasources(rb);
      if (allowed.includes(props.datasource)) {
        continue;
      }
      const sorted = [...allowed].sort();
      findings.push({
        ruleId: 'B33',
        severity: Severity.ERROR,
        message: `props.datasource '${props.datasource}' of relationship ` +
          `'${relName}' must equal one of the topology resources ` +
          `${pyReprList(sorted)} (independent edge tables are not supported yet).`,
        location: props.location ?? rb.location,
        context: {
          relationship: relName,
          datasource: props.datasource,
          allowed: sorted,
        },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B36: value-map endpoint structural constraints ───────────────────────

register(
  'B36',
  'value-map endpoint keys must be single column equal to opposite joinOn',
  ((bindingDoc: BindingDocument): Finding[] => {
    /** A value-map endpoint resolves source column values to individuals, not
     * via JOIN. Its `keys` must be a single column equal to the opposite end's
     * `joinOn`, and it must not declare its own `joinOn`. */
    const findings: Finding[] = [];
    const nonempty = (vm: Record<string, string> | undefined): boolean =>
      vm !== undefined && Object.keys(vm).length > 0;

    // Bridge bindings are skipped by iterRelSourceTarget; reject
    // bridge + value map explicitly because the runtime silently ignores the
    // bridge for value-map endpoints.
    for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      if (rb.bridge === undefined) {
        continue;
      }
      const hasVm = [rb.source, rb.target].some(
        (end) => end !== undefined && (nonempty(end.toValueMap) || nonempty(end.fromValueMap)),
      );
      if (hasVm) {
        findings.push({
          ruleId: 'B36',
          severity: Severity.ERROR,
          message: `Relationship '${relName}' combines bridge with a value-map endpoint; value maps are only supported in FK mode.`,
          location: rb.location,
          context: { relationship: relName },
        });
      }
    }

    for (const [relName, src, tgt] of iterRelSourceTarget(bindingDoc)) {
      if (nonempty(src.fromValueMap) && nonempty(tgt.toValueMap)) {
        findings.push({
          ruleId: 'B36',
          severity: Severity.ERROR,
          message: `Relationship '${relName}' declares both source.fromValueMap and target.toValueMap; at most one value-map side is allowed.`,
          location: src.location ?? tgt.location,
          context: { relationship: relName },
        });
      }
      for (const [role, end, opposite] of [
        ['target', tgt, src],
        ['source', src, tgt],
      ] as const) {
        const vm = role === 'target' ? end.toValueMap : end.fromValueMap;
        if (!nonempty(vm)) {
          continue;
        }
        const oppJoin = [...opposite.joinOn];
        const problems: string[] = [];
        if (end.joinOn.length > 0) {
          problems.push('must not declare joinOn');
        }
        if (end.keys.length !== 1) {
          problems.push('keys must be a single column');
        } else if (end.keys.length !== oppJoin.length || end.keys.some((k, i) => k !== oppJoin[i])) {
          problems.push(`keys ${pyReprList(end.keys)} must equal opposite joinOn ${pyReprList(oppJoin)}`);
        }
        if (problems.length > 0) {
          findings.push({
            ruleId: 'B36',
            severity: Severity.ERROR,
            message:
              `Value-map ${role} of relationship '${relName}': ` +
              problems.join('; ') +
              '.',
            location: end.location,
            context: { relationship: relName, side: role, problems },
          });
        }
      }
    }
    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);
