import type { OntologyMetric, OntologyModel } from '../model';

type Localize = (key: string, options?: Record<string, string | number>) => string;

export type MetricIssueLevel = 'error' | 'warning';

interface MetricIssueTemplate {
  rule: string;
  level: MetricIssueLevel;
  key: string;
  text: string;
}

const TEMPLATES = {
  legacy: {
    rule: 'v0.7.0',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_legacy',
    text: 'Class-level metrics or embedded standards must be migrated to AOL v0.7.0.',
  },
  metricFields: {
    rule: 'required',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_fields',
    text: 'Metric “{name}” needs displayName.',
  },
  standardFields: {
    rule: 'required',
    level: 'error',
    key: 'com_ui_ontology_issue_standard_fields',
    text: 'Standard “{name}” needs displayName.',
  },
  nameConflict: {
    rule: 'R10',
    level: 'error',
    key: 'com_ui_ontology_issue_name_conflict',
    text: 'Name “{name}” is used by more than one class, relationship, metric, standard or individual.',
  },
  factsEmpty: {
    rule: 'R53',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_facts_empty',
    text: 'Metric “{name}” needs at least one fact class.',
  },
  factUndefined: {
    rule: 'R53',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_fact_undefined',
    text: 'Metric “{name}” fact “{ref}” is not a defined class.',
  },
  dimensionClass: {
    rule: 'R54',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_dimension_class',
    text: 'Metric “{name}” dimension “{ref}” is not a defined class.',
  },
  dimensionProperty: {
    rule: 'R54',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_dimension_property',
    text: 'Metric “{name}” dimension “{ref}” is not a data property of its class.',
  },
  derivedUndefined: {
    rule: 'R55',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_derived_undefined',
    text: 'Metric “{name}” derives from undefined metric “{ref}”.',
  },
  derivedSelf: {
    rule: 'R55',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_derived_self',
    text: 'Metric “{name}” cannot derive from itself.',
  },
  derivedCycle: {
    rule: 'R55',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_derived_cycle',
    text: 'Metric “{name}” is part of a derivedFrom cycle.',
  },
  dimensionsSubset: {
    rule: 'R56',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_dimensions_subset',
    text: 'Composite metric “{name}” dimension “{ref}” is not shared by all base metrics.',
  },
  timeDimensionClass: {
    rule: 'R61',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_time_dimension_class',
    text: 'Metric “{name}” time dimension “{ref}” is not a defined class.',
  },
  timeDimensionProperty: {
    rule: 'R61',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_time_dimension_property',
    text: 'Metric “{name}” time dimension “{ref}” is not a data property of its class.',
  },
  timeDimensionType: {
    rule: 'R61',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_time_dimension_type',
    text: 'Metric “{name}” time dimension “{ref}” is not a date/datetime property.',
  },
  dimensionTimeSeparation: {
    rule: 'R62',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_dimension_time_separation',
    text: 'Metric “{name}” dimension “{ref}” is a date/datetime property; move it to timeDimensions.',
  },
  timeDimensionsSubset: {
    rule: 'R56',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_time_dimensions_subset',
    text: 'Composite metric “{name}” time dimension “{ref}” is not shared by all base metrics.',
  },
  factsSuperset: {
    rule: 'R57',
    level: 'warning',
    key: 'com_ui_ontology_issue_metric_facts_superset',
    text: 'Composite metric “{name}” facts should include “{ref}” from its base metrics.',
  },
  standardUndefined: {
    rule: 'R58',
    level: 'error',
    key: 'com_ui_ontology_issue_metric_standard_undefined',
    text: 'Metric “{name}” is judged by undefined standard “{ref}”.',
  },
} satisfies Record<string, MetricIssueTemplate>;

type MetricIssueCode = keyof typeof TEMPLATES;

interface MetricIssueParams {
  name?: string;
  ref?: string;
}

export interface MetricIssue {
  code: MetricIssueCode;
  rule: string;
  level: MetricIssueLevel;
  /** Metric or standard the issue belongs to; empty for document-level issues. */
  subject: string;
  params: MetricIssueParams;
  message: string;
}

function formatTemplate(text: string, params: MetricIssueParams): string {
  return text.replace(/\{(name|ref)\}/g, (_, key: keyof MetricIssueParams) => params[key] ?? '');
}

function createIssue(code: MetricIssueCode, params: MetricIssueParams = {}): MetricIssue {
  const template: MetricIssueTemplate = TEMPLATES[code];
  return {
    code,
    rule: template.rule,
    level: template.level,
    subject: params.name ?? '',
    params,
    message: formatTemplate(template.text, params),
  };
}

/** References with a namespace prefix (`ns:Name`) point outside this document and are not checked. */
function isExternalReference(reference: string): boolean {
  return reference.includes(':');
}

