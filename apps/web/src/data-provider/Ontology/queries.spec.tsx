import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TOntologyListItem, TOntologyListResponse } from '@ontology/shared';
import { api } from '~/api/client';
import { ONTOLOGY_LIST_REFRESH_MS, useGetOntologiesQuery } from './queries';

const createdOntology: TOntologyListItem = {
  id: 'ont_new',
  slug: 'new',
  displayName: 'New',
  ontologyKey: 'new',
  version: '1.0.0',
  description: '',
  revision: 1,
  appliedVersionNumber: null,
  stats: { classCount: 0, relationshipCount: 0 },
  source: 'manual',
  productCount: 0,
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useGetOntologiesQuery', () => {
  it('polls the list so documents written outside the editor appear', async () => {
    vi.useFakeTimers();
    let response: TOntologyListResponse = { ontologies: [] };
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path !== '/ontologies') {
        throw new Error(`Unexpected request to ${path}`);
      }
      return { data: response };
    });

    const { result } = renderHook(() => useGetOntologiesQuery(), {
      wrapper: createWrapper(),
    });
    await vi.waitFor(() => expect(result.current.data).toEqual({ ontologies: [] }));

    response = { ontologies: [createdOntology] };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONTOLOGY_LIST_REFRESH_MS);
    });

    await vi.waitFor(() => expect(result.current.data).toEqual(response));
  });

  it('keeps the last list when a background refresh fails', async () => {
    vi.useFakeTimers();
    let failing = false;
    const response: TOntologyListResponse = { ontologies: [createdOntology] };
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path !== '/ontologies') {
        throw new Error(`Unexpected request to ${path}`);
      }
      if (failing) {
        throw new Error('offline');
      }
      return { data: response };
    });

    const { result } = renderHook(() => useGetOntologiesQuery(), {
      wrapper: createWrapper(),
    });
    await vi.waitFor(() => expect(result.current.data).toEqual(response));

    failing = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONTOLOGY_LIST_REFRESH_MS);
    });

    await vi.waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toEqual(response);
  });
});
