import type { LocatedIssue } from './diagnostics/types';
import { localizeMetricIssueText } from './metric/validate';

type Localize = (key: string, options?: Record<string, string | number>) => string;

/** Common AJV English wording → i18n keys (browser schema validator). */
const AJV_MESSAGE_KEYS: Record<string, string> = {
  'must be equal to one of the allowed values': 'com_ui_ontology_issue_schema_enum',
  'must be object': 'com_ui_ontology_issue_schema_object',
  'must be string': 'com_ui_ontology_issue_schema_string',
  'must be array': 'com_ui_ontology_issue_schema_array',
  'must be number': 'com_ui_ontology_issue_schema_number',
  'must be integer': 'com_ui_ontology_issue_schema_integer',
  'must be boolean': 'com_ui_ontology_issue_schema_boolean',
  'must be null': 'com_ui_ontology_issue_schema_null',
  'must NOT be valid': 'com_ui_ontology_issue_schema_not',
  'must match "then" schema': 'com_ui_ontology_issue_schema_then',
  'must match a schema in anyOf': 'com_ui_ontology_issue_schema_any_of',
  'must match exactly one schema in oneOf': 'com_ui_ontology_issue_schema_one_of',
  'must match "else" schema': 'com_ui_ontology_issue_schema_else',
};

function localizeAjvMessage(localize: Localize, text: string): string | null {
  const direct = AJV_MESSAGE_KEYS[text];
  if (direct) {
    return localize(direct);
  }
  let match = /^must have required property '(.+)'$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_required_prop', { property: match[1] });
  }
  match = /^must NOT have additional properties$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_additional');
  }
  match = /^must NOT have fewer than (\d+) items$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_min_items', { count: match[1] });
  }
  match = /^must NOT have more than (\d+) items$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_max_items', { count: match[1] });
  }
  match = /^must match pattern "(.+)"$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_pattern', { pattern: match[1] });
  }
  match = /^must be >= (.+)$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_minimum', { value: match[1] });
  }
  match = /^must be <= (.+)$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_schema_maximum', { value: match[1] });
  }
  return null;
}

const SCHEMA_PATH_LABEL_KEYS: Record<string, string> = {
  classes: 'com_ui_ontology_entity_class',
  relationships: 'com_ui_ontology_entity_relationship',
  metrics: 'com_ui_ontology_entity_metric',
  standards: 'com_ui_ontology_entity_standard',
  individuals: 'com_ui_ontology_entity_individual',
};

type SchemaPathTarget = { label: string; name: string; isOntology: boolean };

/** Map an AJV instance path such as `classes.Order.properties.code` to UI labels. */
function schemaPathTarget(localize: Localize, path: string): SchemaPathTarget | null {
  const parts = path.split('.').filter(Boolean);
  const section = parts[0] ?? '';
  if (section === 'ontology') {
    return { label: localize('com_ui_ontology_entity_ontology'), name: '', isOntology: true };
  }
  const labelKey = SCHEMA_PATH_LABEL_KEYS[section];
  if (!labelKey) {
    return null;
  }
  const name = parts[1] ?? '';
  if (section === 'classes' && parts[2] === 'properties' && parts[3]) {
    return {
      label: localize('com_ui_ontology_entity_property'),
      name: name ? `${name}.${parts[3]}` : parts[3],
      isOntology: false,
    };
  }
  if (section === 'classes' && parts[2] === 'functions' && parts[3]) {
    return {
      label: localize('com_ui_ontology_entity_function'),
      name: name ? `${name}.${parts[3]}` : parts[3],
      isOntology: false,
    };
  }
  return { label: localize(labelKey), name, isOntology: false };
}

/**
 * The REST layer prefixes schema findings with their AJV path
 * (`classes: must match pattern …`). Strip that prefix so the same friendly
 * wording used by the in-browser validator applies, and name the section.
 */