function intersect(sets: readonly Set<string>[]): Set<string> {
  if (sets.length === 0) {
    return new Set();
  }
  const [first, ...rest] = sets;
  return new Set([...first].filter((value) => rest.every((set) => set.has(value))));
}

function buildClassProperties(model: OntologyModel): Map<string, Set<string>> {
  const own = new Map<string, Set<string>>();
  for (const property of model.properties) {
    const names = own.get(property.owner) ?? new Set<string>();
    names.add(property.name);
    own.set(property.owner, names);
  }
  const parents = new Map<string, string[]>();
  for (const relationship of model.relationships) {
    if (relationship.kind === 'inheritance') {
      parents.set(relationship.from, [...(parents.get(relationship.from) ?? []), relationship.to]);
    }
  }
  const resolved = new Map<string, Set<string>>();
  const resolve = (className: string, visiting: Set<string>): Set<string> => {
    const cached = resolved.get(className);
    if (cached) {
      return cached;
    }
    const names = new Set(own.get(className) ?? []);
    visiting.add(className);
    for (const parent of parents.get(className) ?? []) {
      if (!visiting.has(parent)) {
        resolve(parent, visiting).forEach((name) => names.add(name));
      }
    }
    visiting.delete(className);
    resolved.set(className, names);
    return names;
  };
  model.classes.forEach((item) => resolve(item.name, new Set()));
  return resolved;
}

function findCyclicMetrics(metrics: Map<string, OntologyMetric>): Set<string> {
  const cyclic = new Set<string>();
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (name: string): void => {
    state.set(name, 'visiting');
    stack.push(name);
    for (const base of metrics.get(name)?.derivedFrom ?? []) {
      if (base === name || !metrics.has(base)) {
        continue;
      }
      if (state.get(base) === 'visiting') {
        stack.slice(stack.indexOf(base)).forEach((member) => cyclic.add(member));
        continue;
      }
      if (!state.has(base)) {
        visit(base);
      }
    }
    stack.pop();
    state.set(name, 'done');
  };
  metrics.forEach((_, name) => {
    if (!state.has(name)) {
      visit(name);
    }
  });
  return cyclic;
}

function nameConflictIssues(model: OntologyModel): MetricIssue[] {
  const counts = new Map<string, number>();
  const add = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
  model.classes.forEach((item) => !item.external && add(item.name));
  new Set(
    model.relationships
      .filter((item) => item.kind === 'relationship')
      .map((item) => item.definitionName),
  ).forEach(add);
  model.metrics.forEach((item) => add(item.name));
  model.standards.forEach((item) => add(item.name));
  model.individuals.forEach((item) => add(item.name));
  return [...counts]
    .filter(([, count]) => count > 1)
    .map(([name]) => createIssue('nameConflict', { name }));
}

interface MetricContext {
  definedClasses: Set<string>;
  classProperties: Map<string, Set<string>>;
  propertyTypes: Map<string, Map<string, string>>;
  metrics: Map<string, OntologyMetric>;
  standards: Set<string>;
  cyclic: Set<string>;
}

function dimensionIssues(metric: OntologyMetric, context: MetricContext): MetricIssue[] {
  return metric.dimensions.flatMap((ref) => {
    if (isExternalReference(ref)) {
      return [];
    }
    const [className, propertyName] = ref.split('.', 2);
    if (!context.definedClasses.has(className)) {
      return [createIssue('dimensionClass', { name: metric.name, ref })];
    }
    if (propertyName && !context.classProperties.get(className)?.has(propertyName)) {
      return [createIssue('dimensionProperty', { name: metric.name, ref })];
    }
    const datatype = context.propertyTypes.get(className)?.get(propertyName);
    if (propertyName && (datatype === 'date' || datatype === 'datetime')) {
      return [createIssue('dimensionTimeSeparation', { name: metric.name, ref })];
    }
    return [];
  });
}

function timeDimensionIssues(metric: OntologyMetric, context: MetricContext): MetricIssue[] {
  return metric.timeDimensions.flatMap((ref) => {
    if (isExternalReference(ref)) {
      return [];
    }
    const [className, propertyName] = ref.split('.', 2);
    if (!context.definedClasses.has(className)) {
      return [createIssue('timeDimensionClass', { name: metric.name, ref })];
    }
    if (!propertyName || !context.classProperties.get(className)?.has(propertyName)) {
      return [createIssue('timeDimensionProperty', { name: metric.name, ref })];
    }
    const datatype = context.propertyTypes.get(className)?.get(propertyName);
    if (datatype !== 'date' && datatype !== 'datetime') {
      return [createIssue('timeDimensionType', { name: metric.name, ref })];
    }
    return [];
  });
}

