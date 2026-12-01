import { parseOntology } from './model';

export type ReuseRelation = {
  id: string;
  from: string;
  to: string;
  name: string;
};

/** Relations whose both endpoints are in the selected class set. */
export function relationsAmongClasses(
  source: string,
  entityNames: string[],
): ReuseRelation[] {
  const selected = new Set(entityNames);
  if (selected.size < 2) {
    return [];
  }
  const model = parseOntology(source);
  return model.relationships
    .filter(
      (rel) =>
        rel.kind === 'relationship' && selected.has(rel.from) && selected.has(rel.to),
    )
    .map((rel) => ({
      id: rel.id,
      from: rel.from,
      to: rel.to,
      name: rel.displayName || rel.name,
    }));
}

export function classNameFromNodeId(nodeId: string): string | null {
  const prefix = 'ontology-class:';
  if (!nodeId.startsWith(prefix)) {
    return null;
  }
  try {
    return decodeURIComponent(nodeId.slice(prefix.length));
  } catch {
    return nodeId.slice(prefix.length);
  }
}
