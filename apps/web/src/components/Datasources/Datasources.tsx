import { Fragment, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { DatasourceDbType } from '@ontology/shared';
import { ChevronLeft, ChevronRight, Database, Ellipsis, FileSpreadsheet, Plus, Upload } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  useToastContext,
} from '@librechat/client';
import {
  useDeleteDatasourceMutation,
  useGetDatasourcesQuery,
  useTestDatasourceMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import DatasourceForm from './DatasourceForm';
import CsvImportDialog from './CsvImportDialog';
import {
  describeConnectionFailure,
  type ConnectionFailureDescription,
  type ConnectionFailureInput,
} from './connectionDiagnostics';

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

const TYPE_LABELS: Record<string, string> = {
  mysql: 'MySQL',
  postgresql: 'PostgreSQL',
  sqlite: 'SQLite',
  clickhouse: 'ClickHouse',
  sqlserver: 'SQL Server',
  doris: 'Doris',
  hive: 'Hive',
  oracle: 'Oracle',
  mongodb: 'MongoDB',
};

type DatasourceRow = {
  id: string;
  name: string;
  description?: string;
  dbtype: DatasourceDbType;
  status?: 'ok' | 'error' | 'untested';
  lastCheckedAt?: string;
  connection: {
    host?: string;
    port?: string;
    database?: string;
    authSource?: string;
    uri?: string;
  };
};

function formatRelativeTime(
  iso: string | undefined,
  localize: (key: string, options?: Record<string, string | number>) => string,
): string {
  if (!iso) {
    return '-';
  }
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) {
    return '-';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) {
    return localize('com_ui_datasource_time_just_now');
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return localize('com_ui_datasource_time_minutes_ago', { count: diffMin });
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return localize('com_ui_datasource_time_hours_ago', { count: diffHour });
  }
  const diffDay = Math.floor(diffHour / 24);
  return localize('com_ui_datasource_time_days_ago', { count: diffDay });
}

