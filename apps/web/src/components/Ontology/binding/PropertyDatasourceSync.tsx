import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Database, RefreshCw } from 'lucide-react';
import type { OntologyDataProperty, OntologyMetadata, OntologyRelationship } from '../model';
import { addOntologyDataProperties } from '../model';
import { useDatasourceSchemaMutation, useGetDatasourcesQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@librechat/client';
import { localizeOntologyApiError, localizeOntologyMutationError } from '../issues';
import {
  isBindingTable,
  mergeClassBindingFromTable,
  parseBinding,
  replaceClassBindingFromTable,
  type DatabaseSchemaTable,
} from './model';

import { planImport } from './importPlan';
import ClassBindingReplacementDialog from './ClassBindingReplacementDialog';
import ImportPreview from './ImportPreview';
import SearchableTableSelect from './SearchableTableSelect';

type Datasource = { id: string; name: string; dbtype: string };



function readDatasources(data: unknown): Datasource[] {
  const values = (data as { datasources?: Datasource[] } | undefined)?.datasources;
  return Array.isArray(values) ? values.filter((item) => item.id && item.name) : [];
}

function readTables(data: unknown): DatabaseSchemaTable[] {
  const values = (data as { tables?: DatabaseSchemaTable[] } | undefined)?.tables;
  return Array.isArray(values) ? values : [];
}

export default function PropertyDatasourceSync({
  source,
  bindingContent,
  metadata,
  className,
  properties,
  relationships,
  disabled = false,
  onApply,
}: {
  source: string;
  bindingContent: string | null;
  metadata: OntologyMetadata;
  className: string;
  properties: OntologyDataProperty[];
  relationships: OntologyRelationship[];
  disabled?: boolean;
  onApply: (nextOntology: string, nextBinding: string) => void;
}) {
  const localize = useLocalize();
  const datasourcesQuery = useGetDatasourcesQuery();
  const schemaMutation = useDatasourceSchemaMutation();
  const datasources = useMemo(() => readDatasources(datasourcesQuery.data), [datasourcesQuery.data]);
  const [datasourceId, setDatasourceId] = useState('');
  const [tables, setTables] = useState<DatabaseSchemaTable[]>([]);
  const [tableName, setTableName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [replacementOpen, setReplacementOpen] = useState(false);
  const [error, setError] = useState('');
  const datasource = datasources.find((item) => item.id === (datasourceId || datasources[0]?.id));
  const table = tables.find((item) => item.name === tableName) ?? tables[0];
  const parsed = useMemo(() => parseBinding(bindingContent ?? ''), [bindingContent]);
  const hasBindingContent = Boolean(bindingContent?.trim());
  const existingBinding = parsed.classBindings.get(className);
  const replacing = Boolean(existingBinding?.source && datasource && table &&
    !isBindingTable(parsed, existingBinding.source, datasource.name, table.name));
  const existingMappings = new Map(existingBinding?.mappings.map((item) => [item.property, item.column]));

  useEffect(() => {
    if (!table) return;
    setTableName(table.name);
    setSelected(new Set(table.columns.map((column) => column.name)));
    setFieldsOpen(false);
  }, [table?.name]);

  const schemaRequest = useRef(0);
  const loadSchema = () => {
    if (!datasource || disabled) return;
    setError('');
    const request = ++schemaRequest.current;
    schemaMutation.mutate(datasource.id, {
      onSuccess: (data) => {
        if (request !== schemaRequest.current) return;
        const next = readTables(data);
        setTables(next);
        setTableName(next[0]?.name ?? '');
        setFieldsOpen(false);
      },
      onError: (error) => {
        if (request !== schemaRequest.current) return;
        setError(localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_schema_error'));
      },
    });
  };

  const plan = planImport(replacing ? undefined : table, selected, properties, existingMappings);

  const apply = () => {
    if (!datasource || !table || disabled || plan.conflicts.length > 0) return;
    // An empty value means this ontology has no binding yet. The merge helper
    // deliberately creates a valid skeleton in that case; only malformed
    // existing YAML must block an import.
    if (hasBindingContent && parsed.error) {
      setError(localize('com_ui_ontology_binding_sync_parse_error'));
      return;
    }
    if (replacing) {
      setError('');
      setReplacementOpen(true);
      return;
    }
    try {
      const nextOntology = addOntologyDataProperties(source, className, plan.add).source;
      const nextBinding = mergeClassBindingFromTable(
        bindingContent ?? '', metadata, className, datasource, table, plan.mappings,
      );
      onApply(nextOntology, nextBinding);
      setError('');
    } catch (cause) {
      setError(localizeOntologyMutationError(localize, cause));
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-dashed border-border-medium p-3">
      <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><Database className="size-4" />{localize('com_ui_ontology_binding_sync_title')}</div>
      <Select value={datasource?.id} disabled={disabled || datasources.length === 0} onValueChange={(value) => { schemaRequest.current += 1; setError(''); setReplacementOpen(false); setDatasourceId(value); setTables([]); setTableName(''); }}>
        <SelectTrigger className="h-9 w-full bg-presentation text-sm"><SelectValue placeholder={localize('com_ui_ontology_binding_no_datasource')} /></SelectTrigger>
        <SelectContent className="!z-[220] border-border-light bg-surface-primary text-text-primary shadow-lg">
          {datasources.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · {item.dbtype}</SelectItem>)}
        </SelectContent>
      </Select>
      <button type="button" onClick={loadSchema} disabled={disabled || !datasource || schemaMutation.isLoading} className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-border-light text-xs hover:bg-surface-hover disabled:opacity-50"><RefreshCw className="size-3.5" />{schemaMutation.isLoading ? localize('com_ui_ontology_binding_sync_loading') : localize('com_ui_ontology_binding_sync_read')}</button>
      {tables.length > 0 && <>
        <SearchableTableSelect
          tables={tables}
          table={table}
          disabled={disabled}
          onValueChange={(value) => {
            setTableName(value);
            setError('');
            setReplacementOpen(false);
          }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setFieldsOpen((current) => !current)}
          aria-expanded={fieldsOpen}
          className="flex min-h-9 w-full items-center gap-2 rounded-md bg-surface-secondary px-2.5 text-left text-xs text-text-primary hover:bg-surface-hover disabled:opacity-50"
        >
          <span className="min-w-0 flex-1 truncate font-mono">{table?.name}</span>
          <span className="shrink-0 text-text-secondary">{localize('com_ui_ontology_binding_sync_selected_fields', { selected: selected.size, total: table?.columns.length ?? 0 })}</span>
          {fieldsOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
        {fieldsOpen && <div className="space-y-2 rounded-md bg-surface-secondary p-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text-secondary">{localize('com_ui_ontology_binding_sync_fields')}</span>
            <span className="flex gap-2">
              <button type="button" disabled={disabled} onClick={() => setSelected(new Set(table?.columns.map((column) => column.name) ?? []))} className="text-primary hover:underline disabled:opacity-50">{localize('com_ui_ontology_binding_sync_select_all')}</button>
              <button type="button" disabled={disabled} onClick={() => setSelected(new Set())} className="text-text-secondary hover:underline disabled:opacity-50">{localize('com_ui_ontology_binding_sync_clear_all')}</button>
            </span>
          </div>
          <div className="max-h-44 space-y-1 overflow-auto">
            {table?.columns.map((column) => <label key={column.name} className="flex items-center gap-2 text-xs text-text-primary"><input type="checkbox" checked={selected.has(column.name)} disabled={disabled} onChange={() => setSelected((current) => { const next = new Set(current); next.has(column.name) ? next.delete(column.name) : next.add(column.name); return next; })} /><span className="min-w-0 flex-1 truncate font-mono">{column.name}</span><span className="text-text-tertiary">{column.type}{column.primary ? ' · PK' : ''}</span></label>)}
          </div>
        </div>}
        {!replacing && <>
          <p className="text-xs text-text-secondary">{localize('com_ui_ontology_binding_sync_summary', { properties: plan.add.length, mappings: plan.mappings.length })}</p>
          <ImportPreview key={`${table?.name}:${schemaMutation.isLoading}`} rows={plan.rows} />
        </>}
        <button
          type="button"
          onClick={apply}
          disabled={disabled || (!replacing && (plan.conflicts.length > 0 || (!plan.add.length && !plan.mappings.length)))}
          className="min-h-9 w-full rounded-md bg-primary text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          {localize(replacing ? 'com_ui_ontology_binding_replace_table' : 'com_ui_ontology_binding_sync_apply')}
        </button>
      </>}
      {replacementOpen && replacing && !disabled && existingBinding && datasource && table && bindingContent && (
        <ClassBindingReplacementDialog
          model={parsed}
          binding={existingBinding}
          connection={datasource.name}
          table={table}
          properties={properties}
          relationships={relationships}
          importColumns={selected}
          onClose={() => setReplacementOpen(false)}
          onApply={({ primaryKeys, mappings, additions }) => {
            const nextBinding = replaceClassBindingFromTable(
              bindingContent, metadata, className, datasource, table, mappings,
              { source: existingBinding.source, primaryKeys, relationships },
            );
            const nextOntology = additions.length ? addOntologyDataProperties(source, className, additions).source : source;
            onApply(nextOntology, nextBinding);
            setReplacementOpen(false);
          }}
        />
      )}
      {error && <p className="text-xs text-text-destructive">{error}</p>}
    </div>
  );
}