function localizePrefixedSchemaIssue(localize: Localize, text: string): string | null {
  const match = /^([A-Za-z_][A-Za-z0-9_.\[\]-]*):\s*(must .+)$/.exec(text);
  if (!match) {
    return null;
  }
  const target = schemaPathTarget(localize, match[1]);
  if (!target) {
    return null;
  }
  const raw = match[2];
  let detail: string | null;
  if (raw.startsWith('must match pattern')) {
    detail = localize(
      target.isOntology
        ? 'com_ui_ontology_module_name_invalid'
        : 'com_ui_ontology_identifier_invalid',
    );
  } else {
    detail = localizeAjvMessage(localize, raw);
  }
  if (!detail) {
    return null;
  }
  if (!target.name) {
    return localize('com_ui_ontology_issue_with_label', { label: target.label, detail });
  }
  return localize('com_ui_ontology_issue_with_target', {
    label: target.label,
    name: target.name,
    detail,
  });
}

const TARGET_LABEL_KEYS: Record<LocatedIssue['targetKind'], string | null> = {
  ontology: null,
  class: 'com_ui_ontology_entity_class',
  property: 'com_ui_ontology_entity_property',
  function: 'com_ui_ontology_entity_function',
  relationship: 'com_ui_ontology_entity_relationship',
  metric: 'com_ui_ontology_entity_metric',
  standard: 'com_ui_ontology_entity_standard',
  individual: 'com_ui_ontology_entity_individual',
  binding: null,
};

export function diagnosticPath(parts: readonly string[]): string {
  return parts.map((part, index) => {
    if (/^\d+$/.test(part)) return `[${part}]`;
    if (/^[A-Za-z_][\w-]*$/.test(part)) return index ? `.${part}` : part;
    return `[${JSON.stringify(part)}]`;
  }).join('');
}

