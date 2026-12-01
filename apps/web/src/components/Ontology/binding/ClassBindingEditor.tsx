import { useMemo, useRef, useState } from 'react';
import { ArrowRight, Database, KeyRound, RefreshCw, Save, X } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@librechat/client';
import type { OntologyDataProperty, OntologyMetadata, OntologyRelationship } from '../model';
import { useDatasourceSchemaMutation, useGetDatasourcesQuery } from '~/data-provider';
import {
  isBindingTable,
  mergeClassBindingFromTable,
  parseBinding,
  replaceClassBindingFromTable,
  resolveSource,
  setClassBindingColumn,
  setClassBindingPrimaryKeys,
  SOURCE_KIND_LOCALE_KEYS,
  suggestMappings,
  type DatabaseSchemaTable,
} from './model';
import { useLocalize } from '~/hooks';
import { localizeOntologyApiError, localizeOntologyMutationError } from '../issues';
import ClassBindingReplacementDialog from './ClassBindingReplacementDialog';
import SearchableTableSelect from './SearchableTableSelect';

type DatasourceOption = {
  id: string;
  name: string;
  dbtype: string;
};

interface ClassBindingEditorProps {
  content: string | null;
  metadata: OntologyMetadata;
  className: string;
  properties: OntologyDataProperty[];
  relationships: OntologyRelationship[];
  readOnly?: boolean;
  saving?: boolean;
  canSave?: boolean;
  onChange: (content: string) => void;
  onReplace: (content: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

function readDatasources(data: unknown): DatasourceOption[] {
  const list = (data as { datasources?: { id?: string; name?: string; dbtype?: string }[] } | undefined)
    ?.datasources;
  if (!Array.isArray(list)) {
    return [];
  }
  return list.flatMap((item) =>
    item.id && item.name ? [{ id: item.id, name: item.name, dbtype: item.dbtype || 'mysql' }] : [],
  );
}

function readTables(data: unknown): DatabaseSchemaTable[] {
  const tables = (data as { tables?: DatabaseSchemaTable[] } | undefined)?.tables;
  return Array.isArray(tables) ? tables : [];
}

export default function ClassBindingEditor({
  content,
  metadata,
  className,
  properties,
  relationships,
  readOnly = false,
  saving = false,
  canSave = false,
  onChange,
  onReplace,
  onSave,
  onCancel,
}: ClassBindingEditorProps) {
  const localize = useLocalize();
  const datasourcesQuery = useGetDatasourcesQuery();
  const schemaMutation = useDatasourceSchemaMutation();
  const datasources = useMemo(
    () => readDatasources(datasourcesQuery.data),
    [datasourcesQuery.data],
  );
  const parsed = useMemo(() => (content ? parseBinding(content) : null), [content]);
  const classBinding = parsed?.classBindings.get(className);
  const boundSource =
    classBinding && parsed ? resolveSource(parsed, classBinding.source) : undefined;
  const boundConnection = boundSource
    ? parsed?.datasources.find((item) => item.alias === boundSource.datasource)?.connection || boundSource.datasource
    : '';
  const [picked, setPicked] = useState('');
  const [tables, setTables] = useState<DatabaseSchemaTable[]>([]);
  const [tableName, setTableName] = useState('');
  const [keysText, setKeysText] = useState('');
  const [keysFocused, setKeysFocused] = useState(false);
  const [replacementOpen, setReplacementOpen] = useState(false);
  const selectedName = picked || boundConnection || datasources[0]?.name || '';
  const selected = datasources.find((item) => item.name === selectedName) ?? null;
  const selectedTable = tables.find((item) => item.name === tableName) ?? null;
  const replacing = Boolean(parsed && classBinding?.source && selected && selectedTable &&
    !isBindingTable(parsed, classBinding.source, selected.name, selectedTable.name));
  const columns = new Map(classBinding?.mappings.map((item) => [item.property, item.column]));
  const [error, setError] = useState('');

  const apply = (next: string) => {
    setError('');
    onChange(next);
  };

  const schemaRequest = useRef(0);
  const loadSchema = () => {
    if (!selected || readOnly) {
      return;
    }
    setError('');
    const request = ++schemaRequest.current;
    schemaMutation.mutate(selected.id, {
      onSuccess: (data) => {
        if (request !== schemaRequest.current) return;
        const nextTables = readTables(data);
        setTables(nextTables);
        setTableName(nextTables.some((item) => item.name === boundSource?.name) ? boundSource?.name ?? '' : nextTables[0]?.name ?? '');
      },
      onError: (error) => {
        if (request !== schemaRequest.current) return;
        setError(localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_schema_error'));
      },
    });
  };

  const applySelectedTable = () => {
    if (!selected || !selectedTable || readOnly) {
      return;
    }
    if (replacing) {
      setError('');
      setReplacementOpen(true);
      return;
    }
    try {
      const mappings = suggestMappings(
        properties.filter((property) => property.owner === className),
        selectedTable,
        classBinding?.mappings ?? [],
      );
      apply(
        mergeClassBindingFromTable(
          content ?? '',
          metadata,
          className,
          selected,
          selectedTable,
          mappings,
        ),
      );
    } catch (generationError) {
      setError(localizeOntologyMutationError(localize, generationError));
    }
  };

  return (
    <div className="space-y-3">
      <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
        <span>{localize('com_nav_setting_datasources')}</span>
        <Select value={selectedName || undefined} disabled={readOnly || datasources.length === 0} onValueChange={(value) => { schemaRequest.current += 1; setError(''); setReplacementOpen(false); setPicked(value); setTables([]); setTableName(''); }}>
          <SelectTrigger className="h-10 w-full bg-presentation text-sm text-text-primary"><SelectValue placeholder={localize('com_ui_ontology_binding_no_datasource')} /></SelectTrigger>
          <SelectContent className="!z-[220] border-border-light bg-surface-primary text-text-primary shadow-lg">
            {datasources.map((item) => <SelectItem key={item.id} value={item.name}>{item.name} · {item.dbtype}</SelectItem>)}
          </SelectContent>
        </Select>
      </label>
      {!readOnly && (
        <button
          type="button"
          onClick={loadSchema}
          disabled={!selected || schemaMutation.isLoading}
          className="flex min-h-10 w-full items-center justify-center rounded-lg border border-dashed border-border-medium px-3 text-sm text-text-primary hover:bg-surface-hover disabled:opacity-40"
        >
          <RefreshCw className="mr-2 size-4" aria-hidden="true" />
          {schemaMutation.isLoading ? localize('com_ui_ontology_binding_sync_loading') : localize('com_ui_ontology_binding_sync_read')}
        </button>
      )}
      {tables.length > 0 && (
        <>
          <div className="space-y-1.5 text-xs font-medium text-text-secondary">
            <span className="block">{localize('com_ui_ontology_binding_table')}</span>
            <SearchableTableSelect
              tables={tables}
              table={selectedTable}
              disabled={readOnly}
              onValueChange={(value) => { setTableName(value); setError(''); setReplacementOpen(false); }}
            />
          </div>
          {!readOnly && (
            <button type="button" onClick={applySelectedTable} disabled={!selectedTable || (!replacing && properties.length === 0)} className="flex min-h-10 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40">
              {localize(replacing ? 'com_ui_ontology_binding_replace_table' : 'com_ui_ontology_binding_apply_table')}
            </button>
          )}
        </>
      )}
      {datasources.length === 0 && (
        <p className="text-xs leading-5 text-text-secondary">
          {localize('com_ui_ontology_binding_no_datasource')}
        </p>
      )}
      {parsed?.error && (
        <p className="text-xs text-text-destructive">
          {localize('com_ui_ontology_binding_parse_error', { message: parsed.error })}
        </p>
      )}
      {classBinding && (
        <div className="overflow-hidden rounded-xl border border-border-light bg-surface-secondary">
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-morandi-blue-600 text-white">
              <Database className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-text-primary">
                {boundConnection || selectedName || classBinding.source}
              </p>
              <p className="truncate font-mono text-xs text-morandi-blue-600 dark:text-morandi-blue-400">
                {classBinding.source}
              </p>
            </div>
            {boundSource && (
              <span className="ml-auto shrink-0 rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] uppercase text-text-secondary">
                {localize(SOURCE_KIND_LOCALE_KEYS[boundSource.kind])}
                {boundSource.kind === 'queries' && ` · ${boundSource.columns.length}`}
              </span>
            )}
          </div>
          <div className="space-y-1.5 border-t border-border-light px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-text-secondary">
                <KeyRound className="size-3" aria-hidden="true" />
                {localize('com_ui_ontology_binding_keys')}
              </span>
              <input
                value={keysFocused ? keysText : classBinding.primaryKeys.join(', ')}
                disabled={readOnly || replacing}
                onFocus={() => {
                  setKeysText(classBinding.primaryKeys.join(', '));
                  setKeysFocused(true);
                }}
                onBlur={() => {
                  setKeysFocused(false);
                  const keys = keysText
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean);
                  try {
                    apply(setClassBindingPrimaryKeys(content ?? '', className, keys));
                  } catch (editError) {
                    setError(editError instanceof Error ? editError.message : String(editError));
                  }
                }}
                onChange={(event) => setKeysText(event.target.value)}
                className="h-8 min-w-0 flex-1 bg-transparent text-right font-mono text-xs text-morandi-blue-600 outline-none disabled:opacity-60 dark:text-morandi-blue-400"
              />
            </div>
            {properties.map((property) => {
              const column = columns.get(property.name) ?? '';
              return (
                <div key={property.name} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-text-primary">
                    {property.name}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                  {selectedTable && !replacing ? (
                    <Select
                      value={column || '__unmapped__'}
                      disabled={readOnly}
                      onValueChange={(value) => {
                        try {
                          apply(setClassBindingColumn(content ?? '', className, property.name, value === '__unmapped__' ? '' : value, property.datatype));
                        } catch (editError) { setError(editError instanceof Error ? editError.message : String(editError)); }
                      }}
                    >
                      <SelectTrigger className="h-8 min-w-0 flex-1 border-0 bg-transparent px-1 text-right font-mono text-xs text-morandi-blue-600 shadow-none"><SelectValue aria-label={`${property.name} ${localize('com_ui_ontology_binding_column')}`} /></SelectTrigger>
                      <SelectContent className="!z-[230] max-h-72 border-border-light bg-surface-primary text-text-primary shadow-lg">
                        <SelectItem value="__unmapped__">{localize('com_ui_ontology_binding_status_unmapped')}</SelectItem>
                        {selectedTable.columns.map((item) => <SelectItem key={item.name} value={item.name}>{item.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : <input
                    value={column}
                    disabled={readOnly || replacing}
                    placeholder={localize('com_ui_ontology_binding_status_unmapped')}
                    aria-label={`${property.name} ${localize('com_ui_ontology_binding_column')}`}
                    onChange={(event) => {
                      try {
                        apply(
                          setClassBindingColumn(
                            content ?? '',
                            className,
                            property.name,
                            event.target.value.trim(),
                            property.datatype,
                          ),
                        );
                      } catch (editError) {
                        setError(editError instanceof Error ? editError.message : String(editError));
                      }
                    }}
                    className="h-8 min-w-0 flex-1 bg-transparent text-right font-mono text-xs text-morandi-blue-600 outline-none placeholder:text-text-tertiary disabled:opacity-60 dark:text-morandi-blue-400"
                  />}
                </div>
              );
            })}
          </div>
          {!readOnly && (
            <div className="flex gap-2 border-t border-border-light px-3 py-2.5">
              <button
                type="button"
                onClick={onCancel}
                disabled={!canSave || saving}
                className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-border-light px-3 text-sm text-text-secondary hover:bg-surface-hover disabled:opacity-40"
              >
                <X className="size-4" aria-hidden="true" />
                {localize('com_ui_cancel')}
              </button>
              <button
                type="button"
                onClick={onSave}
                disabled={saving || !canSave}
                className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                <Save className="size-4" aria-hidden="true" />
                {localize('com_ui_save')}
              </button>
            </div>
          )}
        </div>
      )}
      {replacementOpen && replacing && !readOnly && parsed && classBinding && content && selected && selectedTable && (
        <ClassBindingReplacementDialog
          model={parsed}
          binding={classBinding}
          connection={selected.name}
          table={selectedTable}
          properties={properties}
          relationships={relationships}
          onClose={() => setReplacementOpen(false)}
          onApply={({ primaryKeys, mappings }) => {
            onReplace(replaceClassBindingFromTable(
              content, metadata, className, selected, selectedTable, mappings,
              { source: classBinding.source, primaryKeys, relationships },
            ));
            setReplacementOpen(false);
          }}
        />
      )}
      {error && <p className="text-xs text-text-destructive">{error}</p>}
    </div>
  );
}
