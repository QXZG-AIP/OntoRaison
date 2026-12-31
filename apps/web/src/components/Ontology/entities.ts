import type { OntologyEntityTarget } from './graphTypes';
import type { OntologyModel } from './model';

export interface OntologyEntityEntry {
  id: string;
  label: string;
  /** Secondary line: property owner, datatype usage, etc. */
  detail: string;
  target: OntologyEntityTarget;
  external?: boolean;
  /** Extra search terms, e.g. the datatype of a property. */
  keywords?: string[];
  /** Term aliases of a class or metric; searchable and shown next to the label. */
  aliases?: string[];
}

export interface OntologyEntityGroups {
  classes: OntologyEntityEntry[];
  properties: OntologyEntityEntry[];
  relationships: OntologyEntityEntry[];
  functions: OntologyEntityEntry[];
  metrics: OntologyEntityEntry[];
  standards: OntologyEntityEntry[];
  individuals: OntologyEntityEntry[];
}

export interface OntologyEntityCounts {
  classes: number;
  properties: number;
  relationships: number;
  functions: number;
  metrics: number;
  standards: number;
  individuals: number;
}

export interface OntologyClassBranch {
  classEntry: OntologyEntityEntry;
  owner: string;
  properties: OntologyEntityEntry[];
  functions: OntologyEntityEntry[];
  relationships: OntologyEntityEntry[];
  individuals: OntologyEntityEntry[];
  totals: {
    properties: number;
    functions: number;
    relationships: number;
    individuals: number;
  };
}

export interface OntologyMetricBranch {
  metricEntry: OntologyEntityEntry;
  standards: OntologyEntityEntry[];
  totalStandards: number;
}

export interface OntologyEntityHierarchy {
  classBranches: OntologyClassBranch[];
  metricBranches: OntologyMetricBranch[];
  unlinkedStandards: OntologyEntityEntry[];
  unlinkedIndividuals: OntologyEntityEntry[];
}

function compareEntries(left: OntologyEntityEntry, right: OntologyEntityEntry): number {
  if (Boolean(left.external) !== Boolean(right.external)) {
    return left.external ? 1 : -1;
  }
  return left.label.localeCompare(right.label);
}

/**
 * Groups the parsed ontology into sidebar sections: classes (with owned
 * properties/functions), relationships, and top-level metrics / standards.
 */
export function buildEntityGroups(model: OntologyModel): OntologyEntityGroups {
  const classes: OntologyEntityEntry[] = model.classes.map((item) => {
    const details: string[] = [];
    if (item.propertyCount > 0) {
      details.push(`${item.propertyCount}`);
    }
    return {
      id: `class:${item.name}`,
      label: item.displayName || item.name,
      detail: item.external ? 'external' : details.join(' · '),
      keywords: [item.name, item.description],
      aliases: item.aliases ?? [],
      target: { kind: 'class', name: item.name },
      external: item.external,
    };
  });

  const properties: OntologyEntityEntry[] = model.properties.map((item) => ({
    id: item.id,
    label: item.name,
    detail: item.owner,
    keywords: [item.datatype, `${item.owner}.${item.name}`],
    target: { kind: 'property', owner: item.owner, name: item.name },
  }));

  const relationships: OntologyEntityEntry[] = model.relationships
    .filter((item) => item.kind === 'relationship')
    .map((item) => ({
      id: item.id,
      label: item.displayName || item.name,
      detail: `${item.from} → ${item.to}`,
      keywords: [item.name, item.cardinality, item.description],
      target: { kind: 'relationship', id: item.id },
    }));

  const functions: OntologyEntityEntry[] = model.functions.map((item) => ({
    id: item.id,
    label: item.displayName || item.name,
    detail: item.owner,
    keywords: [item.name, item.description, item.definition],
    target: { kind: 'function', owner: item.owner, name: item.name },
  }));

  const metrics: OntologyEntityEntry[] = model.metrics.map((item) => ({
    id: item.id,
    label: item.displayName || item.name,
    detail: item.facts.join(', '),
    keywords: [
      item.name,
      item.description,
      item.guidance,
      ...item.facts,
      ...item.dimensions,
      ...item.timeDimensions,
    ],
    aliases: item.aliases ?? [],
    target: { kind: 'metric', name: item.name },
  }));

  const standards: OntologyEntityEntry[] = model.standards.map((item) => ({
    id: item.id,
    label: item.displayName || item.name,
    detail: item.description,
    keywords: [item.name, item.description, item.definition],
    target: { kind: 'standard', name: item.name },
  }));

  const individuals: OntologyEntityEntry[] = model.individuals.map((item) => ({
    id: item.id,
    label: item.displayName || item.name,
    detail: item.typeRef,
    keywords: [item.name, item.description, item.typeRef],
    aliases: item.aliases ?? [],
    target: { kind: 'individual', name: item.name },
  }));

  return {
    classes: classes.sort(compareEntries),
    properties: properties.sort(compareEntries),
    relationships: relationships.sort(compareEntries),
    functions: functions.sort(compareEntries),
    metrics: metrics.sort(compareEntries),
    standards: standards.sort(compareEntries),
    individuals: individuals.sort(compareEntries),
  };
}

