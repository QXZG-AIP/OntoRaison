import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, QueryObserverResult } from '@tanstack/react-query';
import type {
  TAnalysisListResponse,
  TAnalysisResponse,
  TAnalysisRerunResponse,
  TCreateAnalysisVariables,
} from '@ontology/shared';
import { api } from '~/api/client';
import { MutationKeys, QueryKeys } from '~/shims/data-provider';

export function useGetOntologyAnalysesQuery(
  id: string | null,
  enabled = true,
): QueryObserverResult<TAnalysisListResponse> {
  return useQuery<TAnalysisListResponse>(
    [QueryKeys.ontologyAnalyses, id],
    async () => (await api.get<TAnalysisListResponse>(`/ontologies/${id}/analyses`)).data,
    {
      enabled: enabled && !!id,
      refetchOnWindowFocus: false,
      // Agents archive analyses from the conversation; a poll keeps the tab
      // honest without a manual refresh, mirroring the ontology list.
      refetchInterval: enabled && id ? 5000 : false,
      notifyOnChangeProps: ['data', 'status', 'error'],
    },
  );
}

export async function fetchAnalysisDetail(
  id: string,
  analysisId: string,
): Promise<TAnalysisResponse> {
  const response = await api.get<TAnalysisResponse>(
    `/ontologies/${id}/analyses/${analysisId}`,
  );
  return response.data;
}

/**
 * Archives one analysis. The conversation already produced the numbers, so the
 * caller passes the statements plus the summary it computed.
 */
export function useCreateAnalysisMutation(): UseMutationResult<
  TAnalysisResponse,
  Error,
  TCreateAnalysisVariables
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.createAnalysis],
    async ({ ontologyId, ...body }) =>
      (await api.post<TAnalysisResponse>(`/ontologies/${ontologyId}/analyses`, body)).data,
    {
      onSuccess: (result) => {
        void queryClient.invalidateQueries([
          QueryKeys.ontologyAnalyses,
          result.analysis.ontologyId,
        ]);
      },
    },
  );
}

/** Read-only re-execution of the archived SQL; never overwrites the archive. */
export function useRerunAnalysisMutation(): UseMutationResult<
  TAnalysisRerunResponse,
  Error,
  { ontologyId: string; analysisId: string }
> {
  return useMutation([MutationKeys.rerunAnalysis], async ({ ontologyId, analysisId }) =>
    (
      await api.post<TAnalysisRerunResponse>(
        `/ontologies/${ontologyId}/analyses/${analysisId}/rerun`,
      )
    ).data,
  );
}

export function useDeleteAnalysisMutation(): UseMutationResult<
  { deleted: true },
  Error,
  { ontologyId: string; analysisId: string }
> {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.deleteAnalysis],
    async ({ ontologyId, analysisId }) =>
      (
        await api.delete<{ deleted: true }>(
          `/ontologies/${ontologyId}/analyses/${analysisId}`,
        )
      ).data,
    {
      onSuccess: (_result, variables) => {
        void queryClient.invalidateQueries([
          QueryKeys.ontologyAnalyses,
          variables.ontologyId,
        ]);
      },
    },
  );
}