import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '~/api/client';
import { useOntologyRemoteSync } from './remoteSync';

const ontology = {
  id: 'o1',
  slug: 'test',
  displayName: 'Test',
  ontologyKey: 'test',
  version: '1.0.0',
  description: '',
  content: 'ontology: a\n# remote\n',
  contentBytes: 10,
  revision: 2,
  appliedVersionNumber: null,
  stats: { classCount: 0, relationshipCount: 0 },
  source: 'manual' as const,
  products: [],
  productCount: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const binding = {
  id: 'b1',
  ontologyId: 'o1',
  bindingKey: 'b1',
  boundOntology: 'test',
  boundOntologyVersion: '1.0.0',
  description: '',
  content: 'binding: b\n# remote\n',
  revision: 3,
};

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useOntologyRemoteSync', () => {
  it('applies binding-only changes silently when clean', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 1, bindingRevision: 4 } };
      }
      if (path === '/ontologies/o1') return { data: { ontology } };
      if (path === '/ontologies/o1/bindings') {
        return { data: { bindings: [{ ...binding, revision: 4 }] } };
      }
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    const onBeforeApply = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply,
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(applyRemote).toHaveBeenCalledTimes(1));
    expect(applyRemote.mock.calls[0][1]).toMatchObject({ id: 'b1' });
    expect(onRemoteChange).not.toHaveBeenCalled();
    expect(onBeforeApply).not.toHaveBeenCalled();
  });

  it('reports a conflict instead of applying when local edits exist', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 2, bindingRevision: 3 } };
      }
      if (path === '/ontologies/o1') return { data: { ontology } };
      if (path === '/ontologies/o1/bindings') return { data: { bindings: [binding] } };
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: true,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(onRemoteChange).toHaveBeenCalledTimes(1));
    expect(applyRemote).not.toHaveBeenCalled();
  });

  it('does not fetch the full document when neither revision moved', async () => {
    vi.useFakeTimers();
    const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 1, bindingRevision: 3 } };
      }
      throw new Error(path);
    });
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote: vi.fn(),
          onRemoteChange: vi.fn(),
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/ontologies/o1/revision']);
  });

  it('treats a missing bindingRevision as zero instead of a false conflict', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 2 } };
      }
      if (path === '/ontologies/o1') return { data: { ontology } };
      if (path === '/ontologies/o1/bindings') return { data: { bindings: [] } };
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 0,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(applyRemote).toHaveBeenCalledTimes(1));
    expect(onRemoteChange).not.toHaveBeenCalled();
  });

  it('reports a conflict when only the binding has local edits', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 2, bindingRevision: 3 } };
      }
      if (path === '/ontologies/o1') return { data: { ontology } };
      if (path === '/ontologies/o1/bindings') return { data: { bindings: [binding] } };
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: true,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 2,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(onRemoteChange).toHaveBeenCalledTimes(1));
    expect(applyRemote).not.toHaveBeenCalled();
  });

  it('keeps local state when the revision request fails', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockRejectedValue(new Error('revision failed'));
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 0,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    expect(applyRemote).not.toHaveBeenCalled();
    expect(onRemoteChange).not.toHaveBeenCalled();
  });

  it('reports a detail failure instead of applying partial data', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 2, bindingRevision: 3 } };
      }
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onDetailError = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange: vi.fn(),
          onBeforeApply: vi.fn(),
          onDetailError,
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(onDetailError).toHaveBeenCalledTimes(1));
    expect(applyRemote).not.toHaveBeenCalled();
  });

  it('reports a binding failure instead of applying a mismatched ontology', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 2, bindingRevision: 3 } };
      }
      if (path === '/ontologies/o1') return { data: { ontology } };
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onDetailError = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange: vi.fn(),
          onBeforeApply: vi.fn(),
          onDetailError,
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(onDetailError).toHaveBeenCalledTimes(1));
    expect(applyRemote).not.toHaveBeenCalled();
  });

  it('ignores another binding moving when the paired binding is unchanged', async () => {
    vi.useFakeTimers();
    const paired = { ...binding, id: 'b1', revision: 2 };
    const sibling = { ...binding, id: 'b2', revision: 7 };
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 1, bindingRevision: 7 } };
      }
      if (path === '/ontologies/o1/bindings') {
        return { data: { bindings: [paired, sibling] } };
      }
      throw new Error(path);
    });
    const applyRemote = vi.fn();
    const onRemoteChange = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 2,
          currentOntology: ontology,
          applyRemote,
          onRemoteChange,
          onBeforeApply: vi.fn(),
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(3100);
    expect(applyRemote).not.toHaveBeenCalled();
    expect(onRemoteChange).not.toHaveBeenCalled();
  });

  it('surfaces a binding-only failure once per baseline', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies/o1/revision') {
        return { data: { id: 'o1', revision: 1, bindingRevision: 4 } };
      }
      throw new Error(path);
    });
    const onDetailError = vi.fn();
    renderHook(
      () =>
        useOntologyRemoteSync({
          ontologyId: 'o1',
          enabled: true,
          dirty: false,
          bindingDirty: false,
          saving: false,
          savedRevision: 1,
          savedBindingRevision: 3,
          currentOntology: ontology,
          applyRemote: vi.fn(),
          onRemoteChange: vi.fn(),
          onBeforeApply: vi.fn(),
          onDetailError,
        }),
      { wrapper },
    );
    await vi.advanceTimersByTimeAsync(6100);
    await vi.waitFor(() => expect(onDetailError).toHaveBeenCalledTimes(1));
  });
});
