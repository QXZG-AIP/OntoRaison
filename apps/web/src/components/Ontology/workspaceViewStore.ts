import { layoutStorageSuffix, type LayoutStoreKey } from './layoutStore';

export type WorkspaceViewState = {
  mode: 'text' | 'graph' | 'products';
  textTab: 'ontology' | 'binding';
  graphLayer: 'full' | 'overview' | 'product' | 'domainOverview' | 'domain';
  activeProductId: string | null;
  activeDomain: string | null;
  metricLayer: false | 'related' | 'all';
};

export type GraphViewport = { zoom: number; tx: number; ty: number };

const VIEW_PREFIX = 'ontology_view:v1:';
const VIEWPORT_PREFIX = 'ontology_graph_viewport:v1:';
const SIDEBAR_KEY = 'ontology_sidebar_collapsed';
export const VIEWPORT_MIN_ZOOM = 0.15;
export const VIEWPORT_MAX_ZOOM = 2.5;

const viewKey = (ontologyId: string) => `${VIEW_PREFIX}${ontologyId}`;
const viewportKey = (key: LayoutStoreKey) => `${VIEWPORT_PREFIX}${layoutStorageSuffix(key)}`;

export function loadWorkspaceView(ontologyId: string): WorkspaceViewState | null {
  if (typeof localStorage === 'undefined' || !ontologyId) {
    return null;
  }
  try {
    const raw = localStorage.getItem(viewKey(ontologyId));
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<WorkspaceViewState>;
    if (
      (value.mode === 'text' || value.mode === 'graph' || value.mode === 'products') &&
      (value.textTab === 'ontology' || value.textTab === 'binding') &&
      (value.graphLayer === 'full' ||
        value.graphLayer === 'overview' ||
        value.graphLayer === 'product' ||
        value.graphLayer === 'domainOverview' ||
        value.graphLayer === 'domain') &&
      (value.metricLayer === false || value.metricLayer === 'related' || value.metricLayer === 'all')
    ) {
      return {
        mode: value.mode,
        textTab: value.textTab,
        graphLayer: value.graphLayer,
        activeProductId: typeof value.activeProductId === 'string' ? value.activeProductId : null,
        activeDomain: typeof value.activeDomain === 'string' ? value.activeDomain : null,
        metricLayer: value.metricLayer,
      };
    }
  } catch {
    // ignore
  }
  localStorage.removeItem(viewKey(ontologyId));
  return null;
}

export function saveWorkspaceView(ontologyId: string, state: WorkspaceViewState): void {
  if (typeof localStorage === 'undefined' || !ontologyId) {
    return;
  }
  try {
    localStorage.setItem(viewKey(ontologyId), JSON.stringify(state));
  } catch {
    // best effort
  }
}

export function loadSidebarCollapsed(): boolean {
  if (typeof localStorage === 'undefined') {
    return false;
  }
  return localStorage.getItem(SIDEBAR_KEY) === '1';
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
  } catch {
    // best effort
  }
}

export function sanitizeViewport(value: unknown): GraphViewport | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const candidate = value as Partial<GraphViewport>;
  if (
    typeof candidate.zoom !== 'number' ||
    typeof candidate.tx !== 'number' ||
    typeof candidate.ty !== 'number' ||
    !Number.isFinite(candidate.zoom) ||
    !Number.isFinite(candidate.tx) ||
    !Number.isFinite(candidate.ty)
  ) {
    return null;
  }
  return {
    zoom: Math.min(VIEWPORT_MAX_ZOOM, Math.max(VIEWPORT_MIN_ZOOM, candidate.zoom)),
    tx: candidate.tx,
    ty: candidate.ty,
  };
}

export function loadGraphViewport(key: LayoutStoreKey): GraphViewport | null {
  if (typeof localStorage === 'undefined' || !key.ontologyId) {
    return null;
  }
  try {
    const raw = localStorage.getItem(viewportKey(key));
    return raw ? sanitizeViewport(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveGraphViewport(key: LayoutStoreKey, viewport: GraphViewport): void {
  if (typeof localStorage === 'undefined' || !key.ontologyId) {
    return;
  }
  try {
    localStorage.setItem(viewportKey(key), JSON.stringify(viewport));
  } catch {
    // best effort
  }
}

export function applyViewport(
  graph: { zoomTo: (zoom: number) => void; translate: (tx: number, ty: number) => void },
  viewport: GraphViewport | null,
): boolean {
  if (!viewport) {
    return false;
  }
  graph.zoomTo(viewport.zoom);
  graph.translate(viewport.tx, viewport.ty);
  return true;
}

export type ViewportWriter = {
  push: (viewport: GraphViewport) => void;
  flush: () => void;
};

/** Coalesce scale/translate events into one storage write per window. */
export function createViewportWriter(key: LayoutStoreKey, delay = 200): ViewportWriter {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: GraphViewport | null = null;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (pending) {
      saveGraphViewport(key, pending);
      pending = null;
    }
  };
  return {
    push(viewport: GraphViewport) {
      pending = viewport;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (pending) {
          saveGraphViewport(key, pending);
          pending = null;
        }
      }, delay);
    },
    flush,
  };
}
