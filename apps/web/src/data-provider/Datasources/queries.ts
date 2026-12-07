import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '~/api/client';
import { QueryKeys } from '~/shims/data-provider';

export function useGetDatasourcesQuery(enabled = true) {
  return useQuery(
    [QueryKeys.datasources],
    async () => (await api.get('/datasources')).data,
    { enabled, refetchOnWindowFocus: false },
  );
}

export function useCreateDatasourceMutation() {
  const queryClient = useQueryClient();
  return useMutation(async (payload: unknown) => (await api.post('/datasources', payload)).data, {
    onSuccess: () => void queryClient.invalidateQueries([QueryKeys.datasources]),
  });
}

export function useUpdateDatasourceMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    async ({ id, ...payload }: { id: string } & Record<string, unknown>) =>
      (await api.put(`/datasources/${id}`, payload)).data,
    {
      onSuccess: () => void queryClient.invalidateQueries([QueryKeys.datasources]),
    },
  );
}

export function useDeleteDatasourceMutation() {
  const queryClient = useQueryClient();
  return useMutation(async (id: string) => (await api.delete(`/datasources/${id}`)).data, {
    onSuccess: () => void queryClient.invalidateQueries([QueryKeys.datasources]),
  });
}

export function useTestDatasourceMutation() {
  return useMutation(async (payload: unknown) => (await api.post('/datasources/test', payload)).data);
}

export function useDatasourceSchemaMutation() {
  return useMutation(async (id: string) => (await api.get(`/datasources/${id}/schema`)).data);
}

export function useDatasourceColumnsMutation() {
  return useMutation(
    async ({ id, table, schema }: { id: string; table: string; schema?: string }) =>
      (await api.get(`/datasources/${id}/columns`, { params: { table, schema } })).data,
  );
}
