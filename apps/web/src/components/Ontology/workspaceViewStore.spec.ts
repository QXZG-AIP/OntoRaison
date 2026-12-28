import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGraphLayout, saveGraphLayout } from './layoutStore';
import {
  applyViewport,
  createViewportWriter,
  loadGraphViewport,
  loadSidebarCollapsed,
  loadWorkspaceView,
  sanitizeViewport,
  saveGraphViewport,
  saveSidebarCollapsed,
  saveWorkspaceView,
} from './workspaceViewStore';

const key = { ontologyId: 'o1', graphLayer: 'product' as const, activeProductId: 'p1' };

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

beforeEach(() => localStorage.clear());

describe('workspace view store', () => {
  it('round-trips view state per ontology', () => {
    saveWorkspaceView('o1', {
      mode: 'products',
      textTab: 'binding',
      graphLayer: 'product',
      activeProductId: 'p1',
      activeDomain: null,
      metricLayer: 'related',
    });
    expect(loadWorkspaceView('o1')).toMatchObject({ mode: 'products', activeProductId: 'p1' });
    expect(loadWorkspaceView('o2')).toBeNull();
  });

  it('ignores corrupt view state', () => {
    localStorage.setItem('ontology_view:v1:o1', '{bad');
    expect(loadWorkspaceView('o1')).toBeNull();
  });

  it('persists sidebar collapsed globally', () => {
    expect(loadSidebarCollapsed()).toBe(false);
    saveSidebarCollapsed(true);
    expect(loadSidebarCollapsed()).toBe(true);
  });
});

describe('graph viewport', () => {
  it('round-trips viewport per ontology, layer and product', () => {
    saveGraphViewport(key, { zoom: 1.5, tx: -20, ty: 30 });
    expect(loadGraphViewport(key)).toEqual({ zoom: 1.5, tx: -20, ty: 30 });
    expect(loadGraphViewport({ ...key, activeProductId: 'p2' })).toBeNull();
  });

  it('drops non-finite values and clamps zoom', () => {
    expect(sanitizeViewport({ zoom: Number.NaN, tx: 0, ty: 0 })).toBeNull();
    expect(sanitizeViewport({ zoom: 99, tx: 1, ty: 2 })).toEqual({ zoom: 2.5, tx: 1, ty: 2 });
    expect(sanitizeViewport({ zoom: 0.01, tx: 1, ty: 2 })).toEqual({ zoom: 0.15, tx: 1, ty: 2 });
  });

  it('does not throw when storage is unavailable', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('disabled');
    });
    expect(() => saveGraphViewport(key, { zoom: 1, tx: 0, ty: 0 })).not.toThrow();
  });

  it('debounces rapid viewport writes to one per window', async () => {
    vi.useFakeTimers();
    const writer = createViewportWriter(key, 200);
    for (let index = 0; index < 30; index += 1) {
      writer.push({ zoom: 1, tx: index, ty: index });
    }
    await vi.advanceTimersByTimeAsync(199);
    expect(localStorage.getItem('ontology_graph_viewport:v1:o1:product:p1')).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(localStorage.getItem('ontology_graph_viewport:v1:o1:product:p1')).toContain('"tx":29');
    vi.useRealTimers();
  });
});

describe('applyViewport', () => {
  it('restores a stored viewport instead of fitting', () => {
    const graph = { zoomTo: vi.fn(), translate: vi.fn() };
    const viewport = sanitizeViewport({ zoom: 1.5, tx: -20, ty: 30 });
    expect(applyViewport(graph, viewport)).toBe(true);
    expect(graph.zoomTo).toHaveBeenCalledWith(1.5);
    expect(graph.translate).toHaveBeenCalledWith(-20, 30);
  });

  it('does nothing without a viewport', () => {
    const graph = { zoomTo: vi.fn(), translate: vi.fn() };
    expect(applyViewport(graph, null)).toBe(false);
    expect(graph.zoomTo).not.toHaveBeenCalled();
  });

  it('restores 500 node positions within the performance budget', () => {
    const positions = new Map<string, { x: number; y: number }>();
    for (let index = 0; index < 500; index += 1) {
      positions.set(`class:${index}`, { x: index * 10, y: index * 5 });
    }
    saveGraphLayout(key, positions);
    const started = performance.now();
    const loaded = loadGraphLayout(key);
    expect(loaded.size).toBe(500);
    expect(performance.now() - started).toBeLessThan(100);
  });
});