export function countEntityGroups(groups: OntologyEntityGroups): OntologyEntityCounts {
  return {
    classes: groups.classes.length,
    properties: groups.properties.length,
    relationships: groups.relationships.length,
    functions: groups.functions.length,
    metrics: groups.metrics.length,
    standards: groups.standards.length,
    individuals: groups.individuals.length,
  };
}

function matches(entry: OntologyEntityEntry, query: string): boolean {
  return (
    entry.label.toLocaleLowerCase().includes(query) ||
    entry.detail.toLocaleLowerCase().includes(query) ||
    (entry.aliases ?? []).some((alias) => alias.toLocaleLowerCase().includes(query)) ||
    (entry.keywords ?? []).some((keyword) => keyword.toLocaleLowerCase().includes(query))
  );
}

/** Case-insensitive search across every navigable ontology definition. */
export function filterEntityGroups(
  groups: OntologyEntityGroups,
  query: string,
): OntologyEntityGroups {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) {
    return groups;
  }
  return {
    classes: groups.classes.filter((entry) => matches(entry, normalized)),
    properties: groups.properties.filter((entry) => matches(entry, normalized)),
    relationships: groups.relationships.filter((entry) => matches(entry, normalized)),
    functions: groups.functions.filter((entry) => matches(entry, normalized)),
    metrics: groups.metrics.filter((entry) => matches(entry, normalized)),
    standards: groups.standards.filter((entry) => matches(entry, normalized)),
    individuals: groups.individuals.filter((entry) => matches(entry, normalized)),
  };
}

function entryName(entry: OntologyEntityEntry): string {
  const { target } = entry;
  return target.kind === 'ontology' || target.kind === 'relationship' ? '' : target.name;
}

/**
 * Builds the nested sidebar hierarchy without changing the flat entity groups:
 * relationships belong to their source class and standards belong to metrics
 * that reference them in `judgedBy`.
 */
