import type { OntologyModel } from '../model';
import { dimensionClassName } from '../metric/refs';
import type { ClassTab, IssueSeverity, LocatedIssue } from './types';

export const CLASS_TAB_PRIORITY: ClassTab[] = [
  'basic',
  'properties',
  'functions',
  'metrics',
  'relationships',
  'binding',
];

type TabSeverities = Partial<Record<ClassTab, IssueSeverity>>;

interface ClassBucket {
  severity: IssueSeverity | null;
  tabs: TabSeverities;
  childKeys: Set<string>;
}

function worse(a: IssueSeverity | null | undefined, b: IssueSeverity): IssueSeverity {
  if (a === 'error' || b === 'error') {
    return 'error';
  }
  return 'warning';
}

function childKey(issue: LocatedIssue): string {
  return `${issue.targetKind}:${issue.ownerClass ?? ''}:${issue.targetName}`;
}

function metricClassNames(model: OntologyModel, metricName: string): string[] {
  const metric = model.metrics.find((item) => item.name === metricName);
  if (!metric) {
    return [];
  }
  const names = new Set<string>();
  for (const fact of metric.facts) {
    names.add(fact);
  }
  for (const reference of metric.dimensions) {
    names.add(dimensionClassName(reference));
  }
  for (const reference of metric.timeDimensions) {
    names.add(dimensionClassName(reference));
  }
  return [...names];
}

function noteClass(
  buckets: Map<string, ClassBucket>,
  className: string,
  severity: IssueSeverity,
  tab: ClassTab | undefined,
  key: string,
) {
  let bucket = buckets.get(className);
  if (!bucket) {
    bucket = { severity: null, tabs: {}, childKeys: new Set() };
    buckets.set(className, bucket);
  }
  bucket.severity = worse(bucket.severity, severity);
  if (tab) {
    bucket.tabs[tab] = worse(bucket.tabs[tab], severity);
  }
  bucket.childKeys.add(key);
}

export interface DiagnosticsIndex {
  orphans: LocatedIssue[];
  issues: LocatedIssue[];
  severityForClass(name: string): IssueSeverity | null;
  severityForMetric(name: string): IssueSeverity | null;
  severityForStandard(name: string): IssueSeverity | null;
  severityForIndividual(name: string): IssueSeverity | null;
  severityForRelationship(name: string): IssueSeverity | null;
  severityForProperty(owner: string, name: string): IssueSeverity | null;
  severityForFunction(owner: string, name: string): IssueSeverity | null;
  issuesForProperty(owner: string, name: string): LocatedIssue[];
  issuesForFunction(owner: string, name: string): LocatedIssue[];
  issuesForMetric(name: string): LocatedIssue[];
  issuesForRelationship(name: string): LocatedIssue[];
  tabsForClass(name: string): TabSeverities;
  firstClassTab(name: string): ClassTab | null;
  severityForView(memberClassNames: readonly string[]): IssueSeverity | null;
}

/** True when the issue is shown on a child row of this class tab (not the tab summary). */
export function isInlineClassTabIssue(
  issue: LocatedIssue,
  className: string,
  classTab: ClassTab,
): boolean {
  if (issue.classTab && issue.classTab !== classTab) {
    return false;
  }
  if (classTab === 'properties') {
    return issue.targetKind === 'property' && issue.ownerClass === className;
  }
  if (classTab === 'functions') {
    return issue.targetKind === 'function' && issue.ownerClass === className;
  }
  if (classTab === 'metrics') {
    return issue.targetKind === 'metric' || issue.targetKind === 'standard';
  }
  if (classTab === 'relationships') {
    return issue.targetKind === 'relationship';
  }
  return false;
}