function formatDiagnostic(localize: Localize, issue: LocatedIssue): string {
  const diagnostic = issue.diagnostic;
  const params = diagnostic?.params ?? {};
  const context = issue.context ?? {};
  const prefix = 'com_ui_ontology_diagnostic_';
  const text = (key: string, args?: Record<string, string | number>) => localize(`${prefix}${key}`, args);
  const value = (item: unknown): string =>
    typeof item === 'string' ? item : JSON.stringify(item) ?? '';
  const types = (item: unknown) => (Array.isArray(item) ? item : [item])
    .map((type) => text(`type_${value(type ?? 'unknown')}`)).join(' / ');
  let path = diagnosticPath(diagnostic?.path ?? []);
  let detail = '';
  switch (diagnostic?.keyword) {
    case 'enum':
    case 'const':
      detail = text('choices', {
        actual: value(Object.hasOwn(params, 'actual') ? params.actual : params.actualType),
        values: (Array.isArray(params.allowedValues) ? params.allowedValues : [params.allowedValue]).map(value).join(', '),
      });
      break;
    case 'type':
      detail = text('type', {
        expected: types(params.type),
        actual: types(params.actualType),
      });
      break;
    case 'required': detail = text('required'); break;
    case 'additionalProperties': detail = text('extra'); break;
    case 'propertyNames':
    case 'not': detail = text('name'); break;
    case 'pattern':
      detail = text('pattern', { pattern: value(params.pattern) });
      break;
    case 'uniqueItems':
      detail = text('duplicate_items', { first: value(params.i), second: value(params.j) });
      break;
    case 'minItems':
    case 'maxItems':
    case 'minProperties':
    case 'maxProperties':
    case 'minLength':
    case 'maxLength':
    case 'minimum':
    case 'maximum':
      detail = text(diagnostic.keyword, { limit: value(params.limit) });
      break;
    case 'DUPLICATE_KEY': detail = text('duplicate_key'); break;
    case 'DOCUMENT_ROOT': detail = text('root'); break;
  }
  if (!detail && issue.ruleId === 'PARSE') detail = text('yaml');
  if (!detail && issue.ruleId !== 'SCHEMA') {
    const ref = typeof context.ref === 'string' ? context.ref : null;
    const field = typeof context.field === 'string' ? context.field : context.endpoint;
    if (!path && typeof field === 'string' && issue.targetName) {
      const section =
        issue.targetKind === 'metric'
          ? 'metrics'
          : issue.targetKind === 'individual'
            ? 'individuals'
            : issue.targetKind === 'standard'
              ? 'standards'
              : 'relationships';
      path = diagnosticPath([section, issue.targetName, field]);
    }
    if (ref && issue.ruleId && /^(R9|R30|R53|R54|R55|R58)$/.test(issue.ruleId)) {
      detail = text('reference', { ref });
    }
    const setPath = (...parts: unknown[]) => {
      if (!path) path = diagnosticPath(parts.filter((part): part is string => typeof part === 'string'));
    };
    const klass = context.class_name ?? context.class;
    const rel = context.relationship;
    const prop = context.property;
    switch (issue.ruleId) {
      case 'R6':
        setPath(context.section, context.name);
        detail = text('name');
        break;
      case 'R10':
        setPath(context.name);
        detail = text('duplicate_name', { sections: (context.sections as string[] | undefined)?.join(', ') ?? '' });
        break;
      case 'R11':
      case 'R12':
      case 'R13':
        setPath('imports', context.index == null ? undefined : value(context.index));
        detail = text('import_name', { name: value(context.alias ?? context.module) });
        break;
      case 'R18':
      case 'R19':
      case 'R20': {
        const [min, max] = issue.ruleId === 'R18' ? ['min', 'max']
          : issue.ruleId === 'R19' ? ['minLength', 'maxLength'] : ['minCount', 'maxCount'];
        detail = text('range', { min, max, low: value(context[min]), high: value(context[max]) });
        break;
      }
      case 'R21':
      case 'R22':
        if (!path && typeof context.path === 'string') path = context.path;
        detail = text(issue.ruleId === 'R21' ? 'enum_values' : 'array_items');
        break;
      case 'R43':
        detail = text(issue.severity === 'warning' ? 'redundant_count' : 'required_count', { count: value(context.minCount) });
        break;
      case 'R55':
        if (Array.isArray(context.cycle)) {
          setPath('metrics', context.metric, 'derivedFrom');
          detail = text('cycle', { cycle: context.cycle.join(' → ') });
        }
        break;
      case 'R56': {
        const time = context.field === 'timeDimensions';
        path = diagnosticPath(
          ['metrics', context.metric, time ? 'timeDimensions' : 'dimensions'].filter(
            (part): part is string => typeof part === 'string',
          ),
        );
        detail = text(time ? 'metric_time_scope' : 'metric_scope', { ref: value(ref) });
        break;
      }
      case 'R61':
        path = diagnosticPath(
          ['metrics', context.metric, 'timeDimensions'].filter(
            (part): part is string => typeof part === 'string',
          ),
        );
        detail = text('time_dimension_reference', { ref: value(ref) });
        break;
      case 'R62':
        path = diagnosticPath(
          ['metrics', context.metric, 'dimensions'].filter(
            (part): part is string => typeof part === 'string',
          ),
        );
        detail = text('time_dimension_separation', { ref: value(ref) });
        break;
      case 'R57':
        setPath('metrics', context.metric, 'facts');
        detail = text('metric_facts', { missing: Array.isArray(context.missing) ? context.missing.join(', ') : value(context.missing) });
        break;
      case 'R59':
        setPath('individuals', context.individual, 'type');
        detail = text('reference', { ref: value(ref) });
        break;
      case 'R60':
        setPath('individuals', context.individual, 'properties', context.property);
        detail = typeof context.reason === 'string'
          ? text('individual_value', { reason: context.reason })
          : text('fallback', { rule: issue.ruleId });
        break;
      case 'B1':
        setPath('boundOntology');
        detail = context.bound_ontology ? text('reference', { ref: value(context.bound_ontology) }) : text('required');
        break;
      case 'B27':
        setPath('boundOntologyVersion');
        if (!context.declared_version) {
          detail = text('required');
        } else if (context.actual_version || context.found_versions) {
          detail = text('choices', {
            actual: value(context.declared_version),
            values: value(context.actual_version ?? context.found_versions),
          });
        } else {
          detail = text('binding_version', { version: value(context.declared_version) });
        }
        break;
      case 'B2':
      case 'B11':
        setPath(klass ? 'classBindings' : 'relationshipBindings', klass ?? rel);
        detail = text('reference', { ref: value(klass ?? rel) });
        break;
      case 'B4':
      case 'B7':
      case 'B29':
      case 'B31':
        setPath(klass ? 'classBindings' : 'relationshipBindings', klass ?? rel, ...(klass ? ['mappings'] : ['props', 'mappings']), prop);
        detail = issue.ruleId === 'B7' || issue.ruleId === 'B31'
          ? text('mapping_required', { name: value(prop) }) : text('reference', { ref: value(prop) });
        break;
      case 'B6':
        setPath('classBindings', klass, 'source');
        detail = text('binding_source', { source: value(context.source ?? context.table ?? context.view ?? context.query ?? context.datasource) });
        break;
      case 'B10':
        setPath('classBindings', klass, 'keys', 'primary');
        detail = text('binding_primary_key', { source: value(context.source) });
        break;
      case 'B12':
      case 'B13': {
        const side = issue.ruleId === 'B12' ? 'source' : 'target';
        setPath('relationshipBindings', rel, side, 'class');
        detail = text('binding_end', {
          actual: value(context[`${side}_class`]),
          expected: value(context[side === 'source' ? 'relationship_from' : 'relationship_to']),
        });
        break;
      }
      case 'B8':
      case 'B32':
        if (issue.ruleId === 'B8') setPath('classBindings', klass, 'mappings', prop);
        else setPath('relationshipBindings', rel, 'props', 'mappings', prop);
        detail = text('binding_column_type', {
          column: value(context.column), actual: value(context.column_type), expected: value(context.property_type),
        });
        break;
      case 'B14':
      case 'B28':
        setPath('relationshipBindings', rel, issue.ruleId === 'B28' ? 'props' : context.side, 'datasource');
        detail = text('binding_source', { source: value(context.datasource) });
        break;
      case 'B15':
        setPath('relationshipBindings', rel, context.side, 'keys');
        detail = text('minItems', { limit: 1 });
        break;
      case 'B17':
      case 'B19':
      case 'B20':
        setPath('relationshipBindings', rel, context.side);
        detail = text('binding_join');
        break;
      case 'B22':
      case 'B30':
        setPath('relationshipBindings', rel, issue.ruleId === 'B30' ? 'props' : context.side);
        detail = text('binding_columns_missing', {
          columns: Array.isArray(context.columns) ? context.columns.join(', ') : value(context.columns),
          source: value(context.datasource),
        });
        break;
      case 'B33':
        setPath('relationshipBindings', rel, 'props', 'datasource');
        detail = text('choices', {
          actual: value(context.datasource),
          values: Array.isArray(context.allowed) ? context.allowed.join(', ') : value(context.allowed),
        });
        break;
      case 'B34':
        setPath('relationshipBindings', rel, context.side, context.side === 'source' ? 'fromValueMap' : 'toValueMap');
        detail = text('reference', { ref: value(context.individual) });
        break;
      case 'B36':
        setPath('relationshipBindings', rel, context.side);
        detail = Array.isArray(context.problems)
          ? text('value_map_keys', { problems: context.problems.join('; ') })
          : text('value_map_mode');
        break;
      case 'B37':
        setPath('classBindings', context.class, 'keys', 'primary');
        detail = text('individual_composite_key', {
          individual: value(context.individual),
          keys: Array.isArray(context.primary) ? context.primary.join(', ') : value(context.primary),
        });
        break;
    }
  }
  if (!detail) detail = text('fallback', { rule: issue.ruleId ?? '' });
  if (!path && issue.targetName) {
    path = [issue.ownerClass, issue.targetName].filter(Boolean).join('.');
  }
  if (diagnostic?.line && diagnostic.column) {
    const position = text('position', { line: diagnostic.line, column: diagnostic.column });
    path = path ? `${path} (${position})` : position;
  }
  return path ? `${path}: ${detail}` : detail;
}

