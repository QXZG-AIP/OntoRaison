import { isMap } from 'yaml';
import type { YAMLMap } from 'yaml';
import type { EditableOntologyDocument } from '../model';
import {
  getMap,
  pairKey,
  readMetricReferences,
  serialize,
  parseEditableDocument,
  setMetricReferences,
} from '../model';

interface LegacyStandard {
  name: string;
  displayName: string;
  description: string;
  definition: string;
}

interface LegacyMetric {
  name: string;
  origin: string;
  displayName: string;
  description: string;
  guidance: string;
  standards: LegacyStandard[];
}

export interface MigratedMetric {
  name: string;
  /** Original metric name when it had to be renamed to avoid an R10 conflict. */
  renamedFrom: string | null;
  origins: string[];
  mergedGuidance: boolean;
  judgedBy: string[];
}

export interface MigratedStandard {
  name: string;
  renamedFrom: string | null;
  metric: string;
  origin: string;
}

export interface MetricMigrationReport {
  metrics: MigratedMetric[];
  standards: MigratedStandard[];
  /** Metrics whose facts could not be inferred and must be filled in by hand. */
  needsFacts: string[];
}

export interface MetricMigrationResult {
  source: string;
  report: MetricMigrationReport;
}

function readText(map: YAMLMap, key: string): string {
  const value: unknown = map.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function readStandards(metric: YAMLMap): LegacyStandard[] {
  const standards = metric.get('standards', true);
  if (!isMap(standards)) {
    return [];
  }
  return standards.items.flatMap((pair) => {
    const name = pairKey(pair);
    if (!name || !isMap(pair.value)) {
      return [];
    }
    return [
      {
        name,
        displayName: readText(pair.value, 'displayName'),
        description: readText(pair.value, 'description'),
        definition: readText(pair.value, 'definition'),
      },
    ];
  });
}

function readLegacyMetrics(map: YAMLMap | null, origin: string): LegacyMetric[] {
  return (map?.items ?? []).flatMap((pair) => {
    const name = pairKey(pair);
    if (!name || !isMap(pair.value)) {
      return [];
    }
    return [
      {
        name,
        origin,
        displayName: readText(pair.value, 'displayName'),
        description: readText(pair.value, 'description'),
        guidance: readText(pair.value, 'guidance'),
        standards: readStandards(pair.value),
      },
    ];
  });
}

function mapKeys(document: EditableOntologyDocument, section: string): string[] {
  return (getMap(document, [section])?.items ?? []).map(pairKey).filter(Boolean);
}

function createNameAllocator(taken: Set<string>) {
  return (base: string, suffix: string): string => {
    if (!taken.has(base)) {
      taken.add(base);
      return base;
    }
    let candidate = `${base}${suffix}`;
    let index = 2;
    while (taken.has(candidate)) {
      candidate = `${base}${suffix}${index}`;
      index += 1;
    }
    taken.add(candidate);
    return candidate;
  };
}

function mergeGuidance(group: LegacyMetric[]): { guidance: string; merged: boolean } {
  const distinct = [...new Set(group.map((item) => item.guidance).filter(Boolean))];
  if (distinct.length <= 1) {
    return { guidance: distinct[0] ?? '', merged: false };
  }
  const guidance = group
    .filter((item) => item.guidance)
    .map((item) => `[${item.origin}]\n${item.guidance}`)
    .join('\n\n');
  return { guidance, merged: true };
}

function groupByName(items: LegacyMetric[]): Map<string, LegacyMetric[]> {
  const groups = new Map<string, LegacyMetric[]>();
  for (const item of items) {
    groups.set(item.name, [...(groups.get(item.name) ?? []), item]);
  }
  return groups;
}

/**
 * Rewrites a pre-v0.7.0 document: hoists class-level metrics and embedded standards to the
 * top level, merges same-name metrics (origin classes become dimensions) and adds judgedBy.
 */
export function migrateLegacyMetrics(source: string): MetricMigrationResult {
  const document = parseEditableDocument(source);
  const classNames = mapKeys(document, 'classes');
  const classMetrics = classNames.flatMap((className) =>
    readLegacyMetrics(getMap(document, ['classes', className, 'metrics']), className),
  );
  const topLevelMetrics = readLegacyMetrics(getMap(document, ['metrics']), '');

  const taken = new Set([
    ...classNames,
    ...mapKeys(document, 'relationships'),
    ...topLevelMetrics.map((item) => item.name),
    ...mapKeys(document, 'standards'),
  ]);
  const allocate = createNameAllocator(taken);
  const hoistedStandards = new Map<string, { name: string; definition: string }[]>();
  const report: MetricMigrationReport = { metrics: [], standards: [], needsFacts: [] };

  const hoistStandards = (metricName: string, group: LegacyMetric[]): string[] =>
    group.flatMap((item) =>
      item.standards.map((standard) => {
        const variants = hoistedStandards.get(standard.name) ?? [];
        const reused = variants.find((variant) => variant.definition === standard.definition);
        if (reused) {
          return reused.name;
        }
        const name = allocate(standard.name, item.origin || 'Standard');
        hoistedStandards.set(standard.name, [
          ...variants,
          { name, definition: standard.definition },
        ]);
        document.setIn(
          ['standards', name],
          document.createNode({
            displayName: standard.displayName || name,
            description: standard.description || standard.displayName || name,
            definition: standard.definition,
          }),
        );
        report.standards.push({
          name,
          renamedFrom: name === standard.name ? null : standard.name,
          metric: metricName,
          origin: item.origin,
        });
        return name;
      }),
    );

  if (classMetrics.length > 0 && !getMap(document, ['metrics'])) {
    document.set('metrics', document.createNode({}));
  }
  if (!getMap(document, ['standards'])) {
    document.set('standards', document.createNode({}));
  }

  for (const item of topLevelMetrics) {
    if (item.standards.length === 0) {
      continue;
    }
    const judgedBy = hoistStandards(item.name, [item]);
    document.deleteIn(['metrics', item.name, 'standards']);
    const current = getMap(document, ['metrics', item.name])?.get('judgedBy');
    const existing = Array.isArray(current) ? current.map(String) : [];
    document.setIn(
      ['metrics', item.name, 'judgedBy'],
      document.createNode([...new Set([...existing, ...judgedBy])]),
    );
  }

  for (const [originalName, group] of groupByName(classMetrics)) {
    const name = allocate(originalName, 'Metric');
    const first = group.find((item) => item.displayName) ?? group[0];
    const { guidance, merged } = mergeGuidance(group);
    const origins = [...new Set(group.map((item) => item.origin))];
    const judgedBy = [...new Set(hoistStandards(name, group))];
    document.setIn(
      ['metrics', name],
      document.createNode({
        displayName: first.displayName || name,
        description:
          group.find((item) => item.description)?.description || first.displayName || name,
        facts: [],
        dimensions: origins,
        guidance,
        ...(judgedBy.length > 0 ? { judgedBy } : {}),
      }),
    );
    report.metrics.push({
      name,
      renamedFrom: name === originalName ? null : originalName,
      origins,
      mergedGuidance: merged,
      judgedBy,
    });
    report.needsFacts.push(name);
  }

  classNames.forEach((className) => document.deleteIn(['classes', className, 'metrics']));
  if (getMap(document, ['standards'])?.items.length === 0) {
    document.delete('standards');
  }
  return { source: serialize(document), report };
}

export interface TimeDimensionMove {
  metric: string;
  ref: string;
}

export interface TimeDimensionMigrationResult {
  source: string;
  moved: TimeDimensionMove[];
}

/**
 * Moves local date/datetime `Class.prop` references from metric dimensions into
 * timeDimensions (AOL v0.11.0 hard separation). Qualified and undeclared refs
 * are left untouched; idempotent.
 */
export function migrateTimeDimensions(source: string): TimeDimensionMigrationResult {
  const document = parseEditableDocument(source);
  const moved: TimeDimensionMove[] = [];
  for (const metricName of mapKeys(document, 'metrics')) {
    const entry = getMap(document, ['metrics', metricName]);
    if (!entry) {
      continue;
    }
    const stay: string[] = [];
    const time: string[] = [];
    for (const ref of readMetricReferences(entry, 'dimensions')) {
      const dot = ref.indexOf('.');
      const className = dot === -1 ? ref : ref.slice(0, dot);
      const prop = dot === -1 ? '' : ref.slice(dot + 1);
      const type =
        prop && !ref.includes(':')
          ? getMap(document, ['classes', className, 'properties', prop])?.get('type')
          : undefined;
      if (type === 'date' || type === 'datetime') {
        time.push(ref);
        moved.push({ metric: metricName, ref });
      } else {
        stay.push(ref);
      }
    }
    if (time.length === 0) {
      continue;
    }
    const existingTime = readMetricReferences(entry, 'timeDimensions');
    setMetricReferences(document, metricName, 'dimensions', stay);
    setMetricReferences(document, metricName, 'timeDimensions', [...existingTime, ...time]);
  }
  if (moved.length === 0) {
    return { source, moved };
  }
  return { source: serialize(document), moved };
}