export function buildEntityHierarchy(
  model: OntologyModel,
  groups: OntologyEntityGroups,
  filtered: OntologyEntityGroups,
  searching: boolean,
): OntologyEntityHierarchy {
  const relationshipById = new Map(
    model.relationships
      .filter((item) => item.kind === 'relationship')
      .map((item) => [item.id, item]),
  );
  const matchingOwners = new Set<string>();
  for (const entry of [...filtered.properties, ...filtered.functions]) {
    if (entry.target.kind === 'property' || entry.target.kind === 'function') {
      matchingOwners.add(entry.target.owner);
    }
  }
  for (const entry of filtered.relationships) {
    if (entry.target.kind !== 'relationship') {
      continue;
    }
    const relationship = relationshipById.get(entry.target.id);
    if (relationship) {
      matchingOwners.add(relationship.from);
    }
  }
  const typeByIndividual = new Map(model.individuals.map((item) => [item.name, item.typeRef]));
  for (const entry of filtered.individuals) {
    if (entry.target.kind !== 'individual') {
      continue;
    }
    const typeRef = typeByIndividual.get(entry.target.name);
    if (typeRef) {
      matchingOwners.add(typeRef);
    }
  }

  const matchedClassIds = new Set(filtered.classes.map((entry) => entry.id));
  const classBranches = groups.classes.flatMap((classEntry): OntologyClassBranch[] => {
    if (classEntry.target.kind !== 'class') {
      return [];
    }
    const owner = classEntry.target.name;
    const classMatches = matchedClassIds.has(classEntry.id);
    if (searching && !classMatches && !matchingOwners.has(owner)) {
      return [];
    }
    const source = classMatches || !searching ? groups : filtered;
    const owned = (entries: OntologyEntityEntry[]) =>
      entries.filter((entry) => {
        if (entry.target.kind === 'property' || entry.target.kind === 'function') {
          return entry.target.owner === owner;
        }
        return false;
      });
    const relationshipsFor = (entries: OntologyEntityEntry[]) =>
      entries.filter((entry) => {
        if (entry.target.kind !== 'relationship') {
          return false;
        }
        return relationshipById.get(entry.target.id)?.from === owner;
      });
    const individualsFor = (entries: OntologyEntityEntry[]) =>
      entries.filter((entry) => {
        if (entry.target.kind !== 'individual') {
          return false;
        }
        return typeByIndividual.get(entry.target.name) === owner;
      });
    return [
      {
        classEntry,
        owner,
        properties: owned(source.properties),
        functions: owned(source.functions),
        relationships: relationshipsFor(source.relationships),
        individuals: individualsFor(source.individuals),
        totals: {
          properties: owned(groups.properties).length,
          functions: owned(groups.functions).length,
          relationships: relationshipsFor(groups.relationships).length,
          individuals: individualsFor(groups.individuals).length,
        },
      },
    ];
  });

  const standardById = new Map(
    groups.standards.flatMap((entry) =>
      entry.target.kind === 'standard' ? [[entry.target.name, entry] as const] : [],
    ),
  );
  const matchedMetricNames = new Set(
    filtered.metrics
      .filter((entry) => entry.target.kind === 'metric')
      .map((entry) => entryName(entry)),
  );
  const matchedStandardNames = new Set(
    filtered.standards
      .filter((entry) => entry.target.kind === 'standard')
      .map((entry) => entryName(entry)),
  );
  const metricBranches = groups.metrics.flatMap((metricEntry): OntologyMetricBranch[] => {
    if (metricEntry.target.kind !== 'metric') {
      return [];
    }
    const metricName = metricEntry.target.name;
    const metric = model.metrics.find((item) => item.name === metricName);
    if (!metric) {
      return [];
    }
    const standards = [...new Set(metric.judgedBy)].flatMap((name) => {
      const entry = standardById.get(name);
      return entry ? [entry] : [];
    });
    const metricMatches = matchedMetricNames.has(metric.name);
    const visibleStandards = metricMatches || !searching
      ? standards
      : standards.filter((entry) => matchedStandardNames.has(entryName(entry)));
    if (searching && !metricMatches && visibleStandards.length === 0) {
      return [];
    }
    return [
      {
        metricEntry,
        standards: visibleStandards,
        totalStandards: standards.length,
      },
    ];
  });

  const referencedStandards = new Set(
    model.metrics.flatMap((metric) => metric.judgedBy),
  );
  const unlinkedStandards = groups.standards.filter((entry) => {
    if (entry.target.kind !== 'standard' || referencedStandards.has(entry.target.name)) {
      return false;
    }
    return !searching || matchedStandardNames.has(entry.target.name);
  });

  const classNames = new Set(model.classes.map((item) => item.name));
  const matchedIndividualNames = new Set(
    filtered.individuals
      .filter((entry) => entry.target.kind === 'individual')
      .map((entry) => entryName(entry)),
  );
  const unlinkedIndividuals = groups.individuals.filter((entry) => {
    if (entry.target.kind !== 'individual') {
      return false;
    }
    const typeRef = typeByIndividual.get(entry.target.name);
    if (typeRef && classNames.has(typeRef)) {
      return false;
    }
    return !searching || matchedIndividualNames.has(entry.target.name);
  });

  return {
    classBranches,
    metricBranches,
    unlinkedStandards,
    unlinkedIndividuals,
  };
}

export function isSameEntityTarget(
  left: OntologyEntityTarget | null,
  right: OntologyEntityTarget | null,
): boolean {
  if (!left || !right) {
    return left === right;
  }
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === 'ontology' && right.kind === 'ontology') {
    return true;
  }
  if (left.kind === 'relationship' && right.kind === 'relationship') {
    return left.id === right.id;
  }
  if (left.kind === 'property' && right.kind === 'property') {
    return left.owner === right.owner && left.name === right.name;
  }
  if (left.kind === 'function' && right.kind === 'function') {
    return left.owner === right.owner && left.name === right.name;
  }
  if (left.kind === 'metric' && right.kind === 'metric') {
    return left.name === right.name;
  }
  if (left.kind === 'standard' && right.kind === 'standard') {
    return left.name === right.name;
  }
  if (left.kind === 'individual' && right.kind === 'individual') {
    return left.name === right.name;
  }
  if (left.kind === 'class' && right.kind === 'class') {
    return left.name === right.name;
  }
  return false;
}
