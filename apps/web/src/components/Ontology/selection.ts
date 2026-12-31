import type { GraphSelection } from './Inspector';
import type { OntologyModel } from './model';
import type { OntologyEntityTarget } from './graphTypes';

export function selectionForTarget(
  target: OntologyEntityTarget,
  model: OntologyModel,
): GraphSelection | null {
  if (target.kind === 'ontology') {
    return { kind: 'ontology', value: model.metadata };
  }
  if (target.kind === 'class') {
    const value = model.classes.find((item) => item.name === target.name);
    return value ? { kind: 'class', value } : null;
  }
  if (target.kind === 'property') {
    const value = model.properties.find(
      (item) => item.owner === target.owner && item.name === target.name,
    );
    return value ? { kind: 'property', value } : null;
  }
  if (target.kind === 'relationship') {
    const value = model.relationships.find((item) => item.id === target.id);
    return value ? { kind: 'relationship', value } : null;
  }
  if (target.kind === 'function') {
    const value = model.functions.find(
      (item) => item.owner === target.owner && item.name === target.name,
    );
    return value ? { kind: 'function', value } : null;
  }
  if (target.kind === 'metric') {
    const value = model.metrics.find((item) => item.name === target.name);
    return value ? { kind: 'metric', value } : null;
  }
  if (target.kind === 'standard') {
    const value = model.standards.find((item) => item.name === target.name);
    return value ? { kind: 'standard', value } : null;
  }
  if (target.kind === 'individual') {
    const value = model.individuals.find((item) => item.name === target.name);
    return value ? { kind: 'individual', value } : null;
  }
  return null;
}

export function resolveSelectedOntologyId(
  ontologyIds: readonly string[],
  storedId: string | null,
  requestedId: string | null,
): string | null {
  const requested = requestedId?.trim() ?? '';
  // An explicit deep link is authoritative. The sidebar list is eventually
  // consistent (agents can create ontologies outside the editor and the list
  // refreshes on an interval), so a requested id missing from `ontologyIds`
  // must never silently fall back to another ontology — the detail query
  // decides whether the requested document exists.
  if (requested) {
    return requested;
  }
  const stored = storedId?.trim() ?? '';
  if (stored && ontologyIds.includes(stored)) {
    return stored;
  }
  return ontologyIds[0] ?? null;
}

export function searchParamsWithOntology(
  current: URLSearchParams,
  ontologyId: string | null,
): URLSearchParams {
  const next = new URLSearchParams(current);
  if (ontologyId) {
    next.set('ontology', ontologyId);
  } else {
    next.delete('ontology');
  }
  return next;
}
