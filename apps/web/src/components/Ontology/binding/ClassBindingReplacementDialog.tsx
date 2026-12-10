import { usePendingForm } from '../pendingForms';
import { useMemo, useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { localizeOntologyMutationError } from '../issues';
import type { OntologyDataProperty, OntologyRelationship } from '../model';
import { planClassBindingReplacement } from './importPlan';
import {
  relationshipsUsingBindingSource,
  type BindingModel,
  type ClassBinding,
  type ClassBindingMapping,
  type DatabaseSchemaTable,
} from './model';

type Replacement = {
  primaryKeys: string[];
  mappings: ClassBindingMapping[];
  additions: ReturnType<typeof planClassBindingReplacement>['additions'];
};

export default function ClassBindingReplacementDialog({
  model,
  binding,
  connection,
  table,
  properties,
  relationships,
  importColumns,
  onClose,
  onApply,
}: {
  model: BindingModel;
  binding: ClassBinding;
  connection: string;
  table: DatabaseSchemaTable;
  properties: OntologyDataProperty[];
  relationships: OntologyRelationship[];
  importColumns?: ReadonlySet<string>;
  onClose: () => void;
  onApply: (replacement: Replacement) => void;
}) {
  const localize = useLocalize();
  const plan = useMemo(
    () => planClassBindingReplacement(table, properties, binding.mappings, importColumns),
    [table, properties, binding.mappings, importColumns],
  );
  const [choices, setChoices] = useState(() => new Map<string, string>());
  const [chosenKeys, setChosenKeys] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  usePendingForm(true);

  const primaryKeys = chosenKeys ?? plan.primaryKeys;
  const related = relationshipsUsingBindingSource(model, binding.className, binding.source, relationships);

  const submit = () => {
    try {
      const mappings = plan.rows.flatMap((row) => {
        const column = choices.get(row.name) ?? row.suggested;
        return column && row.columns.some((item) => item.name === column)
          ? [{ property: row.name, column }]
          : [];
      });
      const mappedProperties = new Set(mappings.map(({ property }) => property));
      onApply({
        primaryKeys,
        mappings,
        additions: plan.additions.filter(({ name }) => mappedProperties.has(name)),
      });
    } catch (cause) {
      setError(localizeOntologyMutationError(localize, cause));
    }
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_ontology_binding_replace_table')}
        description={localize('com_ui_ontology_binding_replace_description')}
        className="max-w-xl"
        focusCancel
        main={(
          <div className="space-y-3 overscroll-contain text-sm">
            <dl className="grid gap-1 rounded-md bg-surface-secondary p-3 text-xs">
              <div className="grid grid-cols-[auto_1fr] items-baseline gap-2">
                <dt className="text-text-secondary">{localize('com_ui_ontology_binding_replace_from')}</dt>
                <dd className="break-all font-mono text-text-primary">{binding.source}</dd>
              </div>
              <div className="grid grid-cols-[auto_1fr] items-baseline gap-2">
                <dt className="text-text-secondary">{localize('com_ui_ontology_binding_replace_to')}</dt>
                <dd className="break-all font-mono text-text-primary">{connection}.tables.{table.name}</dd>
              </div>
            </dl>
            <details className="space-y-2 rounded-md border border-border-light px-3 py-2">
              <summary className="cursor-pointer break-words text-xs font-medium text-text-primary">
                {localize('com_ui_ontology_binding_keys')} · {primaryKeys.join(', ') || localize('com_ui_none')}
              </summary>
              <div className="grid max-h-32 gap-1 overflow-auto overscroll-contain sm:grid-cols-2">
                {table.columns.map((column) => (
                  <label key={column.name} className="flex min-h-7 items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={primaryKeys.includes(column.name)}
                      onChange={(event) => setChosenKeys(event.target.checked
                        ? [...primaryKeys, column.name]
                        : primaryKeys.filter((key) => key !== column.name))}
                    />
                    <span className="break-all font-mono">{column.name}</span>
                  </label>
                ))}
              </div>
            </details>
            {plan.rows.length > 0 && (
              <div className="divide-y divide-border-light rounded-md border border-border-light">
                {plan.rows.map((row) => (
                  <label key={row.name} className="grid items-center gap-1.5 px-3 py-2 sm:grid-cols-2 sm:gap-3">
                    <span className="min-w-0">
                      <span className="break-all font-medium text-text-primary">{row.name}</span>
                      <span className="ml-1.5 text-xs text-text-secondary">{row.datatype}</span>
                      {row.oldColumn && (
                        <span className="block break-all text-xs text-text-secondary">
                          {localize('com_ui_ontology_binding_replace_old_column', { column: row.oldColumn })}
                        </span>
                      )}
                      {row.isNew && <span className="block text-xs text-text-secondary">{localize('com_ui_ontology_binding_replace_new_property')}</span>}
                    </span>
                    <select
                      value={choices.get(row.name) ?? row.suggested}
                      onChange={(event) => {
                        const column = event.currentTarget.value;
                        setChoices((previous) => new Map(previous).set(row.name, column));
                        setError('');
                      }}
                      className="min-h-9 min-w-0 rounded-md border border-border-medium bg-presentation px-2 font-mono text-xs text-text-primary"
                    >
                      <option value="">{localize(row.isNew ? 'com_ui_ontology_binding_replace_skip_property' : 'com_ui_ontology_binding_replace_unmapped')}</option>
                      {row.columns.map((column) => (
                        <option key={column.name} value={column.name}>{column.name} · {column.type}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            {plan.importConflicts.length > 0 && (
              <p className="break-words text-xs text-text-secondary">
                {localize('com_ui_ontology_binding_replace_import_conflicts', {
                  columns: plan.importConflicts.map(({ column }) => column.name).join(', '),
                })}
              </p>
            )}
            {related.length > 0 && (
              <p className="break-words rounded-md bg-surface-secondary p-3 text-xs text-text-primary">
                {localize('com_ui_ontology_binding_replace_relationships', { names: related.join(', ') })}
              </p>
            )}
            {error && <p role="alert" className="text-xs text-text-destructive">{error}</p>}
          </div>
        )}
        selection={{
          selectHandler: submit,
          selectText: localize('com_ui_ontology_binding_sync_apply'),
        }}
      />
    </OGDialog>
  );
}