export function buildDiagnosticsIndex(
  issues: LocatedIssue[],
  model: OntologyModel,
): DiagnosticsIndex {
  const orphans = issues.filter((issue) => issue.targetKind === 'ontology');
  const classes = new Map<string, ClassBucket>();
  const metrics = new Map<string, IssueSeverity>();
  const standards = new Map<string, IssueSeverity>();
  const individuals = new Map<string, IssueSeverity>();
  const relationships = new Map<string, IssueSeverity>();
  const properties = new Map<string, IssueSeverity>();
  const functions = new Map<string, IssueSeverity>();

  const bump = (map: Map<string, IssueSeverity>, key: string, severity: IssueSeverity) => {
    map.set(key, worse(map.get(key) ?? null, severity));
  };

  for (const issue of issues) {
    if (issue.targetKind === 'ontology') {
      continue;
    }
    const key = childKey(issue);
    if (issue.targetKind === 'metric') {
      bump(metrics, issue.targetName, issue.severity);
      for (const className of metricClassNames(model, issue.targetName)) {
        noteClass(classes, className, issue.severity, 'metrics', key);
      }
      continue;
    }
    if (issue.targetKind === 'standard') {
      bump(standards, issue.targetName, issue.severity);
      for (const metric of model.metrics) {
        if (!metric.judgedBy.includes(issue.targetName)) {
          continue;
        }
        bump(metrics, metric.name, issue.severity);
        for (const className of metricClassNames(model, metric.name)) {
          noteClass(classes, className, issue.severity, 'metrics', key);
        }
      }
      continue;
    }
    if (issue.targetKind === 'individual') {
      bump(individuals, issue.targetName, issue.severity);
      const individual = model.individuals.find((item) => item.name === issue.targetName);
      if (individual?.typeRef) {
        noteClass(classes, individual.typeRef, issue.severity, 'basic', key);
      }
      continue;
    }
    if (issue.targetKind === 'class') {
      noteClass(classes, issue.targetName, issue.severity, issue.classTab ?? 'basic', key);
      continue;
    }
    if (issue.targetKind === 'property' && issue.ownerClass) {
      bump(properties, `${issue.ownerClass}.${issue.targetName}`, issue.severity);
      noteClass(classes, issue.ownerClass, issue.severity, 'properties', key);
      continue;
    }
    if (issue.targetKind === 'function' && issue.ownerClass) {
      bump(functions, `${issue.ownerClass}.${issue.targetName}`, issue.severity);
      noteClass(classes, issue.ownerClass, issue.severity, 'functions', key);
      continue;
    }
    if (issue.targetKind === 'relationship') {
      bump(relationships, issue.targetName, issue.severity);
      const rel = model.relationships.find(
        (item) => item.definitionName === issue.targetName || item.name === issue.targetName,
      );
      if (rel) {
        noteClass(classes, rel.from, issue.severity, 'relationships', key);
        noteClass(classes, rel.to, issue.severity, 'relationships', key);
      }
      continue;
    }
    if (issue.targetKind === 'binding' && issue.ownerClass) {
      noteClass(classes, issue.ownerClass, issue.severity, 'binding', key);
    }
  }

  return {
    orphans,
    issues,
    severityForClass(name) {
      return classes.get(name)?.severity ?? null;
    },
    severityForMetric(name) {
      return metrics.get(name) ?? null;
    },
    severityForStandard(name) {
      return standards.get(name) ?? null;
    },
    severityForIndividual(name) {
      return individuals.get(name) ?? null;
    },
    severityForRelationship(name) {
      return relationships.get(name) ?? null;
    },
    severityForProperty(owner, name) {
      return properties.get(`${owner}.${name}`) ?? null;
    },
    severityForFunction(owner, name) {
      return functions.get(`${owner}.${name}`) ?? null;
    },
    issuesForProperty(owner, name) {
      return issues.filter(
        (issue) =>
          issue.targetKind === 'property' &&
          issue.ownerClass === owner &&
          issue.targetName === name,
      );
    },
    issuesForFunction(owner, name) {
      return issues.filter(
        (issue) =>
          issue.targetKind === 'function' &&
          issue.ownerClass === owner &&
          issue.targetName === name,
      );
    },
    issuesForMetric(name) {
      return issues.filter((issue) => issue.targetKind === 'metric' && issue.targetName === name);
    },
    issuesForRelationship(name) {
      return issues.filter(
        (issue) => issue.targetKind === 'relationship' && issue.targetName === name,
      );
    },
    tabsForClass(name) {
      return { ...(classes.get(name)?.tabs ?? {}) };
    },
    firstClassTab(name) {
      const tabs = classes.get(name)?.tabs ?? {};
      const errorTab = CLASS_TAB_PRIORITY.find((tab) => tabs[tab] === 'error');
      if (errorTab) {
        return errorTab;
      }
      return CLASS_TAB_PRIORITY.find((tab) => tabs[tab] === 'warning') ?? null;
    },
    severityForView(memberClassNames) {
      let current: IssueSeverity | null = null;
      for (const name of memberClassNames) {
        const severity = classes.get(name)?.severity;
        if (!severity) {
          continue;
        }
        current = worse(current, severity);
      }
      return current;
    },
  };
}
