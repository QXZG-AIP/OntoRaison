import type { OntologyVisualPosition } from './layout';

const STORAGE_PREFIX = 'ontology_graph_layout:v2:';
const LEGACY_PREFIX = 'ontology_graph_layout:v1:';

export type LayoutStoreKey = {
  ontologyId: string;
  graphLayer: string;
  activeProductId?: string | null;
  activeDomain?: string | null;
};

export function layoutStorageSuffix(key: LayoutStoreKey): string {
  const product = key.activeProductId?.trim() || '-';
  const domain = key.activeDomain?.trim() ? encodeURIComponent(key.activeDomain.trim()) : null;
  return domain
    ? `${key.ontologyId}:${key.graphLayer}:${product}:${domain}`
    : `${key.ontologyId}:${key.graphLayer}:${product}`;
}

function storageKey(key: LayoutStoreKey): string {
  return `${STORAGE_PREFIX}${layoutStorageSuffix(key)}`;
}

/** Metric and standard nodes are re-anchored; v1 stored them in a column. */
function isReanchoredNode(id: string): boolean {
  return id.startsWith('ontology-metric:') || id.startsWith('ontology-standard:');
}

function readPositions(raw: string | null, dropAnchored: boolean): Map<string, OntologyVisualPosition> {
  if (!raw) {
    return new Map();
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, { x?: unknown; y?: unknown }>;
    const result = new Map<string, OntologyVisualPosition>();
    for (const [id, value] of Object.entries(parsed)) {
      if (dropAnchored && isReanchoredNode(id)) {
        continue;
      }
      if (
        typeof value?.x === 'number' &&
        Number.isFinite(value.x) &&
        typeof value?.y === 'number' &&
        Number.isFinite(value.y)
      ) {
        result.set(id, { x: value.x, y: value.y });
      }
    }
    return result;
  } catch {
    return new Map();
  }
}

export function loadGraphLayout(key: LayoutStoreKey): Map<string, OntologyVisualPosition> {
  if (!key.ontologyId || typeof localStorage === 'undefined') {
    return new Map();
  }
  const current = readPositions(localStorage.getItem(storageKey(key)), false);
  if (current.size > 0) {
    return current;
  }
  return readPositions(localStorage.getItem(`${LEGACY_PREFIX}${layoutStorageSuffix(key)}`), true);
}

export function saveGraphLayout(
  key: LayoutStoreKey,
  positions: ReadonlyMap<string, OntologyVisualPosition>,
): void {
  if (!key.ontologyId || typeof localStorage === 'undefined') {
    return;
  }
  const payload: Record<string, OntologyVisualPosition> = {};
  for (const [id, position] of positions) {
    payload[id] = { x: position.x, y: position.y };
  }
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(payload));
  } catch {
    // Quota / private mode — layout persistence is best-effort.
  }
}

export function clearGraphLayout(key: LayoutStoreKey): void {
  if (!key.ontologyId || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.removeItem(storageKey(key));
    localStorage.removeItem(`${LEGACY_PREFIX}${layoutStorageSuffix(key)}`);
  } catch {
    // ignore
  }
}
