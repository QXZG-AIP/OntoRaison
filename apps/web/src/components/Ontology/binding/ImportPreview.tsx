import { useLocalize } from '~/hooks';
import type { planImport } from './importPlan';

export default function ImportPreview({ rows }: { rows: ReturnType<typeof planImport>['rows'] }) {
  const localize = useLocalize();
  if (rows.length === 0) return null;
  return (
    <details className="rounded-lg border border-border-light p-2 text-xs">
      <summary className="cursor-pointer">{localize('com_ui_import_preview')}</summary>
      <ul className="mt-2 max-h-44 space-y-2 overflow-auto">
        {rows.map((row) => (
          <li key={row.column.name} className={row.conflict ? 'text-text-destructive' : 'text-text-secondary'}>
            <div className="break-all font-mono">{row.column.name} ({row.column.type}) → {row.name || '—'} ({row.datatype})</div>
            {row.conflict ? localize(row.conflict.key, row.conflict.params) : !row.checked ? localize('com_ui_import_skipped') :
              `${localize(row.add ? 'com_ui_import_property_add' : 'com_ui_import_property_keep')} · ${localize(row.map ? 'com_ui_import_mapping_add' : 'com_ui_import_mapping_keep')}`}
            {row.checked && row.review && ` · ${localize('com_ui_import_review')}`}
          </li>
        ))}
      </ul>
    </details>
  );
}
