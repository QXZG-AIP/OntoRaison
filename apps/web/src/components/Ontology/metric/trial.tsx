import { useState } from 'react';
import { Play } from 'lucide-react';
import { buildMetricSql, type MetricSqlBindingTable } from '@ontology/shared';
import type { OntologyDataProperty } from '../model';
import { api } from '~/api/client';
import { useLocalize } from '~/hooks';

export type MetricTrialTable = MetricSqlBindingTable & {
  datasourceId: string | null;
  primaryKeys: string[];
};

type TrialRow = Record<string, unknown>;

/**
 * Metric trial run: executes one R3a-style aggregate against the bound
 * datasource so the user sees real numbers before saving.
 *
 * The caller resolves the binding into physical table names and the datasource
 * id — the dialog only picks the aggregate column, runs, and renders. Without a
 * binding it degrades to a hint instead of a dead button.
 */
export function MetricTrialRun({
  metric,
  properties,
  tables,
}: {
  metric: { name: string; facts: string[]; dimensions: string[]; timeDimensions?: string[] };
  properties: OntologyDataProperty[];
  tables: Record<string, MetricTrialTable>;
}) {
  const localize = useLocalize();
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<TrialRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const factClass = metric.facts.find((name) => Object.hasOwn(tables, name));
  const table = factClass ? tables[factClass] : undefined;
  if (!factClass || !table?.datasourceId) {
    return (
      <p className="text-xs text-text-secondary">
        {localize('com_ui_ontology_metric_trial_no_binding')}
      </p>
    );
  }

  const run = async () => {
    const measureProperty = properties.find((property) =>
      property.owner === factClass && Object.hasOwn(table.mappings, property.name) &&
      !table.primaryKeys.includes(table.mappings[property.name]) &&
      ['integer', 'number', 'float', 'double'].includes(property.datatype),
    );
    const plan = buildMetricSql({
      metric: { ...metric, facts: [factClass] },
      tables,
      aggregate: measureProperty ? 'SUM' : 'COUNT',
      measureColumn: measureProperty?.name,
    });
    if (!plan.ok) {
      setMessage(localize('com_ui_ontology_metric_trial_no_mapping'));
      setRows(null);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const response = await api.post<{ rows: TrialRow[] }>(
        `/datasources/${table.datasourceId}/query`,
        { sql: plan.sql, limit: 20 },
      );
      setRows(response.data.rows.slice(0, 20));
    } catch {
      setMessage(localize('com_ui_ontology_metric_trial_failed'));
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="flex min-h-8 items-center gap-1.5 rounded-md border border-border-light px-3 text-xs text-text-primary hover:bg-surface-hover focus-visible:outline-primary disabled:opacity-50"
        onClick={() => void run()}
        disabled={busy}
      >
        <Play className="size-3" aria-hidden />
        {busy ? localize('com_ui_ontology_metric_trial_busy') : localize('com_ui_ontology_metric_trial_action')}
      </button>
      {message && <p className="text-xs text-text-secondary">{message}</p>}
      {rows && rows.length === 1 && Object.keys(rows[0]).length === 1 && (
        <p className="rounded-md border border-border-light bg-surface-secondary/40 px-3 py-2 text-sm text-text-secondary">
          {localize('com_ui_ontology_metric_trial_value_label')}
          {': '}
          <span className="font-mono text-lg font-semibold text-text-primary">
            {String(rows[0][Object.keys(rows[0])[0]] ?? '')}
          </span>
        </p>
      )}
      {rows && !(rows.length === 1 && Object.keys(rows[0]).length === 1) && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-light text-text-secondary">
                {Object.keys(rows[0]).map((column) => (
                  <th key={column} className="truncate px-1 py-1 font-normal">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-b border-border-light last:border-b-0">
                  {Object.keys(rows[0]).map((column) => (
                    <td key={column} className="truncate px-1 py-1 font-mono">
                      {String(row[column] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length === 0 && (
        <p className="text-xs text-text-secondary">{localize('com_ui_ontology_metric_trial_empty')}</p>
      )}
    </div>
  );
}