/**
 * Localize a structured diagnostics issue for display.
 * Prefer entity-aware copy for schema/AJV findings; otherwise fall back to
 * {@link localizeOntologyIssue}. When `includeTarget` is true (summaries),
 * prefix with the entity label/name so identical messages stay distinguishable.
 */
export function formatLocatedIssue(
  localize: Localize,
  issue: LocatedIssue,
  options?: { includeTarget?: boolean },
): string {
  if (issue.diagnostic || issue.context) return formatDiagnostic(localize, issue);
  const includeTarget = options?.includeTarget ?? false;
  const raw = issue.message.trim();
  const ajv = localizeAjvMessage(localize, raw);
  let detail: string;
  if (
    includeTarget &&
    ajv &&
    issue.targetKind === 'property' &&
    issue.targetName &&
    raw === 'must be equal to one of the allowed values'
  ) {
    // Named copy already identifies the property — skip an extra prefix.
    return localize('com_ui_ontology_issue_schema_enum_property', { name: issue.targetName });
  }
  if (ajv) {
    detail = ajv;
  } else {
    detail = localizeOntologyIssue(localize, raw);
  }

  if (!includeTarget || !issue.targetName || issue.targetKind === 'ontology') {
    return detail;
  }
  const labelKey = TARGET_LABEL_KEYS[issue.targetKind];
  if (!labelKey) {
    return detail;
  }
  // Avoid "Property name: Property name has …" when detail already names the entity.
  if (detail.includes(issue.targetName)) {
    return detail;
  }
  return localize('com_ui_ontology_issue_with_target', {
    label: localize(labelKey),
    name: issue.targetName,
    detail,
  });
}

