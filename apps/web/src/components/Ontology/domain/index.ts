import type { OntologyModel } from '../model';

/**
 * A domain is one label string aggregated across the five term kinds that may
 * carry labels (classes, relationships, metrics, standards, individuals). It is
 * computed purely client-side from the parsed ontology; no server round-trip is
 * needed.
 */
export interface OntologyDomain {
  name: string;
  classNames: string[];
  relationshipNames: string[];
  metricNames: string[];
  standardNames: string[];
  individualNames: string[];
}

/** Dot / box colours, shared by the sidebar rows and the details panel. */
export const DOMAIN_DOT_COLORS = ['#527FAE', '#6B8C74', '#B0697A', '#C0964E', '#7E8D98', '#8C6BAE'];

/** Prefix that isolates a domain box id from a product view box id. */
export const DOMAIN_GROUP_PREFIX = 'domain:';

/** The view-box group id for a domain. Distinct from product view ids. */
export function domainGroupId(name: string): string {
  return `${DOMAIN_GROUP_PREFIX}${encodeURIComponent(name)}`;
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

/**
 * Aggregate every label value into a domain. A label is matched verbatim (no
 * trimming or case folding): the schema allows arbitrary UTF-8, so two labels
 * that differ only in casing or surrounding whitespace are distinct domains.
 * Domains are sorted by name for a stable sidebar order.
 */
export function buildDomains(model: OntologyModel): OntologyDomain[] {
  const byName = new Map<string, OntologyDomain>();
  const ensure = (name: string): OntologyDomain => {
    const existing = byName.get(name);
    if (existing) {
      return existing;
    }
    const domain: OntologyDomain = {
      name,
      classNames: [],
      relationshipNames: [],
      metricNames: [],
      standardNames: [],
      individualNames: [],
    };
    byName.set(name, domain);
    return domain;
  };

  for (const item of model.classes) {
    for (const label of item.labels ?? []) {
      if (label) {
        ensure(label).classNames.push(item.name);
      }
    }
  }
  for (const item of model.relationships) {
    for (const label of item.labels ?? []) {
      if (label) {
        ensure(label).relationshipNames.push(item.definitionName);
      }
    }
  }
  for (const item of model.metrics) {
    for (const label of item.labels ?? []) {
      if (label) {
        ensure(label).metricNames.push(item.name);
      }
    }
  }
  for (const item of model.standards) {
    for (const label of item.labels ?? []) {
      if (label) {
        ensure(label).standardNames.push(item.name);
      }
    }
  }
  for (const item of model.individuals) {
    for (const label of item.labels ?? []) {
      if (label) {
        ensure(label).individualNames.push(item.name);
      }
    }
  }

  const domains = [...byName.values()];
  for (const domain of domains) {
    domain.classNames = uniqSorted(domain.classNames);
    domain.relationshipNames = uniqSorted(domain.relationshipNames);
    domain.metricNames = uniqSorted(domain.metricNames);
    domain.standardNames = uniqSorted(domain.standardNames);
    domain.individualNames = uniqSorted(domain.individualNames);
  }
  return domains.sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * Individuals visible in a domain: their own labels carry the domain name, or
 * their owning class (typeRef) does — the same class anchoring the metric /
 * standard layer uses. Names are sorted and deduplicated.
 */
export function domainIndividualNames(model: OntologyModel, domainName: string): string[] {
  const classLabels = new Map(model.classes.map((item) => [item.name, item.labels ?? []]));
  return uniqSorted(
    model.individuals
      .filter(
        (item) =>
          (item.labels ?? []).includes(domainName) ||
          (classLabels.get(item.typeRef) ?? []).includes(domainName),
      )
      .map((item) => item.name),
  );
}

/** Total members of a domain across all five term kinds. */
export function domainMemberCount(domain: OntologyDomain): number {
  return (
    domain.classNames.length +
    domain.relationshipNames.length +
    domain.metricNames.length +
    domain.standardNames.length +
    domain.individualNames.length
  );
}

/** Class names that carry at least one label, sorted. */
export function labeledClassNames(model: OntologyModel): string[] {
  return uniqSorted(
    model.classes.filter((item) => (item.labels ?? []).length > 0).map((item) => item.name),
  );
}

/** Relationship definition names that carry at least one label, sorted. */
export function labeledRelationshipNames(model: OntologyModel): string[] {
  return uniqSorted(
    model.relationships
      .filter((item) => (item.labels ?? []).length > 0)
      .map((item) => item.definitionName),
  );
}
