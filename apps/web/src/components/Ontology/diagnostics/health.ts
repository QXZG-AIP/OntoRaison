import type { OntologyModel } from '../model';
import { parseBinding } from '../binding/model';
import type { LocatedIssue } from './types';

/**
 * Ontology health check — a read-only, purely local aggregation.
 *
 * The save gate already tells a user what is *invalid*; this answers a different
 * question: "how far is my ontology from being usable", across five domains
 * that each have a concrete fix in the editor. Everything here is derived from
 * documents the workspace already holds, so no API call is added and nothing is
 * written.
 */

export type HealthDomain =
  | 'bindingCoverage'
  | 'metricCompleteness'
  | 'caliberConfirmation'
  | 'namingAndOrphans'
  | 'versionState';

export type HealthItem = {
  domain: HealthDomain;
  /** Stable key so a re-run can compare against the previous report. */
  id: string;
  /** Human-readable target, e.g. `Line` or `line_output`. */
  target: string;
  /** Which editor surface fixes it. */
  fix: string;
};

export type HealthReport = {
  items: HealthItem[];
  /** 0–100. 100 means every check passed. */
  score: number;
  /** Error-level validator findings that are also worth surfacing here. */
  issues: LocatedIssue[];
};

export type HealthInput = {
  model: OntologyModel;
  /** Binding draft text as it currently stands; empty means unbound. */
  bindingContent: string;
  /** Confirmation summary from the platform; omitted means "nothing known". */
  pendingCalibers?: number | null;
  /** Applied ontology version vs the newest saved one. */
  appliedVersionNumber?: number | null;
  headVersionNumber?: number | null;
};

/** Relative weight of each domain. Weights sum to 10, so the score maps 1:1 to "of 10 checks passed". */
const DOMAIN_WEIGHTS: Record<HealthDomain, number> = {
  bindingCoverage: 4,
  metricCompleteness: 2,
  caliberConfirmation: 2,
  namingAndOrphans: 1,
  versionState: 1,
};

export const HEALTH_DOMAIN_LABELS: Record<HealthDomain, string> = {
  bindingCoverage: '绑定覆盖',
  metricCompleteness: '指标完整',
  caliberConfirmation: '口径确认',
  namingAndOrphans: '命名与孤儿',
  versionState: '版本状态',
};

export const HEALTH_DOMAIN_FIX_KEYS: Record<HealthDomain, string> = {
  bindingCoverage: 'com_ui_ontology_health_fix_binding',
  metricCompleteness: 'com_ui_ontology_health_fix_metric',
  caliberConfirmation: 'com_ui_ontology_health_fix_caliber',
  namingAndOrphans: 'com_ui_ontology_health_fix_naming',
  versionState: 'com_ui_ontology_health_fix_version',
};

export const HEALTH_DOMAIN_MESSAGE_KEYS: Record<HealthDomain, string> = {
  bindingCoverage: 'com_ui_ontology_health_binding',
  metricCompleteness: 'com_ui_ontology_health_metric',
  caliberConfirmation: 'com_ui_ontology_health_caliber',
  namingAndOrphans: 'com_ui_ontology_health_naming',
  versionState: 'com_ui_ontology_health_version',
};

/**
 * Health domains that need the ontology model alone.
 *
 * A binding-less ontology is not a health failure by itself: file-only onboarding
 * deliberately publishes without a binding, so "no binding at all" is reported
 * as one item instead of one per class.
 */
function checkBindingCoverage(model: OntologyModel, bindingContent: string): HealthItem[] {
  const items: HealthItem[] = [];
  if (!bindingContent.trim()) {
    items.push({
      domain: 'bindingCoverage',
      id: 'binding:missing',
      target: '',
      fix: '',
    });
    return items;
  }
  let binding: ReturnType<typeof parseBinding>;
  try {
    binding = parseBinding(bindingContent);
  } catch {
    // A binding that cannot even parse is the diagnostics panel's problem.
    return items;
  }

  for (const cls of model.classes) {
    if (cls.external) continue;
    if (!binding.classBindings.has(cls.name)) {
      items.push({
        domain: 'bindingCoverage',
        id: `binding:class:${cls.name}`,
        target: cls.name,
        fix: '',
      });
    }
  }

  const boundRelationships = new Set(binding.relationshipBindings.map((item) => item.name));
  const declaredRelationships = [
    ...new Set(
      model.relationships
        .filter((edge) => edge.kind === 'relationship')
        .map((edge) => edge.definitionName),
    ),
  ];
  for (const name of declaredRelationships) {
    if (!boundRelationships.has(name)) {
      items.push({
        domain: 'bindingCoverage',
        id: `binding:relationship:${name}`,
        target: name,
        fix: '',
      });
    }
  }

  // Binding entries that no longer exist in the ontology.
  const classNames = new Set(model.classes.map((cls) => cls.name));
  const relationshipNames = new Set(declaredRelationships);
  for (const className of binding.classBindings.keys()) {
    if (!classNames.has(className)) {
      items.push({
        domain: 'bindingCoverage',
        id: `binding:orphanClass:${className}`,
        target: className,
        fix: '',
      });
    }
  }
  for (const name of boundRelationships) {
    if (!relationshipNames.has(name)) {
      items.push({
        domain: 'bindingCoverage',
        id: `binding:orphanRelationship:${name}`,
        target: name,
        fix: '',
      });
    }
  }
  return items;
}

