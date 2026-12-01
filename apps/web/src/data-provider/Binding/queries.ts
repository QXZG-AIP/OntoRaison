import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseMutationResult, QueryObserverResult } from '@tanstack/react-query';
import type {
  TUpdateOntologyBindingVariables,
  TCreateOntologyBindingVariables,
  TOntologyBindingListResponse,
  TOntologyBindingResponse,
} from '@ontology/shared';
import { api } from '~/api/client';
import { MutationKeys, QueryKeys } from '~/shims/data-provider';

function bindingsPath(ontologyId: string): string {
  return `/ontologies/${encodeURIComponent(ontologyId)}/bindings`;
}

export function ontologyBindingsQueryKey(ontologyId: string, version: string) {
  return [QueryKeys.ontologyBindings, ontologyId, version] as const;
}

/**
 * Reads the binding list cached for one ontology version.
 * Does not request the API; call {@link fetchOntologyBindingsOnce} first.
 */
export function useGetOntologyBindingsQuery(
  ontologyId: string | null | undefined,
  version: string,
): QueryObserverResult<TOntologyBindingListResponse> {
  return useQuery<TOntologyBindingListResponse>(
    ontologyBindingsQueryKey(ontologyId ?? '', version),
    async () =>
      (await api.get<TOntologyBindingListResponse>(bindingsPath(ontologyId as string))).data,
    {
      enabled: false,
      staleTime: Infinity,
      cacheTime: 60 * 60 * 1000,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
}

/** One request per ontology version. Cached results, including an empty list, are reused until refresh. */
const bindingRequests = new Map<string, Promise<TOntologyBindingListResponse>>();

export async function fetchOntologyBindingsOnce(
  queryClient: QueryClient,
  ontologyId: string,
  version: string,
  options?: { refresh?: boolean },
): Promise<TOntologyBindingListResponse> {
  const key = ontologyBindingsQueryKey(ontologyId, version);
  const cached = queryClient.getQueryData<TOntologyBindingListResponse>(key);
  if (!options?.refresh && cached) {
    return cached;
  }
  const requestKey = `${ontologyId}\n${version}`;
  const pending = bindingRequests.get(requestKey);
  if (pending) {
    return pending;
  }
  const request = api
    .get<TOntologyBindingListResponse>(bindingsPath(ontologyId))
    .then((response) => {
      queryClient.setQueryData(key, response.data);
      return response.data;
    })
    .finally(() => {
      bindingRequests.delete(requestKey);
    });
  bindingRequests.set(requestKey, request);
  return request;
}

export function useCreateOntologyBindingMutation(): UseMutationResult<
  TOntologyBindingResponse,
  Error,
  TCreateOntologyBindingVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.createOntologyBinding],
    async ({ ontologyId, content }) =>
      (await api.post<TOntologyBindingResponse>(bindingsPath(ontologyId), { content })).data,
    {
      onSuccess: (result) => {
        queryClient.setQueriesData<TOntologyBindingListResponse>(
          [QueryKeys.ontologyBindings, result.binding.ontologyId],
          (current) => {
            if (!current) {
              return { bindings: [result.binding] };
            }
            const exists = current.bindings.some((item) => item.id === result.binding.id);
            return {
              bindings: exists
                ? current.bindings.map((item) =>
                    item.id === result.binding.id ? result.binding : item,
                  )
                : [...current.bindings, result.binding],
            };
          },
        );
      },
    },
  );
}

export function useUpdateOntologyBindingMutation(): UseMutationResult<
  TOntologyBindingResponse,
  Error,
  TUpdateOntologyBindingVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.updateOntologyBinding],
    async ({ ontologyId, bindingId, ...body }) =>
      (
        await api.put<TOntologyBindingResponse>(
          `${bindingsPath(ontologyId)}/${encodeURIComponent(bindingId)}`,
          body,
        )
      ).data,
    {
      onSuccess: (result) => {
        queryClient.setQueriesData<TOntologyBindingListResponse>(
          [QueryKeys.ontologyBindings, result.binding.ontologyId],
          (current) =>
            current && {
              bindings: current.bindings.map((item) =>
                item.id === result.binding.id ? result.binding : item,
              ),
            },
        );
      },
    },
  );
}
