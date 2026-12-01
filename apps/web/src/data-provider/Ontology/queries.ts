import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, QueryObserverResult } from '@tanstack/react-query';
import type {
  TCreateOntologyVariables,
  TOntologyBinding,
  TOntologyBindingListResponse,
  TOntologyListResponse,
  TOntologyResponse,
  TOntologyVersionListResponse,
  TOntologyVersionResponse,
  TUpdateOntologyVariables,
} from '@ontology/shared';
import { api } from '~/api/client';
import { MutationKeys, QueryKeys } from '~/shims/data-provider';

/** Agents may create documents outside this editor; keep the sidebar list fresh. */
export const ONTOLOGY_LIST_REFRESH_MS = 3000;

export function useGetOntologiesQuery(
  enabled = true,
): QueryObserverResult<TOntologyListResponse> {
  return useQuery<TOntologyListResponse>(
    [QueryKeys.ontologies],
    async () => (await api.get<TOntologyListResponse>('/ontologies')).data,
    {
      enabled,
      refetchOnWindowFocus: false,
      refetchInterval: enabled ? ONTOLOGY_LIST_REFRESH_MS : false,
      // Background ticks flip `isFetching`; don't rebuild the workspace unless
      // the list itself changed. Status/error still drive loading and retry UI.
      notifyOnChangeProps: ['data', 'status', 'error'],
    },
  );
}

export function useGetOntologyQuery(
  id: string | null,
  enabled = true,
): QueryObserverResult<TOntologyResponse> {
  return useQuery<TOntologyResponse>(
    [QueryKeys.ontology, id],
    async () => (await api.get<TOntologyResponse>(`/ontologies/${id}`)).data,
    {
      enabled: enabled && !!id,
      refetchOnWindowFocus: false,
    },
  );
}

export function useCreateOntologyMutation(): UseMutationResult<
  TOntologyResponse,
  Error,
  TCreateOntologyVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.createOntology],
    async (payload) => (await api.post<TOntologyResponse>('/ontologies', payload)).data,
    {
      onSuccess: () => {
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
      },
    },
  );
}

export function useUpdateOntologyMutation(): UseMutationResult<
  TOntologyResponse,
  Error,
  TUpdateOntologyVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.updateOntology],
    async ({ id, ...body }) =>
      (await api.put<TOntologyResponse>(`/ontologies/${id}`, body)).data,
    {
      onSuccess: (result, variables) => {
        queryClient.setQueryData([QueryKeys.ontology, result.ontology.id], result);
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
        if (variables.recordVersion) {
          void queryClient.invalidateQueries([QueryKeys.ontologyVersions, result.ontology.id]);
        }
      },
    },
  );
}

export function usePublishOntologyMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ['publishOntology'],
    async ({ id, draftOnly, ...body }: Omit<TUpdateOntologyVariables, 'recordVersion'> & {
      draftOnly?: boolean;
      binding: { content: string; id?: string; expectedRevision?: number } | null;
    }) => {
      type Result = TOntologyResponse & Partial<TOntologyVersionResponse> & { binding: TOntologyBinding | null };
      const path = `/ontologies/${encodeURIComponent(id)}`;
      return draftOnly
        ? (await api.put<Result>(`${path}/draft`, body)).data
        : (await api.post<Result>(`${path}/publish`, body)).data;
    },
    {
      onSuccess: (result) => {
        const { ontology } = result;
        const binding = result.binding;
        if (binding) {
          queryClient.setQueriesData<TOntologyBindingListResponse>(
            [QueryKeys.ontologyBindings, ontology.id],
            (current) => current && ({
              ...current,
              bindings: current.bindings.some((item) => item.id === binding.id)
                ? current.bindings.map((item) => item.id === binding.id ? binding : item)
                : [...current.bindings, binding],
            }),
          );
        }
        queryClient.setQueryData([QueryKeys.ontology, ontology.id], { ontology });
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
        if (result.version) {
          void queryClient.invalidateQueries([QueryKeys.ontologyVersions, ontology.id]);
        }
      },
    },
  );
}

export function useGetOntologyVersionsQuery(
  id: string | null,
  enabled = true,
): QueryObserverResult<TOntologyVersionListResponse> {
  return useQuery<TOntologyVersionListResponse>(
    [QueryKeys.ontologyVersions, id],
    async () =>
      (await api.get<TOntologyVersionListResponse>(`/ontologies/${id}/versions`)).data,
    {
      enabled: enabled && !!id,
      refetchOnWindowFocus: false,
    },
  );
}

export async function fetchOntologyVersion(
  id: string,
  versionNumber: number,
): Promise<TOntologyVersionResponse> {
  const response = await api.get<TOntologyVersionResponse>(
    `/ontologies/${id}/versions/${versionNumber}`,
  );
  return response.data;
}

export function useDeleteOntologyMutation(): UseMutationResult<{ deleted: true }, Error, string> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.deleteOntology],
    async (id) => (await api.delete<{ deleted: true }>(`/ontologies/${id}`)).data,
    {
      onSuccess: (_result, id) => {
        queryClient.removeQueries([QueryKeys.ontology, id]);
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
      },
    },
  );
}

/** Pins the current content as the version agents should use. */
export function useApplyOntologyMutation(): UseMutationResult<
  TOntologyResponse,
  Error,
  {
    id: string;
    content: string;
    expectedRevision: number;
    products?: TOntologyResponse['ontology']['products'];
  }
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.applyOntology],
    async ({ id, ...body }) =>
      (await api.post<TOntologyResponse>(`/ontologies/${id}/apply`, body)).data,
    {
      onSuccess: (result) => {
        queryClient.setQueryData([QueryKeys.ontology, result.ontology.id], result);
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
        void queryClient.invalidateQueries([QueryKeys.ontologyVersions, result.ontology.id]);
      },
    },
  );
}