function compositeIssues(metric: OntologyMetric, context: MetricContext): MetricIssue[] {
  const bases = metric.derivedFrom.flatMap((ref) => {
    const base = context.metrics.get(ref);
    return base && ref !== metric.name ? [base] : [];
  });
  if (bases.length === 0 || bases.length !== metric.derivedFrom.length) {
    return [];
  }
  const sharedDimensions = intersect(bases.map((base) => new Set(base.dimensions)));
  const sharedTimeDimensions = intersect(bases.map((base) => new Set(base.timeDimensions)));
  const facts = new Set(metric.facts);
  const baseFacts = new Set(bases.flatMap((base) => base.facts));
  return [
    ...metric.dimensions
      .filter((ref) => !isExternalReference(ref) && !sharedDimensions.has(ref))
      .map((ref) => createIssue('dimensionsSubset', { name: metric.name, ref })),
    ...metric.timeDimensions
      .filter((ref) => !isExternalReference(ref) && !sharedTimeDimensions.has(ref))
      .map((ref) => createIssue('timeDimensionsSubset', { name: metric.name, ref })),
    ...[...baseFacts]
      .filter((ref) => !facts.has(ref))
      .map((ref) => createIssue('factsSuperset', { name: metric.name, ref })),
  ];
}

function issuesForMetric(metric: OntologyMetric, context: MetricContext): MetricIssue[] {
  const name = metric.name;
  const issues: MetricIssue[] = [];
  // displayName is the only minLength 1 field; description/guidance are plain
  // strings in the AOL schema, so blank ones are valid drafts.
  if (!metric.displayName) {
    issues.push(createIssue('metricFields', { name }));
  }
  if (metric.facts.length === 0) {
    issues.push(createIssue('factsEmpty', { name }));
  }
  for (const ref of metric.facts) {
    if (!isExternalReference(ref) && !context.definedClasses.has(ref)) {
      issues.push(createIssue('factUndefined', { name, ref }));
    }
  }
  issues.push(...dimensionIssues(metric, context));
  issues.push(...timeDimensionIssues(metric, context));
  for (const ref of metric.derivedFrom) {
    if (ref === name) {
      issues.push(createIssue('derivedSelf', { name }));
    } else if (!isExternalReference(ref) && !context.metrics.has(ref)) {
      issues.push(createIssue('derivedUndefined', { name, ref }));
    }
  }
  if (context.cyclic.has(name)) {
    issues.push(createIssue('derivedCycle', { name }));
  }
  issues.push(...compositeIssues(metric, context));
  for (const ref of metric.judgedBy) {
    if (!isExternalReference(ref) && !context.standards.has(ref)) {
      issues.push(createIssue('standardUndefined', { name, ref }));
    }
  }
  return issues;
}

/** AOL v0.7.0 metric/standard checks: required fields, R10 and R53–R58. */
export function metricIssues(model: OntologyModel): MetricIssue[] {
  const legacy = model.legacyMetrics;
  const metrics = new Map(model.metrics.map((metric) => [metric.name, metric]));
  const context: MetricContext = {
    definedClasses: new Set(
      model.classes.filter((item) => !item.external).map((item) => item.name),
    ),
    classProperties: buildClassProperties(model),
    propertyTypes: (() => {
      const map = new Map<string, Map<string, string>>();
      for (const property of model.properties) {
        const own = map.get(property.owner) ?? new Map<string, string>();
        own.set(property.name, property.datatype);
        map.set(property.owner, own);
      }
      return map;
    })(),
    metrics,
    standards: new Set(model.standards.map((standard) => standard.name)),
    cyclic: findCyclicMetrics(metrics),
  };
  return [
    ...(legacy.classMetrics > 0 || legacy.embeddedStandards > 0 ? [createIssue('legacy')] : []),
    ...nameConflictIssues(model),
    ...model.metrics.flatMap((metric) => issuesForMetric(metric, context)),
    ...model.standards
      .filter((standard) => !standard.displayName)
      .map((standard) => createIssue('standardFields', { name: standard.name })),
  ];
}

export function localizeMetricIssue(localize: Localize, issue: MetricIssue): string {
  return localize(TEMPLATES[issue.code].key, { name: '', ref: '', ...issue.params });
}

const TEMPLATE_PATTERNS: readonly { pattern: RegExp; key: string; params: (keyof MetricIssueParams)[] }[] =
  Object.values(TEMPLATES).map((template: MetricIssueTemplate) => {
    const params: (keyof MetricIssueParams)[] = [];
    const source = template.text
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\{(name|ref)\\\}/g, (_, key: keyof MetricIssueParams) => {
        params.push(key);
        return '(.+)';
      });
    return { pattern: new RegExp(`^${source}$`), key: template.key, params };
  });

/** Localizes an English metric issue message (as produced by {@link metricIssues}). */
export function localizeMetricIssueText(localize: Localize, text: string): string | null {
  for (const { pattern, key, params } of TEMPLATE_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) {
      continue;
    }
    const values = Object.fromEntries(params.map((param, index) => [param, match[index + 1]]));
    return localize(key, { name: '', ref: '', ...values });
  }
  return null;
}
