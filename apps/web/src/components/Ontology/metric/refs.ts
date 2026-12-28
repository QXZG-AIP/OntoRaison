import type { OntologyMetric, OntologyModel } from '../model';

export type MetricClassRole = 'fact' | 'dimension';

export function dimensionClassName(reference: string): string {
  return reference.split('.')[0] ?? reference;
}

export function declaredTimeDimensionReferences(model: OntologyModel): Set<string> {
  const classes = new Set(model.classes.filter((item) => !item.external).map((item) => item.name));
  return new Set(
    model.properties
      .filter(
        (property) =>
          classes.has(property.owner) &&
          (property.datatype === 'date' || property.datatype === 'datetime'),
      )
      .map((property) => `${property.owner}.${property.name}`),
  );
}

export function declaredDimensionReferences(model: OntologyModel): Set<string> {
  const classes = new Set(model.classes.filter((item) => !item.external).map((item) => item.name));
  return new Set([
    ...classes,
    ...model.properties.filter((property) => classes.has(property.owner))
      .map((property) => `${property.owner}.${property.name}`),
  ]);
}

export function metricsReferencingClass(
  model: OntologyModel,
  className: string,
): Array<{ metric: OntologyMetric; role: MetricClassRole }> {
  const dimensions = declaredDimensionReferences(model);
  return model.metrics.flatMap((metric) => {
    const roles: MetricClassRole[] = [];
    if (metric.facts.includes(className)) {
      roles.push('fact');
    }
    if (
      [...metric.dimensions, ...metric.timeDimensions].some(
        (reference) => dimensions.has(reference) && dimensionClassName(reference) === className,
      )
    ) {
      roles.push('dimension');
    }
    return roles.map((role) => ({ metric, role }));
  });
}

/** Metrics anchored on any of the given classes, i.e. metrics a filtered view can draw. */
export function metricsWithinClasses(
  model: OntologyModel,
  classNames: Set<string>,
): OntologyMetric[] {
  const dimensions = declaredDimensionReferences(model);
  return model.metrics.filter(
    (metric) =>
      metric.facts.some((name) => classNames.has(name)) ||
      [...metric.dimensions, ...metric.timeDimensions].some(
        (reference) => dimensions.has(reference) && classNames.has(dimensionClassName(reference)),
      ),
  );
}

export function metricsJudgedBy(model: OntologyModel, standardName: string): OntologyMetric[] {
  return model.metrics.filter((metric) => metric.judgedBy.includes(standardName));
}

export function needsMetricMigration(model: OntologyModel): boolean {
  return model.legacyMetrics.classMetrics > 0 || model.legacyMetrics.embeddedStandards > 0;
}