function StatusBadge({
  status,
  localize,
}: {
  status?: DatasourceRow['status'];
  localize: (key: string) => string;
}) {
  const value = status ?? 'untested';
  const styles =
    value === 'ok'
      ? 'text-morandi-sage-600'
      : value === 'error'
        ? 'text-morandi-amber-600'
        : 'text-text-secondary';
  const label =
    value === 'ok'
      ? localize('com_ui_datasource_status_ok')
      : value === 'error'
        ? localize('com_ui_datasource_status_error')
        : localize('com_ui_datasource_status_untested');

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${styles}`}>
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
      {label}
    </span>
  );
}

export default function DatasourcesSettings() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const listQuery = useGetDatasourcesQuery();
  const deleteMutation = useDeleteDatasourceMutation();
  const testMutation = useTestDatasourceMutation();
  const [mode, setMode] = useState<'list' | 'form'>('list');
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<DatasourceRow | null>(null);
  const [query, setQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [menuId, setMenuId] = useState<string | null>(null);
  /** Last failed connection test per datasource, kept on screen until the next attempt. */
  const [testFailures, setTestFailures] = useState<
    Record<string, ConnectionFailureDescription & { code?: string }>
  >({});

  const datasources = (listQuery.data?.datasources ?? []) as DatasourceRow[];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return datasources;
    }
    return datasources.filter((item) => {
      const address = item.dbtype === 'sqlite' ? '—' : item.connection.uri
        ? 'uri'
        : `${item.connection.host ?? ''}:${item.connection.port ?? ''}`.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        address.includes(q) ||
        (item.connection.host?.toLowerCase().includes(q) ?? false) ||
        (item.connection.database?.toLowerCase().includes(q) ?? false) ||
        (item.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [datasources, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const pageRows = filtered.slice(safePageIndex * pageSize, safePageIndex * pageSize + pageSize);

  /** Runs a connection test and keeps the plain-language diagnosis on screen. */
  const runTest = (item: DatasourceRow) => {
    testMutation.mutate(
      {
        id: item.id,
        name: item.name,
        description: item.description,
        dbtype: item.dbtype,
        connection: {
          host: item.connection.host,
          port: item.connection.port,
          database: item.connection.database,
          authSource: item.connection.authSource,
        },
      },
      {
        onSuccess: (result: {
          ok?: boolean;
          message?: string;
          code?: string;
          hint?: string;
          detail?: string;
        }) => {
          if (result.ok) {
            setTestFailures((current) => {
              const next = { ...current };
              delete next[item.id];
              return next;
            });
            showToast({
              message: localize('com_ui_datasource_test_success'),
              status: 'success',
            });
          } else {
            const described = describeConnectionFailure(result as ConnectionFailureInput, localize);
            setTestFailures((current) => ({
              ...current,
              [item.id]: { ...described, code: result.code },
            }));
            showToast({
              message: described.message,
              status: 'error',
            });
          }
          void listQuery.refetch();
        },
        onError: (error: unknown) => {
          const described = describeConnectionFailure(
            { message: error instanceof Error ? error.message : '' },
            localize,
          );
          setTestFailures((current) => ({
            ...current,
            [item.id]: described,
          }));
          showToast({
            message: described.message,
            status: 'error',
          });
        },
      },
    );
  };

  if (mode === 'form') {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <DatasourceForm
          key={editing?.id ?? 'create'}
          initial={editing}
          onBack={() => {
            setMode('list');
            setEditing(null);
          }}
          onSaved={() => {
            setMode('list');
            setEditing(null);
            void listQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (listQuery.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center py-12">
        <Spinner className="size-6 text-text-secondary" />
      </div>
    );
  }

  if (listQuery.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center">
        <p className="text-sm text-text-secondary">{localize('com_ui_datasource_load_error')}</p>
        <Button variant="outline" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-medium text-text-primary">
            {localize('com_ui_datasource_list_title')}
          </h3>
          <p className="mt-0.5 text-sm text-text-secondary">
            {localize('com_ui_datasource_list_subtitle')}
          </p>
        </div>
        <Button
          size="sm"
          className="shrink-0 gap-1.5"
          onClick={() => {
            setEditing(null);
            setMode('form');
          }}
        >
          <Plus className="size-4" aria-hidden />
          {localize('com_ui_datasource_add')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 gap-1.5"
          onClick={() => setImportOpen(true)}
        >
          <Upload className="size-4" aria-hidden />
          {localize('com_ui_datasource_import_action')}
        </Button>
      </div>

      <Input
        className="shrink-0"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPageIndex(0);
        }}
        placeholder={localize('com_ui_datasource_search_placeholder')}
        aria-label={localize('com_ui_datasource_search_placeholder')}
      />

      {datasources.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 overflow-y-auto rounded-xl border border-border-light px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-surface-secondary text-text-secondary">
            <Database className="size-5" aria-hidden />
          </span>
          <div className="flex max-w-md flex-col gap-2">
            <h4 className="text-base font-semibold text-text-primary">
              {localize('com_ui_datasource_empty_title')}
            </h4>
            <p className="text-sm leading-6 text-text-secondary">
              {localize('com_ui_datasource_empty_body')}
            </p>
          </div>
          <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-3">
            <div className="flex flex-col items-start gap-1 rounded-lg border border-border-light bg-surface-secondary/40 p-4 text-left">
              <span className="text-sm font-medium text-text-primary">
                {localize('com_ui_datasource_empty_option_connect')}
              </span>
              <span className="text-xs leading-5 text-text-secondary">
                {localize('com_ui_datasource_empty_option_connect_body')}
              </span>
            </div>
            <button
              type="button"
              className="flex flex-col items-start gap-1 rounded-lg border border-border-light bg-surface-secondary/40 p-4 text-left hover:bg-surface-hover focus-visible:outline-primary"
              onClick={() => setImportOpen(true)}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-text-primary">
                <FileSpreadsheet className="size-4 shrink-0 text-text-secondary" aria-hidden />
                {localize('com_ui_datasource_empty_option_file')}
              </span>
              <span className="text-xs leading-5 text-text-secondary">
                {localize('com_ui_datasource_empty_option_file_body')}
              </span>
            </button>
            <div className="flex flex-col items-start gap-1 rounded-lg border border-border-light bg-surface-secondary/40 p-4 text-left">
              <span className="text-sm font-medium text-text-primary">
                {localize('com_ui_datasource_empty_option_practice')}
              </span>
              <span className="text-xs leading-5 text-text-secondary">
                {localize('com_ui_datasource_empty_option_practice_body')}
              </span>
            </div>
          </div>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setEditing(null);
              setMode('form');
            }}
          >
            <Plus className="size-4" aria-hidden />
            {localize('com_ui_datasource_empty_connect_cta')}
          </Button>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[12%]" />
                <col className="w-[18%]" />
                <col className="w-[14%]" />
                <col className="w-[12%]" />
                <col className="w-[14%]" />
                <col className="w-[7%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-presentation text-text-secondary">
                <tr className="border-b border-border-light">
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_alias')}</th>
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_type')}</th>
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_address')}</th>
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_database')}</th>
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_status')}</th>
                  <th className="px-3 py-2.5 font-medium">{localize('com_ui_datasource_col_last_checked')}</th>
                  <th className="px-2 py-2.5 text-center font-medium">{localize('com_ui_datasource_col_actions')}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-text-secondary">
                      {localize('com_ui_datasource_search_empty')}
                    </td>
                  </tr>
                ) : (
                  pageRows.map((item) => {
                    const address = item.dbtype === 'sqlite' ? '—' : item.connection.uri
                      ? 'URI'
                      : `${item.connection.host ?? ''}:${item.connection.port ?? ''}`;
                    const failure = testFailures[item.id];
                    return (
                      <Fragment key={item.id}>
                      <tr className="border-b border-border-light last:border-b-0">
                        <td className="truncate px-3 py-2.5 text-text-primary" title={item.name}>
                          {item.name}
                        </td>
                        <td className="truncate px-3 py-2.5 text-text-primary">
                          {TYPE_LABELS[item.dbtype] ?? item.dbtype}
                        </td>
                        <td className="truncate px-3 py-2.5 text-text-primary" title={address}>
                          {address}
                        </td>
                        <td className="truncate px-3 py-2.5 text-text-primary" title={item.connection.database ?? '-'}>
                          {item.connection.database ?? '-'}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={item.status} localize={localize} />
                            <button
                              type="button"
                              className="cursor-pointer text-xs text-text-secondary underline-offset-2 hover:text-text-primary hover:underline disabled:opacity-40"
                              disabled={testMutation.isLoading}
                              onClick={() => runTest(item)}
                            >
                              {localize('com_ui_datasource_test')}
                            </button>
                          </div>
                        </td>
                        <td className="truncate px-3 py-2.5 text-text-secondary">
                          {formatRelativeTime(item.lastCheckedAt, localize)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <div className="relative inline-block">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={localize('com_ui_datasource_col_actions')}
                              onClick={() => setMenuId((current) => (current === item.id ? null : item.id))}
                            >
                              <Ellipsis className="size-4" />
                            </Button>
                            {menuId === item.id && (
                              <div className="absolute right-0 z-20 mt-1 min-w-28 rounded-lg border border-border-light bg-presentation py-1 text-left shadow-lg">
                                <button
                                  type="button"
                                  className="block w-full px-3 py-1.5 text-left text-sm text-text-primary hover:bg-surface-hover"
                                  onClick={() => {
                                    setMenuId(null);
                                    setEditing(item);
                                    setMode('form');
                                  }}
                                >
                                  {localize('com_ui_edit')}
                                </button>
                                <button
                                  type="button"
                                  className="block w-full px-3 py-1.5 text-left text-sm text-text-primary hover:bg-surface-hover disabled:opacity-40"
                                  disabled={testMutation.isLoading}
                                  onClick={() => {
                                    setMenuId(null);
                                    runTest(item);
                                  }}
                                >
                                  {localize('com_ui_datasource_test')}
                                </button>
                                <button
                                  type="button"
                                  className="block w-full px-3 py-1.5 text-left text-sm text-morandi-rose-500 hover:bg-surface-hover disabled:opacity-40"
                                  disabled={deleteMutation.isLoading}
                                  onClick={() => {
                                    setMenuId(null);
                                    deleteMutation.mutate(item.id, {
                                      onSuccess: () => {
                                        showToast({
                                          message: localize('com_ui_datasource_delete_success'),
                                          status: 'success',
                                        });
                                      },
                                      onError: (error: unknown) => {
                                        showToast({
                                          message: (error instanceof Error ? error.message : '') || localize('com_ui_datasource_delete_error'),
                                          status: 'error',
                                        });
                                      },
                                    });
                                  }}
                                >
                                  {localize('com_ui_delete')}
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                      {failure ? (
                        <tr className="border-b border-border-light bg-surface-secondary/40">
                          <td colSpan={7} className="px-3 py-3">
                            <div className="flex flex-col gap-1">
                              <p className="text-sm font-medium text-text-primary">
                                {failure.message}
                              </p>
                              <p className="text-sm leading-6 text-text-secondary">
                                {failure.action}
                              </p>
                              {failure.detail ? (
                                <details className="text-xs text-text-secondary">
                                  <summary className="cursor-pointer select-none">
                                    {localize('com_ui_datasource_test_details')}
                                  </summary>
                                  <pre className="mt-1 max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded bg-surface-primary px-2 py-1 font-mono">
                                    {failure.detail}
                                  </pre>
                                </details>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
            <span>{localize('com_ui_datasource_total', { count: filtered.length })}</span>
            <div className="flex items-center gap-2">
              <Button
                size="icon"
                variant="outline"
                disabled={safePageIndex <= 0}
                aria-label={localize('com_ui_prev')}
                onClick={() => setPageIndex((page) => Math.max(0, page - 1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Input
                className="h-8 w-12 text-center"
                value={String(safePageIndex + 1)}
                readOnly
                aria-label={localize('com_ui_datasource_page')}
              />
              <Button
                size="icon"
                variant="outline"
                disabled={safePageIndex + 1 >= totalPages}
                aria-label={localize('com_ui_next')}
                onClick={() => setPageIndex((page) => Math.min(totalPages - 1, page + 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="h-8 w-[110px]" aria-label={localize('com_ui_datasource_page')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {localize('com_ui_datasource_page_size', { count: size })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </>
      )}
      {importOpen && <CsvImportDialog onClose={() => setImportOpen(false)} />}
    </div>
  );
}