export function formatLocatedIssues(
  localize: Localize,
  issues: LocatedIssue[],
): string {
  if (issues.length === 0) {
    return '';
  }
  const first = formatLocatedIssue(localize, issues[0], { includeTarget: true });
  if (issues.length === 1) {
    return first;
  }
  return `${first}${localize('com_ui_ontology_issue_more', { count: issues.length - 1 })}`;
}

/** AOL term names: start with a letter/underscore, then letters, digits, underscore or hyphen. */
const ONTOLOGY_IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** AOL module names: like term names but may also contain dots. */
const ONTOLOGY_MODULE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

/**
 * AOL datatype keywords. The schema forbids them as term names
 * (`termName` has `"not": { "$ref": "#/$defs/datatype" }`), so a class, property,
 * relationship, function, metric or standard may not be named `date`, `string`, …
 */
const RESERVED_TERM_NAMES = new Set([
  'string',
  'integer',
  'number',
  'boolean',
  'array',
  'object',
  'date',
  'datetime',
  'uri',
  'enum',
]);

/** Checks that a value is a valid AOL term name (pattern and not a datatype keyword). */
export function isValidOntologyIdentifier(value: string): boolean {
  const trimmed = value.trim();
  return ONTOLOGY_IDENTIFIER_PATTERN.test(trimmed) && !RESERVED_TERM_NAMES.has(trimmed);
}

/** Checks that a value matches the AOL module-name pattern (identifiers that may contain dots). */
export function isValidOntologyModuleName(value: string): boolean {
  return ONTOLOGY_MODULE_NAME_PATTERN.test(value.trim());
}

const FIELD_LABEL_KEYS: Record<string, string> = {
  'Class name': 'com_ui_ontology_field_class_name',
  'Property name': 'com_ui_ontology_field_property_name',
  'Relationship name': 'com_ui_ontology_field_relationship_name',
  'Relationship source': 'com_ui_ontology_field_relationship_source',
  'Relationship target': 'com_ui_ontology_field_relationship_target',
  'Function name': 'com_ui_ontology_field_function_name',
  'Metric name': 'com_ui_ontology_field_metric_name',
  'Standard name': 'com_ui_ontology_field_standard_name',
};

const ENTITY_LABEL_KEYS: Record<string, string> = {
  Class: 'com_ui_ontology_entity_class',
  Property: 'com_ui_ontology_entity_property',
  Relationship: 'com_ui_ontology_entity_relationship',
  Function: 'com_ui_ontology_entity_function',
  Metric: 'com_ui_ontology_entity_metric',
  Standard: 'com_ui_ontology_entity_standard',
};

const SECTION_LABEL_KEYS: Record<string, string> = {
  classes: 'com_ui_ontology_section_classes',
  relationships: 'com_ui_ontology_section_relationships',
};

