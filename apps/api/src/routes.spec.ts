import { describe, expect, it } from 'vitest';
import type { Router } from 'express';
import { createApiRouter } from './routes.js';
import { createOntologyDocumentHandlers } from './modules/ontology/documentHandlers.js';
import { createBindingHandlers } from './modules/binding/handlers.js';

type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
  regexp?: RegExp;
};

function mountPath(layer: Layer): string {
  const source = layer.regexp?.source ?? '';
  const match = source.match(/\\\/([A-Za-z0-9_-]+)/);
  return match ? `/${match[1]}` : '';
}

function joinPath(prefix: string, path: string): string {
  const joined = `${prefix}${path}`.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  return joined || '/';
}

function collect(router: { stack: Layer[] }, prefix = ''): string[] {
  const routes: string[] = [];
  for (const layer of router.stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        routes.push(`${method.toUpperCase()} ${joinPath(prefix, layer.route.path)}`);
      }
      continue;
    }
    if (layer.handle?.stack) {
      routes.push(...collect({ stack: layer.handle.stack }, `${prefix}${mountPath(layer)}`));
    }
  }
  return routes;
}

describe('validate HTTP routes', () => {
  it('does not register ontology or binding validate endpoints', () => {
    const routes = collect(createApiRouter() as unknown as Router & { stack: Layer[] });
    expect(routes).not.toContain('POST /ontologies/validate');
    expect(routes).not.toContain('POST /ontologies/:id/bindings/validate');
    expect(routes).toContain('POST /ontologies');
    expect(routes).toContain('POST /ontologies/:id/versions');
    expect(routes).toContain('GET /ontologies/:id/versions/latest');
    expect(routes).toContain('POST /ontologies/:id/publish');
    expect(routes).toContain('PUT /ontologies/:id/draft');
    expect(routes).toContain('POST /ontologies/:id/bindings');
    expect(routes).toContain('POST /ontologies/:id/bindings/from-datasource');
  });

  it('does not expose validate-only handlers', () => {
    expect(createOntologyDocumentHandlers()).not.toHaveProperty('validate');
    expect(createBindingHandlers()).not.toHaveProperty('validate');
  });

  it('mounts the analysis router with mergeParams so :id reaches handlers', () => {
    // Regression: `router.use('/ontologies/:id/analyses', analysisRouter)`
    // without `mergeParams: true` leaves `req.params.id` undefined inside the
    // mounted router, so every analysis endpoint 404s as "Ontology not found"
    // while all unit tests (which call the service layer directly) stay green.
    const router = createApiRouter() as unknown as {
      stack: (Layer & { handle?: { mergeParams?: boolean } })[];
    };
    const analysisLayer = router.stack.find(
      (layer) => layer.regexp?.source.includes('analyses') === true,
    );
    expect(analysisLayer).toBeDefined();
    expect(analysisLayer?.handle?.mergeParams).toBe(true);
  });
});
