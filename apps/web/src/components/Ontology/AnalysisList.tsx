import { useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { useToastContext } from '@librechat/client';
import { cn } from '~/utils';
import {
  useDeleteAnalysisMutation,
  useGetOntologyAnalysesQuery,
  useRerunAnalysisMutation,
} from '~/data-provider';
import type { TAnalysisListItem, TAnalysisRerunResponse } from 'librechat-data-provider';

/**
 * Analyses list for the current ontology: archived runs with their stored
 * ontology version, re-run with a per-cell delta view, and delete.
 *
 * Re-run never overwrites the archive — the server returns `{ current,
 * previous, delta }` and this panel only displays it.
 */
export default function AnalysisList({
  ontologyId,
  active,
}: {
  ontologyId: string | null;
  active: boolean;
}) {
  const localize = useLocalize();
  const [search, setSearch] = useState('');
  const query = useGetOntologyAnalysesQuery(ontologyId, active);
  const deleteMutation = useDeleteAnalysisMutation();
  const rerunMutation = useRerunAnalysisMutation();
  const [deleting, setDeleting] = useState<string | null>(null);
  const { showToast } = useToastContext();
  const [rerunResult, setRerunResult] = useState<
    { title: string; data: TAnalysisRerunResponse } | null
  >(null);

  if (!active || !ontologyId) {
    return null;
  }
  if (query.isLoading) {
    return <p className="px-2 py-4 text-sm text-text-secondary">{localize('com_ui_ontology_analyses_loading')}</p>;
  }
  if (query.isError) {
    return <p className="px-2 py-4 text-sm text-text-secondary">{localize('com_ui_ontology_analyses_failed')}</p>;
  }

  const analyses = query.data?.analyses ?? [];
  const filteredAnalyses = search
    ? analyses.filter((a) =>
        a.title.toLowerCase().includes(search.toLowerCase()) ||
        (a.question?.toLowerCase().includes(search.toLowerCase()) ?? false)
      )
    : analyses;

  if (filteredAnalyses.length === 0 && !search) {
    return (
      <p className="px-2 py-4 text-sm text-text-secondary">
        {localize('com_ui_ontology_analyses_empty')}
      </p>
    );
  }

  const onConfirmDelete = (item: TAnalysisListItem) => {
    deleteMutation.mutate(
      { ontologyId, analysisId: item.id },
      {
        onSuccess: () => {
          // The re-run panel would outlive its archive otherwise.
          setRerunResult(null);
        },
        onError: () => {
          showToast({ status: 'error', message: localize('com_ui_ontology_analyses_delete_failed') });
        },
        onSettled: () => setDeleting(null),
      },
    );
  };

  const onRerun = (item: TAnalysisListItem) => {
    rerunMutation.mutate(
      { ontologyId, analysisId: item.id },
      {
        onSuccess: (data) => setRerunResult({ title: item.title, data }),
        onError: () => {
          setRerunResult(null);
          showToast({ status: 'error', message: localize('com_ui_ontology_analyses_rerun_failed') });
        },
      },
    );
  };

  const unchanged =
    rerunResult !== null && rerunResult.data.delta.length === 0 &&
    rerunResult.data.comparisonComplete !== false;
  const comparisonIncomplete = rerunResult !== null && rerunResult.data.comparisonComplete === false;
  const ontologyVersionChanged = rerunResult !== null && rerunResult.data.ontologyVersionChanged === true;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 py-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={localize('com_ui_ontology_analyses_search')}
          className="w-full rounded border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary placeholder-text-secondary focus:outline-primary focus:ring-1 focus:ring-primary"
        />
      </div>
      <ul className="divide-y divide-border-light" aria-label={localize('com_ui_ontology_analyses_title')}>
        {filteredAnalyses.map((item) => (
          <li key={item.id} className="flex flex-col gap-1 px-2 py-3">
            <div className="flex items-baseline gap-2">
              <span className="break-all text-sm font-medium text-text-primary">{item.title}</span>
              <span className="ml-auto shrink-0 text-xs text-text-secondary">
                {localize('com_ui_ontology_analyses_version', { version: item.ontologyVersionNumber })}
                {' · '}
                {localize('com_ui_ontology_analyses_statements', { count: item.statementCount })}
              </span>
            </div>
            {item.question && (
              <p className="break-all text-xs text-text-secondary">{item.question}</p>
            )}
            <div className="flex items-center gap-2 text-xs text-text-secondary">
              <span>{localize('com_ui_ontology_analyses_datasource', { name: item.datasourceName })}</span>
              {item.createdAt && (
                <time dateTime={item.createdAt} className="ml-auto">
                  {new Date(item.createdAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}
                </time>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={cn(
                  'flex min-h-6 items-center gap-1 rounded px-2 text-xs text-primary hover:underline focus-visible:outline-primary',
                  rerunMutation.isLoading && 'opacity-50',
                )}
                disabled={rerunMutation.isLoading}
                onClick={() => onRerun(item)}
              >
                <Play className="size-3" aria-hidden />
                {localize('com_ui_ontology_analyses_rerun')}
              </button>
              {deleting === item.id ? (
                <>
                  <span className="text-xs text-text-secondary">{localize('com_ui_ontology_analyses_delete_confirm')}</span>
                  <button
                    type="button"
                    className="min-h-6 rounded px-2 text-xs text-primary hover:underline focus-visible:outline-primary"
                    onClick={() => onConfirmDelete(item)}
                  >
                    {localize('com_ui_ontology_analyses_delete_yes')}
                  </button>
                  <button
                    type="button"
                    className="min-h-6 rounded px-2 text-xs text-text-secondary hover:underline focus-visible:outline-primary"
                    onClick={() => setDeleting(null)}
                  >
                    {localize('com_ui_ontology_analyses_delete_no')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={cn(
                    'min-h-6 rounded px-2 text-xs text-text-secondary hover:text-text-primary hover:underline focus-visible:outline-primary',
                    deleteMutation.isLoading && 'opacity-50',
                  )}
                  onClick={() => setDeleting(item.id)}
                >
                  {localize('com_ui_ontology_analyses_delete')}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {rerunResult && (
        <div
          role="region"
          aria-label={localize('com_ui_ontology_analyses_rerun_result')}
          className="mt-3 rounded-md border border-border-light bg-surface-secondary/30 p-3"
        >
          <div className="flex items-center gap-2">
            <RefreshCw className="size-3.5 text-text-secondary" aria-hidden />
            <h4 className="text-sm font-medium text-text-primary">
              {localize('com_ui_ontology_analyses_rerun_title', { title: rerunResult.title })}
            </h4>
            <button
              type="button"
              className="ml-auto min-h-6 rounded px-2 text-xs text-text-secondary hover:underline focus-visible:outline-primary"
              onClick={() => setRerunResult(null)}
            >
              {localize('com_ui_ontology_analyses_rerun_close')}
            </button>
          </div>
          {unchanged ? (
            <p className="mt-2 text-sm text-text-primary">
              {localize('com_ui_ontology_analyses_rerun_unchanged')}
            </p>
          ) : rerunResult.data.delta.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {rerunResult.data.delta.map((entry) => (
                <li key={entry.index} className="text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">
                    {localize('com_ui_ontology_analyses_rerun_statement', { index: entry.index + 1 })}
                  </span>
                  {' '}
                  {entry.rowCountDelta !== 0 && (
                    <span className={entry.rowCountDelta > 0 ? 'text-morandi-sage-700 dark:text-morandi-sage-300' : 'text-red-700 dark:text-red-300'}>
                      {localize('com_ui_ontology_analyses_rerun_rows', { count: entry.rowCountDelta })}
                    </span>
                  )}
                  {entry.columnChanges && entry.columnChanges.length > 0 && (
                    <ul className="mt-1 list-none space-y-0.5">
                      {entry.columnChanges.map((col, colIndex) => (
                        <li key={colIndex} className="break-all">{col}</li>
                      ))}
                    </ul>
                  )}
                  {entry.changedCells.length > 0 && (
                    <ul className="mt-1 list-none space-y-0.5">
                      {entry.changedCells.map((cell, cellIndex) => (
                        <li key={cellIndex} className="break-all">{cell}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          ) : comparisonIncomplete ? (
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
              {localize('com_ui_ontology_analyses_rerun_incomplete')}
            </p>
          ) : null}
          {comparisonIncomplete && rerunResult.data.delta.length > 0 && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {localize('com_ui_ontology_analyses_rerun_incomplete')}
            </p>
          )}
          {ontologyVersionChanged && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {localize('com_ui_ontology_analyses_rerun_version_changed')}
            </p>
          )}
          <p className="mt-2 text-xs text-text-secondary">
            {localize('com_ui_ontology_analyses_rerun_note')}
          </p>
        </div>
      )}
    </div>
  );
}