/**
 * Localizes the English errors thrown by the ontology model when a save/apply
 * fails, so the UI never falls back to raw English copy.
 */
export function localizeOntologyMutationError(localize: Localize, error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return message
    ? localizeOntologyIssue(localize, message)
    : localize('com_ui_ontology_graph_change_error');
}

/**
 * Maps English ontology validation / API messages to localized UI copy.
 * Backend and parse helpers still emit English; the editor localizes at display time.
 */
export function localizeOntologyIssue(localize: Localize, issue: string): string {
  const text = issue.trim();
  if (text === 'The relationships section must map relationship names to definitions.') {
    return localize('com_ui_ontology_relationship_section_map');
  }
  if (text === 'Existing binding points to a different table or datasource.') {
    return localize('com_ui_import_existing_source');
  }
  if (text === 'The existing binding changed. Reopen the replacement preview.') {
    return localize('com_ui_ontology_binding_replace_stale');
  }
  if (text === 'The binding changed after this edit.') {
    return localize('com_ui_ontology_binding_history_conflict');
  }
  const legacyRelationship = /^Specify the table and keys for relationship “(.+)” before changing the bound table\.$/.exec(text);
  if (legacyRelationship) {
    return localize('com_ui_ontology_binding_replace_legacy_relationship', { name: legacyRelationship[1] });
  }
  if (text === 'The selected mapping or primary key is not on the new table.') {
    return localize('com_ui_ontology_binding_replace_invalid_column');
  }
  const invalidReference = /^Binding (?:class|source for|property) “(.+)” (?:does not exist(?: or has no type)?|must be an object|is invalid)\.$/.exec(text);
  if (invalidReference) {
    return localize('com_ui_import_invalid_reference', { reference: invalidReference[1] });
  }
  if (text.includes('\n')) {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => localizeOntologyIssue(localize, line))
      .join('；');
  }

  const prefixedSchema = localizePrefixedSchemaIssue(localize, text);
  if (prefixedSchema) {
    return prefixedSchema;
  }

  if (text === 'ontology is required.') {
    return localize('com_ui_ontology_issue_ontology_required');
  }
  if (text === 'version is required.') {
    return localize('com_ui_ontology_issue_version_required');
  }
  if (text === 'displayName is required.') {
    return localize('com_ui_ontology_issue_display_name_required');
  }
  if (text === 'The YAML root must be an object.') {
    return localize('com_ui_ontology_issue_root_object');
  }
  if (text === 'Ontology content exceeds the 2 MiB limit.') {
    return localize('com_ui_ontology_issue_too_large');
  }
  if (text === 'Binding content is required.') {
    return localize('com_ui_ontology_binding_issue_content_required');
  }
  if (text === 'binding is required.') {
    return localize('com_ui_ontology_binding_issue_key_required');
  }
  if (text === 'boundOntology is required.') {
    return localize('com_ui_ontology_binding_issue_ontology_required');
  }
  if (text === 'Binding content exceeds the 1 MiB limit.') {
    return localize('com_ui_ontology_binding_issue_too_large');
  }
  if (text === 'Binding not found.') {
    return localize('com_ui_ontology_binding_issue_not_found');
  }
  if (text === 'Binding has been modified by another user.') {
    return localize('com_ui_ontology_revision_conflict');
  }
  if (text === 'expectedRevision must be a positive integer.') {
    return localize('com_ui_ontology_binding_issue_revision');
  }

  let match = /^Class “(.+)” is referenced but not defined\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_class_undefined', { name: match[1] });
  }
  match = /^Class “(.+)” needs displayName\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_class_display_name', { name: match[1] });
  }
  match = /^Class “(.+)” references undefined subclassOf “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_subclass_undefined', {
      name: match[1],
      parent: match[2],
    });
  }
  match = /^Property “(.+)” has unknown type “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_property_type', {
      name: match[1],
      type: match[2],
    });
  }
  match = /^Enum property “(.+)” needs values\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_enum_values', { name: match[1] });
  }
  match = /^Relationship “(.+)” has an undefined endpoint\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_relationship_endpoint', { name: match[1] });
  }
  match = /^Relationship “(.+)” has unsupported cardinality “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_relationship_cardinality', {
      name: match[1],
      cardinality: match[2],
    });
  }
  match = /^Function “(.+)” needs displayName\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_function_fields', { name: match[1] });
  }
  match = /^(Class name|Property name|Relationship name|Function name|Metric name|Standard name) “(.+)” is not a valid term name\.$/.exec(
    text,
  );
  if (match) {
    return localize('com_ui_ontology_identifier_invalid');
  }
  if (/^ontology “.+” is not a valid module name\.$/.test(text)) {
    return localize('com_ui_ontology_module_name_invalid');
  }
  match = /^(.+) is required\.$/.exec(text);
  if (match) {
    const fieldKey = FIELD_LABEL_KEYS[match[1]];
    return localize('com_ui_ontology_issue_field_required', {
      field: fieldKey ? localize(fieldKey) : match[1],
    });
  }
  match = /^(Class|Property|Relationship|Function|Metric|Standard) “(.+)” already exists on (.+)\.$/.exec(
    text,
  );
  if (match) {
    return localize('com_ui_ontology_issue_name_exists_in', {
      label: localize(ENTITY_LABEL_KEYS[match[1]]),
      name: match[2],
      owner: match[3],
    });
  }
  match = /^(Class|Property|Relationship|Function|Metric|Standard) “(.+)” already exists\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_name_exists', {
      label: localize(ENTITY_LABEL_KEYS[match[1]]),
      name: match[2],
    });
  }
  match = /^Name “(.+)” is already used in (.+)\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_name_used', { name: match[1], owner: match[2] });
  }
  match = /^The selected (.+) no longer exists\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_selected_missing');
  }
  match = /^The ontology has no (classes|relationships) section\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_section_missing', {
      section: localize(SECTION_LABEL_KEYS[match[1]]),
    });
  }
  if (text === 'Relationship endpoints must reference defined classes.') {
    return localize('com_ui_ontology_issue_relationship_endpoints');
  }
  match = /^Could not create (.+)\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_create_failed', { path: match[1] });
  }
  const metricIssue = localizeMetricIssueText(localize, text);
  if (metricIssue) {
    return metricIssue;
  }
  match = /^YAML syntax error on line (.+)\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_import_yaml_syntax', { line: match[1] });
  }
  match = /^YAML syntax error: (.+)$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_yaml_syntax_detail', { detail: match[1] });
  }
  match = /^Ontology slug “(.+)” already exists\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_api_conflict_slug', { slug: match[1] });
  }
  match = /^An ontology named “(.+)” already exists\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_api_conflict_display_name', { name: match[1] });
  }
  match = /^Binding datasource “(.+)” was not found\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_datasource', { name: match[1] });
  }
  match = /^boundOntology “(.+)” does not match ontology “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_ontology_mismatch', {
      bound: match[1],
      ontology: match[2],
    });
  }
  match = /^(datasources|classBindings|relationshipBindings) must be an object\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_section_object', { section: match[1] });
  }
  match = /^Binding “(.+)” already exists for this ontology\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_duplicate', { key: match[1] });
  }
  match = /^Binding datasource “(.+)” could not be read: (.+)$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_read', {
      name: match[1],
      detail: match[2],
    });
  }
  match = /^Binding table “(.+)” was not found on datasource “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_table', {
      table: match[1],
      name: match[2],
    });
  }
  match = /^Binding view “(.+)” was not found on datasource “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_view', {
      view: match[1],
      name: match[2],
    });
  }
  match = /^Binding query “(.+)” was not found on datasource “(.+)”\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_issue_query', {
      query: match[1],
      name: match[2],
    });
  }
  match = /^Binding relationship “(.+)” has invalid (endpoints|join columns)\.$/.exec(text);
  if (match) {
    return localize(match[2] === 'endpoints'
      ? 'com_ui_ontology_relationship_binding_invalid_end'
      : 'com_ui_ontology_relationship_binding_invalid_join', { name: match[1] });
  }
  match = /^Binding relationship “(.+)” has an invalid bridge datasource\.$/.exec(text);
  if (match) return localize('com_ui_ontology_binding_bridge_invalid', { name: match[1] });
  match = /^Binding relationship “(.+)” bridge datasource “(.+)” could not be resolved\.$/.exec(text);
  if (match) return localize('com_ui_ontology_binding_bridge_missing', { name: match[1], path: match[2] });
  match = /^Binding relationship “(.+)” has invalid (source|target) bridge join columns: (.+)\.$/.exec(text);
  if (match) {
    return localize(match[2] === 'source'
      ? 'com_ui_ontology_binding_bridge_source_join'
      : 'com_ui_ontology_binding_bridge_target_join', { name: match[1], columns: match[3] });
  }
  match = /^Binding column “(.+)” does not exist on (.+)\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_check_column', {
      column: match[1],
      target: match[2],
    });
  }
  match = /^Binding column “(.+)” \((.+)\) does not match property (.+) \((.+)\)\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_binding_check_type', {
      column: match[1],
      dbType: match[2],
      property: match[3],
      datatype: match[4],
    });
  }

  // Browser / Node aol-validator semantic findings (single-quoted English).
  match = /^Metric '(.+)' fact '(.+)' does not reference a declared class\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_metric_fact_undefined', {
      name: match[1],
      ref: match[2],
    });
  }
  match = /^Metric '(.+)' dimension '(.+)' does not reference a declared class\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_metric_dimension_class', {
      name: match[1],
      ref: match[2],
    });
  }
  match = /^Class name '(.+)' is a reserved datatype keyword\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_reserved_name', {
      label: localize('com_ui_ontology_entity_class'),
      name: match[1],
    });
  }
  match = /^Relationship name '(.+)' is a reserved datatype keyword\.$/.exec(text);
  if (match) {
    return localize('com_ui_ontology_issue_reserved_name', {
      label: localize('com_ui_ontology_entity_relationship'),
      name: match[1],
    });
  }

  const ajvFallback = localizeAjvMessage(localize, text);
  if (ajvFallback) {
    return ajvFallback;
  }

  return text;
}