function checkMetricCompleteness(model: OntologyModel): HealthItem[] {
  const items: HealthItem[] = [];
  const standardNames = new Set(model.standards.map((standard) => standard.name));
  const metricNames = new Set(model.metrics.map((metric) => metric.name));
  for (const metric of model.metrics) {
    if (metric.judgedBy.length === 0) {
      items.push({
        domain: 'metricCompleteness',
        id: `metric:unjudged:${metric.name}`,
        target: metric.name,
        fix: '',
      });
    } else {
      for (const judgedBy of metric.judgedBy) {
        if (!standardNames.has(judgedBy)) {
          items.push({
            domain: 'metricCompleteness',
            id: `metric:missingStandard:${metric.name}:${judgedBy}`,
            target: metric.name,
            fix: '',
          });
        }
      }
    }
    for (const derived of metric.derivedFrom) {
      if (!metricNames.has(derived)) {
        items.push({
          domain: 'metricCompleteness',
          id: `metric:missingSource:${metric.name}:${derived}`,
          target: metric.name,
          fix: '',
        });
      }
    }
  }
  return items;
}

function checkCaliberConfirmation(pendingCalibers: number | null | undefined): HealthItem[] {
  if (typeof pendingCalibers !== 'number' || pendingCalibers <= 0) {
    return [];
  }
  return [{
    domain: 'caliberConfirmation',
    id: 'caliber:pending',
    target: String(pendingCalibers),
    fix: '',
  }];
}

function checkVersionState(
  appliedVersionNumber: number | null | undefined,
  headVersionNumber: number | null | undefined,
): HealthItem[] {
  if (appliedVersionNumber == null || headVersionNumber == null) {
    return [];
  }
  return appliedVersionNumber === headVersionNumber
    ? []
    : [{
        domain: 'versionState',
        id: 'version:stale',
        target: String(headVersionNumber),
        fix: '',
      }];
}

/**
 * Finds the validator warnings that describe model hygiene rather than a hard
 * error: naming rules plus dangling references the save gate already blocks.
 */
const HYGIENE_RULE_IDS = new Set(['R6', 'R11', 'R12', 'R13', 'R18', 'R19', 'R20', 'R21', 'R22']);

function checkNamingAndOrphans(issues: LocatedIssue[]): HealthItem[] {
  return issues
    .filter((issue) => issue.severity === 'warning' && issue.ruleId && HYGIENE_RULE_IDS.has(issue.ruleId))
    .map((issue) => ({
      domain: 'namingAndOrphans' as const,
      id: `naming:${issue.ruleId}:${issue.targetKind}:${issue.targetName}`,
      target: issue.targetName,
      fix: '',
    }));
}

/** Full health report for the ontology currently open in the editor. */
export function runOntologyHealthCheck(input: HealthInput & { issues?: LocatedIssue[] }): HealthReport {
  const { model, bindingContent } = input;
  const items: HealthItem[] = [
    ...checkBindingCoverage(model, bindingContent),
    ...checkMetricCompleteness(model),
    ...checkCaliberConfirmation(input.pendingCalibers),
    ...checkVersionState(input.appliedVersionNumber, input.headVersionNumber),
  ];
  const namingIssues = checkNamingAndOrphans(input.issues ?? []);
  const all = [...items, ...namingIssues];
  return { items: all, score: scoreFor(all), issues: input.issues ?? [] };
}

/** Score = the fraction of checks that passed, by weight. */
export function scoreFor(items: HealthItem[]): number {
  const failed = new Set(items.map((item) => item.domain));
  const total = Object.values(DOMAIN_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  const passed = [...Object.entries(DOMAIN_WEIGHTS)].reduce(
    (sum, [domain, weight]) => (failed.has(domain as HealthDomain) ? sum : sum + weight),
    0,
  );
  return Math.round((passed / total) * 100);
}