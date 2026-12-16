import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, QueryObserverResult } from '@tanstack/react-query';
import type {
  TCreateOntologyVariables,
  TOntologyBinding,
  TOntologyBindingListResponse,
  TOntologyConfirmation,
  TOntologyConfirmationListResponse,
  TOntologyListResponse,
  TOntologyResponse,
  TOntologyVersionDiffResponse,
  TOntologyVersionListResponse,
  TOntologyVersionResponse,
  TSyncConfirmationsVariables,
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

/** 本体口径核对（确认）记录；只读消费后端已生成的确认状态。 */
export function useGetOntologyConfirmationsQuery(
  id: string | null,
  enabled = true,
): QueryObserverResult<TOntologyConfirmationListResponse> {
  return useQuery<TOntologyConfirmationListResponse>(
    [QueryKeys.ontologyConfirmations, id],
    async () =>
      (await api.get<TOntologyConfirmationListResponse>(`/ontologies/${id}/confirmations`)).data,
    {
      enabled: enabled && !!id,
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * 手动切换某条口径的核验状态：已核验→撤销，待核验→确认。成功后刷新该本体的
 * 确认列表，画布与详情面板的进度随之更新。
 */
export function useToggleCaliberConfirmationMutation(): UseMutationResult<
  TOntologyConfirmation,
  Error,
  { ontologyId: string; unitId: string; confirmed: boolean }
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.toggleCaliberConfirmation],
    async ({ ontologyId, unitId, confirmed }) =>
      (
        await api.post<{ confirmation: TOntologyConfirmation }>(
          `/ontologies/${ontologyId}/confirmations/${unitId}/${confirmed ? 'confirm' : 'unconfirm'}`,
        )
      ).data.confirmation,
    {
      onSuccess: (_result, variables) => {
        void queryClient.invalidateQueries([
          QueryKeys.ontologyConfirmations,
          variables.ontologyId,
        ]);
      },
    },
  );
}

/**
 * 批量同步口径核验单元：补建 / 重建 / 更新核验基础。全量 upsert——未改动的
 * 已确认单元保留原状态，改动的自动降级，消失的进孤儿池。成功后刷新确认列表。
 */
export function useSyncCaliberConfirmationsMutation(): UseMutationResult<
  TOntologyConfirmationListResponse,
  Error,
  TSyncConfirmationsVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.syncCaliberConfirmations],
    async ({ ontologyId, units, sourceSession }) =>
      (
        await api.put<TOntologyConfirmationListResponse>(
          `/ontologies/${ontologyId}/confirmations`,
          { units, sourceSession },
        )
      ).data,
    {
      onSuccess: (_result, variables) => {
        void queryClient.invalidateQueries([
          QueryKeys.ontologyConfirmations,
          variables.ontologyId,
        ]);
      },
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
      onSuccess: (result) => {
        queryClient.setQueryData([QueryKeys.ontology, result.ontology.id], result);
        void queryClient.invalidateQueries([QueryKeys.ontologies]);
        void queryClient.invalidateQueries([QueryKeys.ontologyVersions, result.ontology.id]);
      },
    },
  );
}

export function useSaveOntologyVersionMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ['saveOntologyVersion'],
    async ({ id, ...body }: Omit<TUpdateOntologyVariables, 'recordVersion'> & {
      changeDescription?: string;
      binding: { content: string; id?: string; expectedRevision?: number } | null;
    }) => {
      type Result = TOntologyResponse & TOntologyVersionResponse & { binding: TOntologyBinding | null };
      const path = `/ontologies/${encodeURIComponent(id)}`;
      return (await api.post<Result>(`${path}/versions`, { ...body, source: 'manual' })).data;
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
        // 保存新版本可能伴随口径内容变更，重新拉取确认记录让核验进度与最新口径对齐。
        void queryClient.invalidateQueries([QueryKeys.ontologyConfirmations, ontology.id]);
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

/**
 * Two saved versions side by side for diffing. Read-only, so it only needs the
 * ontology id and both numbers; the API normalizes both bodies.
 */
export function useGetOntologyVersionDiffQuery(
  id: string | null,
  version: number | null,
  against: number | null,
): QueryObserverResult<TOntologyVersionDiffResponse> {
  return useQuery<TOntologyVersionDiffResponse>(
    [QueryKeys.ontologyVersionDiff, id, version, against],
    async () =>
      (
        await api.get<TOntologyVersionDiffResponse>(
          `/ontologies/${id}/versions/${version}/against/${against}`,
        )
      ).data,
    {
      enabled: !!(id && version && against && version !== against),
      retry: false,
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

/** Applies the latest saved content for instantiation. */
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