export function formatOntologyIssues(
  localize: Localize,
  issues: string[],
): string {
  if (issues.length === 0) {
    return '';
  }
  const first = localizeOntologyIssue(localize, issues[0]);
  if (issues.length === 1) {
    return first;
  }
  return `${first}${localize('com_ui_ontology_issue_more', { count: issues.length - 1 })}`;
}

export function isRevisionConflictError(error: unknown): boolean {
  const response = (error as { response?: { data?: { code?: string } } } | null)?.response;
  return response?.data?.code === 'REVISION_CONFLICT';
}

export function localizeOntologyApiError(
  localize: Localize,
  error: unknown,
  fallbackKey: string,
): string {
  const response = (
    error as { response?: { data?: { code?: string; message?: string } } } | null
  )?.response?.data;
  const code = response?.code;
  const message = typeof response?.message === 'string' ? response.message : '';

  if (/^Binding “.+” already exists for this ontology\.$/.test(message)) {
    return localizeOntologyIssue(localize, message);
  }
  const nameConflict = /^An ontology named “(.+)” already exists\.$/.exec(message);
  if (nameConflict) {
    return localize('com_ui_ontology_api_conflict_display_name', { name: nameConflict[1] });
  }
  if (code === 'CONFLICT' || /slug .+ already exists/i.test(message)) {
    const slugMatch = /slug “(.+)” already exists/i.exec(message);
    return localize('com_ui_ontology_api_conflict_slug', {
      slug: slugMatch?.[1] ?? '',
    });
  }
  if (code === 'INVALID_CONTENT' && message) {
    const detail = localizeOntologyIssue(localize, message);
    if (message.startsWith('Binding ')) {
      return localize('com_ui_ontology_binding_invalid', { detail });
    }
    return localize('com_ui_ontology_api_invalid_content', { detail });
  }
  if (code === 'REVISION_CONFLICT') {
    return localize('com_ui_ontology_revision_conflict');
  }
  if (message) {
    return localizeOntologyIssue(localize, message);
  }
  return localize(fallbackKey);
}
