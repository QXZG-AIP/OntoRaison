import { usePendingForm } from './pendingForms';
import { useEffect, useId, useRef, useState } from 'react';
import EntitySelect from './EntitySelect';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronUp, Database, Plus, RefreshCw, X } from 'lucide-react';
import { OGDialog, OGDialogTemplate, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@librechat/client';
import AliasInput from './AliasInput';
import { HintTip } from './HintTip';
import { isValidOntologyIdentifier, localizeOntologyApiError } from './issues';
import { ONTOLOGY_CARDINALITIES, ONTOLOGY_PRIMITIVE_TYPES } from '@ontology/shared';
import { useLocalize } from '~/hooks';
import {
  useDatasourceColumnsMutation,
  useDatasourceSchemaMutation,
  useGetDatasourcesQuery,
} from '~/data-provider';
import type { DatabaseSchemaColumn, DatabaseSchemaTable } from './binding/model';

import { planImport, suggestClassName } from './binding/importPlan';
import ImportPreview from './binding/ImportPreview';
import SearchableTableSelect from './binding/SearchableTableSelect';

export type ClassPropertyDraft = {
  id: string;
  name: string;
  datatype: string;
  description: string;
  required: boolean;
  values: string;
};

export type ClassFunctionDraft = {
  id: string;
  name: string;
  displayName: string;
  description: string;
  definition: string;
};

export type ClassRelationshipDraft = {
  id: string;
  name: string;
  displayName: string;
  to: string;
  cardinality: string;
  description: string;
};

export type ClassDraft = {
  name: string;
  displayName: string;
  aliases: string[];
  description: string;
  properties: ClassPropertyDraft[];
  functions: ClassFunctionDraft[];
  relationships: ClassRelationshipDraft[];
  binding: ClassBindingDraft | null;
};

export type ClassBindingDraft = {
  datasource: { name: string; dbtype: string };
  table: DatabaseSchemaTable;
  mappings: Array<{ property: string; column: string }>;
};

type ClassOption = { name: string; displayName: string };
type ClassFormDraft = Omit<ClassDraft, 'binding'> & {
  binding: (Omit<ClassBindingDraft, 'mappings'> & {
    mappings: Array<{ propertyId: string; column: string }>;
  }) | null;
};
type DialogTab = 'basic' | 'properties' | 'functions' | 'relationships' | 'binding';

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary';

const EMPTY_DRAFT: ClassFormDraft = {
  name: '',
  displayName: '',
  aliases: [],
  description: '',
  properties: [],
  functions: [],
  relationships: [],
  binding: null,
};

const TABS: { id: DialogTab; labelKey: string }[] = [
  { id: 'basic', labelKey: 'com_ui_ontology_basic_information' },
  { id: 'properties', labelKey: 'com_ui_ontology_property_section' },
  { id: 'functions', labelKey: 'com_ui_ontology_function_section' },
  { id: 'relationships', labelKey: 'com_ui_ontology_relationship_section' },
  { id: 'binding', labelKey: 'com_ui_ontology_binding_tab' },
];

type Datasource = { id: string; name: string; dbtype: string };

function readDatasources(data: unknown): Datasource[] {
  const values = (data as { datasources?: Datasource[] } | undefined)?.datasources;
  return Array.isArray(values) ? values.filter((item) => item.id && item.name) : [];
}

function readTables(data: unknown): DatabaseSchemaTable[] {
  const values = (data as { tables?: DatabaseSchemaTable[] } | undefined)?.tables;
  return Array.isArray(values) ? values : [];
}

function readColumns(data: unknown): DatabaseSchemaColumn[] {
  const values = (data as { columns?: DatabaseSchemaColumn[] } | undefined)?.columns;
  return Array.isArray(values) ? values : [];
}



function nextId(counter: { current: number }): string {
  counter.current += 1;
  return `row-${counter.current}`;
}

function TextField({
  label,
  value,
  onChange,
  rows,
  mono = false,
  hint,
  identifier = false,
  placeholder,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  mono?: boolean;
  hint?: string;
  identifier?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  const localize = useLocalize();
  const invalid = identifier && value.trim().length > 0 && !isValidOntologyIdentifier(value);
  const borderClass = invalid ? 'border-border-destructive focus:border-border-destructive' : '';
  return (
    <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
      <span className="flex items-center gap-1">
        {label}
        {required && (
          <span className="text-text-destructive" aria-hidden="true">
            *
          </span>
        )}
        {hint && <HintTip text={hint} />}
      </span>
      {rows ? (
        <textarea
          value={value}
          rows={rows}
          placeholder={placeholder ?? label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} resize-y py-2 leading-5 ${borderClass}`}
        />
      ) : (
        <input
          value={value}
          placeholder={placeholder ?? label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} h-10 ${mono ? 'font-mono' : ''} ${borderClass}`}
        />
      )}
      {invalid && (
        <span className="block font-normal leading-5 text-text-destructive">
          {localize('com_ui_ontology_identifier_invalid')}
        </span>
      )}
    </label>
  );
}

function blankProperty(name: string, description: string, required: boolean, datatype: string, values: string): boolean {
  return !name.trim() && !description.trim() && !required && datatype === 'string' && !values.trim();
}

function blankFunction(row: ClassFunctionDraft): boolean {
  return !row.name.trim() && !row.displayName.trim() && !row.description.trim() && !row.definition.trim();
}

function blankRelationship(row: ClassRelationshipDraft): boolean {
  return (
    !row.name.trim() &&
    !row.displayName.trim() &&
    !row.to.trim() &&
    !row.cardinality.trim() &&
    !row.description.trim()
  );
}

/** Create a class, including its properties, functions, and relationships, without opening the inspector. */
export default function ClassDialog({
  open,
  error,
  classes,
  onClose,
  onSave,
  onErrorClear,
}: {
  open: boolean;
  error: string;
  classes: ClassOption[];
  onClose: () => void;
  onSave: (draft: ClassDraft) => void;
  onErrorClear?: () => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<ClassFormDraft>(EMPTY_DRAFT);
  const [tab, setTab] = useState<DialogTab>('basic');
  const [localError, setLocalError] = useState('');
  // Any edit invalidates both the local validation message and the error the
  // parent passed down from a failed save, so the banner never lingers.
  const clearError = () => {
    setLocalError('');
    onErrorClear?.();
  };
  // Kept in a ref so the reset effect can call the latest clearError without
  // depending on its (per-render) identity, which would reset the draft on
  // every render because onErrorClear is an inline callback in the parent.
  const clearErrorRef = useRef(clearError);
  clearErrorRef.current = clearError;
  const datasourcesQuery = useGetDatasourcesQuery();
  const schemaMutation = useDatasourceSchemaMutation();
  const columnsMutation = useDatasourceColumnsMutation();
  const [datasourceId, setDatasourceId] = useState('');
  const [tables, setTables] = useState<DatabaseSchemaTable[]>([]);
  const [tableName, setTableName] = useState('');
  const [selectedColumns, setSelectedColumns] = useState<Set<string>>(new Set());
  const [importPending, setImportPending] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  usePendingForm(open && (importPending || JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT)));

  const [columnsLoading, setColumnsLoading] = useState(false);
  const fieldsId = useId();
  const rowCounter = useRef(0);
  const schemaRequest = useRef(0);
  const columnsRequest = useRef(0);
  const columnsAttempted = useRef('');

  const datasources = readDatasources(datasourcesQuery.data);
  const datasource = datasources.find((item) => item.id === (datasourceId || datasources[0]?.id));
  const table = tables.find((item) => item.name === tableName) ?? tables[0];

  useEffect(() => {
    schemaRequest.current += 1;
    if (open) {
      setDraft(EMPTY_DRAFT);
      setTab('basic');
      clearErrorRef.current();
      rowCounter.current = 0;
      setDatasourceId('');
      setTables([]);
      setTableName('');
      setSelectedColumns(new Set());
      setImportPending(false);
      setFieldsOpen(false);
      setColumnsLoading(false);
      columnsAttempted.current = '';
      columnsRequest.current += 1;
    }
  }, [open]);

  const className = draft.name.trim();
  const targets = classes.some((item) => item.name === className)
    ? classes
    : className
      ? [...classes, { name: className, displayName: draft.displayName.trim() || className }]
      : classes;

  const updateBasic = (key: 'name' | 'displayName' | 'description', value: string) => {
    clearError();
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const addProperty = () => {
    setDraft((current) => ({
      ...current,
      properties: [
        ...current.properties,
        {
          id: nextId(rowCounter),
          name: '',
          datatype: 'string',
          description: '',
          required: false,
          values: '',
        },
      ],
    }));
  };

  const addFunction = () => {
    setDraft((current) => ({
      ...current,
      functions: [
        ...current.functions,
        {
          id: nextId(rowCounter),
          name: '',
          displayName: '',
          description: '',
          definition: '',
        },
      ],
    }));
  };

  const addRelationship = () => {
    setDraft((current) => ({
      ...current,
      relationships: [
        ...current.relationships,
        {
          id: nextId(rowCounter),
          name: '',
          displayName: '',
          to: '',
          cardinality: '',
          description: '',
        },
      ],
    }));
  };

  const loadSchema = () => {
    if (!datasource) return;
    clearError();
    const request = ++schemaRequest.current;
    schemaMutation.mutate(datasource.id, {
      onSuccess: (data) => {
        if (request !== schemaRequest.current) return;
        const next = readTables(data);
        setTables(next);
        setTableName(next[0]?.name ?? '');
        setImportPending(false);
        columnsAttempted.current = '';
        columnsRequest.current += 1;
      },
      onError: (error) => {
        if (request !== schemaRequest.current) return;
        setLocalError(localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_schema_error'));
      },
    });
  };

  useEffect(() => {
    if (!datasource || !table || datasource.dbtype !== 'mongodb') {
      setColumnsLoading(false);
      return;
    }
    if (table.columns.length > 0) {
      setColumnsLoading(false);
      return;
    }
    const key = `${datasource.id}:${table.name}`;
    if (columnsAttempted.current === key) {
      return;
    }
    columnsAttempted.current = key;
    const request = ++columnsRequest.current;
    setColumnsLoading(true);
    columnsMutation.mutate(
      { id: datasource.id, table: table.name },
      {
        onSuccess: (data) => {
          if (request !== columnsRequest.current) return;
          const columns = readColumns(data);
          setTables((current) =>
            current.map((item) => (item.name === table.name ? { ...item, columns } : item)),
          );
          setSelectedColumns(new Set(columns.map((column) => column.name)));
          setColumnsLoading(false);
        },
        onError: (error) => {
          if (request !== columnsRequest.current) return;
          setLocalError(
            localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_schema_error'),
          );
          setColumnsLoading(false);
        },
      },
    );
  }, [columnsMutation, datasource, localize, table]);

  useEffect(() => {
    if (!table) return;
    setTableName(table.name);
    setSelectedColumns(new Set(table.columns.map((column) => column.name)));
    setFieldsOpen(false);
  }, [table?.name, table?.columns]);

  const sameImportSource = draft.binding?.table.name === table?.name &&
    draft.binding?.datasource.name === datasource?.name;
  const importOnSave = importPending && (!draft.binding || sameImportSource);
  const retainedMappings = sameImportSource
    ? (draft.binding?.mappings ?? []).filter((mapping) =>
      draft.properties.some((property) => property.id === mapping.propertyId))
    : [];
  const importPlan = planImport(table, selectedColumns, draft.properties,
    new Map(retainedMappings.flatMap((mapping) => {
      const property = draft.properties.find((item) => item.id === mapping.propertyId);
      return property ? [[property.name.trim(), mapping.column] as const] : [];
    })));
  const draftWithTableProperties = (): ClassFormDraft => {
    if (!datasource || !table || importPlan.conflicts.length || !importPlan.mappings.length) return draft;
    const additions = importPlan.add.map((property) => ({
      ...property, required: property.required === true, id: nextId(rowCounter), description: '', values: '',
    }));
    const properties = [...draft.properties, ...additions];
    const newMappings = importPlan.mappings.flatMap((mapping) => {
      const property = properties.find((item) => item.name.trim() === mapping.property);
      return property
        ? [{ propertyId: property.id, column: mapping.column }]
        : [];
    });
    if (!newMappings.length) return draft;
    const addedIds = new Set(newMappings.map((mapping) => mapping.propertyId));
    return {
      ...draft,
      name: draft.name.trim() ? draft.name : suggestClassName(table.name),
      properties: [...draft.properties, ...additions.filter((property) => addedIds.has(property.id))],
      binding: { datasource, table, mappings: [...retainedMappings, ...newMappings] },
    };
  };

  const importTableProperties = () => {
    setDraft(draftWithTableProperties());
    setImportPending(false);
    clearError();
  };

  const submit = () => {
    if (importOnSave && importPlan.conflicts.length > 0) {
      setTab('properties');
      setLocalError(localize('com_ui_ontology_class_import_conflicts'));
      return;
    }
    const nextDraft = importOnSave ? draftWithTableProperties() : draft;
    const nextClassName = nextDraft.name.trim();
    if (!nextClassName) {
      setTab('basic');
      setLocalError(localize('com_ui_ontology_name_required'));
      return;
    }
    if (!isValidOntologyIdentifier(nextClassName)) {
      setTab('basic');
      setLocalError(localize('com_ui_ontology_identifier_invalid'));
      return;
    }
    const properties = nextDraft.properties.filter(
      (row) => !blankProperty(row.name, row.description, row.required, row.datatype, row.values),
    );
    const functions = nextDraft.functions.filter((row) => !blankFunction(row));
    const relationships = nextDraft.relationships.filter((row) => !blankRelationship(row));
    if (properties.some((row) => !row.name.trim())) {
      setTab('properties');
      setLocalError(localize('com_ui_ontology_name_required'));
      return;
    }
    if (properties.some((row) => !isValidOntologyIdentifier(row.name))) {
      setTab('properties');
      setLocalError(localize('com_ui_ontology_identifier_invalid'));
      return;
    }
    if (functions.some((row) => !row.name.trim())) {
      setTab('functions');
      setLocalError(localize('com_ui_ontology_name_required'));
      return;
    }
    if (relationships.some((row) => !row.name.trim() || !row.to.trim())) {
      setTab('relationships');
      setLocalError(localize('com_ui_ontology_name_required'));
      return;
    }
    if (functions.some((row) => !isValidOntologyIdentifier(row.name))) {
      setTab('functions');
      setLocalError(localize('com_ui_ontology_identifier_invalid'));
      return;
    }
    if (functions.some((row) => !row.displayName.trim())) {
      setTab('functions');
      setLocalError(localize('com_ui_ontology_display_name_required'));
      return;
    }
    if (relationships.some((row) => !isValidOntologyIdentifier(row.name))) {
      setTab('relationships');
      setLocalError(localize('com_ui_ontology_identifier_invalid'));
      return;
    }
    clearError();
    onSave({
      ...nextDraft,
      name: nextClassName,
      properties,
      binding: nextDraft.binding && {
        ...nextDraft.binding,
        mappings: nextDraft.binding.mappings.flatMap((mapping) => {
          const property = properties.find((item) => item.id === mapping.propertyId);
          return property ? [{ property: property.name.trim(), column: mapping.column }] : [];
        }),
      },
      functions,
      relationships,
    });
  };

  const shownError = localError || error;
  const pendingFieldCount = importOnSave && !importPlan.conflicts.length ? importPlan.mappings.length : 0;

  const propertyGenerator = (
    <div className="space-y-3 rounded-xl border border-dashed border-border-medium p-3">
      <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><Database className="size-4" />{localize('com_ui_ontology_binding_sync_title')}</div>
      <Select value={datasource?.id} disabled={datasources.length === 0} onValueChange={(value) => { schemaRequest.current += 1; clearError(); setDatasourceId(value); setTables([]); setTableName(''); setImportPending(false); }}>
        <SelectTrigger className="h-9 w-full bg-presentation text-sm"><SelectValue placeholder={localize('com_ui_ontology_binding_no_datasource')} /></SelectTrigger>
        <SelectContent className="!z-[250] border-border-light bg-surface-primary text-text-primary shadow-lg">
          {datasources.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · {item.dbtype}</SelectItem>)}
        </SelectContent>
      </Select>
      <button type="button" onClick={loadSchema} disabled={!datasource || schemaMutation.isLoading} className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-border-light text-xs hover:bg-surface-hover disabled:opacity-50">
        <RefreshCw className="size-3.5" />{schemaMutation.isLoading ? localize('com_ui_ontology_binding_sync_loading') : localize('com_ui_ontology_binding_sync_read')}
      </button>
      {tables.length > 0 && <>
        <SearchableTableSelect
          tables={tables}
          table={table}
          onValueChange={(value) => {
            setTableName(value);
            setImportPending(false);
            clearError();
          }}
        />
        {columnsLoading ? (
          <p className="text-xs text-text-secondary">
            {localize('com_ui_ontology_binding_sync_loading')}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => setFieldsOpen((current) => !current)}
          aria-expanded={fieldsOpen}
          aria-controls={fieldsId}
          className="flex min-h-9 w-full items-center gap-2 rounded-md bg-surface-secondary px-2.5 text-left text-xs text-text-primary hover:bg-surface-hover"
        >
          <span className="min-w-0 flex-1 truncate font-mono">{table?.name}</span><span className="shrink-0 text-text-secondary">{localize('com_ui_ontology_binding_sync_selected_fields', { selected: selectedColumns.size, total: table?.columns.length ?? 0 })}</span>{fieldsOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
        <div id={fieldsId} hidden={!fieldsOpen} className="space-y-2 rounded-md bg-surface-secondary p-2">
          {fieldsOpen && table && <>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSelectedColumns(new Set(table.columns.map((column) => column.name)));
                  setImportPending(true);
                  clearError();
                }}
                className="min-h-8 rounded px-2 text-primary hover:underline focus-visible:ring-2 focus-visible:ring-primary"
              >
                {localize('com_ui_ontology_binding_sync_select_all')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedColumns(new Set());
                  setImportPending(false);
                  clearError();
                }}
                className="min-h-8 rounded px-2 text-text-secondary hover:underline focus-visible:ring-2 focus-visible:ring-primary"
              >
                {localize('com_ui_ontology_binding_sync_clear_all')}
              </button>
            </div>
            <div className="max-h-44 space-y-1 overflow-auto">
              {table.columns.map((column) => (
                <label key={column.name} className="flex items-center gap-2 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={selectedColumns.has(column.name)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelectedColumns((current) => {
                        const next = new Set(current);
                        if (checked) next.add(column.name);
                        else next.delete(column.name);
                        return next;
                      });
                      setImportPending(true);
                      clearError();
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate font-mono">{column.name}</span>
                  <span className="text-text-tertiary">{column.type}{column.primary ? ' · PK' : ''}</span>
                </label>
              ))}
            </div>
          </>}
        </div>
        <ImportPreview key={`${table?.name}:${schemaMutation.isLoading}`} rows={importPlan.rows} />
        <button type="button" onClick={importTableProperties} disabled={!importPlan.mappings.length || importPlan.conflicts.length > 0} className="min-h-9 w-full rounded-md bg-primary text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40">{localize('com_ui_ontology_class_import_table_properties', { count: selectedColumns.size })}</button>
        {pendingFieldCount > 0 && (
          <p className="text-xs text-text-secondary">
            {localize('com_ui_ontology_class_import_pending', { count: pendingFieldCount })}
          </p>
        )}
      </>}
    </div>
  );

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_ontology_class_create')}
        className="w-11/12 max-w-3xl"
        main={
          <div className="flex max-h-[70vh] flex-col gap-4">
            <div className="flex shrink-0 gap-1 rounded-lg bg-surface-secondary p-1" role="tablist">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`min-h-9 flex-1 rounded-md px-2 text-xs font-medium ${
                    tab === item.id
                      ? 'bg-surface-primary text-text-primary shadow-sm'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {localize(item.labelKey)}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {tab === 'basic' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      label={localize('com_ui_ontology_internal_name')}
                      value={draft.name}
                      onChange={(value) => updateBasic('name', value)}
                      mono
                      identifier
                      required
                    />
                    <TextField
                      label={localize('com_ui_ontology_display_name')}
                      value={draft.displayName}
                      onChange={(value) => updateBasic('displayName', value)}
                      placeholder={localize('com_ui_ontology_class_display_name_placeholder')}
                    />
                  </div>
                  <AliasInput
                    label={localize('com_ui_ontology_aliases')}
                    hint={localize('com_ui_ontology_aliases_hint')}
                    placeholder={localize('com_ui_ontology_aliases_placeholder')}
                    value={draft.aliases}
                    onChange={(aliases) => {
                      clearError();
                      setDraft((current) => ({ ...current, aliases }));
                    }}
                  />
                  <TextField
                    label={localize('com_ui_description')}
                    hint={localize('com_ui_ontology_description_hint')}
                    value={draft.description}
                    onChange={(value) => updateBasic('description', value)}
                    rows={3}
                    placeholder={localize('com_ui_ontology_class_description_placeholder')}
                  />
                </>
              )}
              {tab === 'properties' && (
                <div className="space-y-3">
                {propertyGenerator}
                <ChildList
                  emptyLabel={localize('com_ui_ontology_class_properties_empty')}
                  addLabel={localize('com_ui_ontology_class_add_property')}
                  onAdd={addProperty}
                  count={draft.properties.length}
                >
                  {draft.properties.map((row) => (
                    <div key={row.id} className="space-y-3 rounded-lg border border-border-light p-3">
                      <RowHeader
                        label={localize('com_ui_delete')}
                        onRemove={() =>
                          setDraft((current) => ({
                            ...current,
                            properties: current.properties.filter((item) => item.id !== row.id),
                          }))
                        }
                      />
                      <TextField
                        label={localize('com_ui_ontology_internal_name')}
                        value={row.name}
                        onChange={(value) => {
                          clearError();
                          setDraft((current) => ({
                            ...current,
                            properties: current.properties.map((item) =>
                              item.id === row.id ? { ...item, name: value } : item,
                            ),
                          }));
                        }}
                        mono
                        identifier
                        required
                      />
                      <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                        <span>{localize('com_ui_ontology_datatype')}</span>
                        <select
                          value={row.datatype}
                          onChange={(event) => {
                            const datatype = event.currentTarget.value;
                            setDraft((current) => ({
                              ...current,
                              properties: current.properties.map((item) =>
                                item.id === row.id ? { ...item, datatype } : item,
                              ),
                            }));
                          }}
                          className={`${INPUT} h-10`}
                        >
                          {ONTOLOGY_PRIMITIVE_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </label>
                      {row.datatype === 'enum' && (
                        <TextField
                          label={localize('com_ui_ontology_enum_values')}
                          value={row.values}
                          onChange={(value) =>
                            setDraft((current) => ({
                              ...current,
                              properties: current.properties.map((item) =>
                                item.id === row.id ? { ...item, values: value } : item,
                              ),
                            }))
                          }
                          rows={3}
                        />
                      )}
                      <TextField
                        label={localize('com_ui_description')}
                        hint={localize('com_ui_ontology_description_hint')}
                        value={row.description}
                        onChange={(value) =>
                          setDraft((current) => ({
                            ...current,
                            properties: current.properties.map((item) =>
                              item.id === row.id ? { ...item, description: value } : item,
                            ),
                          }))
                        }
                        rows={2}
                      />
                      <label className="flex min-h-10 items-center gap-2 text-sm text-text-primary">
                        <input
                          type="checkbox"
                          checked={row.required}
                          onChange={(event) => {
                            const required = event.currentTarget.checked;
                            setDraft((current) => ({
                              ...current,
                              properties: current.properties.map((item) =>
                                item.id === row.id ? { ...item, required } : item,
                              ),
                            }));
                          }}
                          className="size-4 accent-primary"
                        />
                        {localize('com_ui_ontology_required_property')}
                      </label>
                    </div>
                  ))}
                </ChildList>
                </div>
              )}
              {tab === 'functions' && (
                <ChildList
                  emptyLabel={localize('com_ui_ontology_class_functions_empty')}
                  addLabel={localize('com_ui_ontology_class_add_function')}
                  onAdd={addFunction}
                  count={draft.functions.length}
                >
                  {draft.functions.map((row) => (
                    <div key={row.id} className="space-y-3 rounded-lg border border-border-light p-3">
                      <RowHeader
                        label={localize('com_ui_delete')}
                        onRemove={() =>
                          setDraft((current) => ({
                            ...current,
                            functions: current.functions.filter((item) => item.id !== row.id),
                          }))
                        }
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <TextField
                          label={localize('com_ui_ontology_internal_name')}
                          value={row.name}
                          onChange={(value) => {
                            clearError();
                            setDraft((current) => ({
                              ...current,
                              functions: current.functions.map((item) =>
                                item.id === row.id ? { ...item, name: value } : item,
                              ),
                            }));
                          }}
                          mono
                          identifier
                          required
                        />
                        <TextField
                          label={localize('com_ui_ontology_display_name')}
                          value={row.displayName}
                          onChange={(value) => {
                            clearError();
                            setDraft((current) => ({
                              ...current,
                              functions: current.functions.map((item) =>
                                item.id === row.id ? { ...item, displayName: value } : item,
                              ),
                            }));
                          }}
                          required
                        />
                      </div>
                      <TextField
                        label={localize('com_ui_description')}
                        hint={localize('com_ui_ontology_description_hint')}
                        value={row.description}
                        onChange={(value) =>
                          setDraft((current) => ({
                            ...current,
                            functions: current.functions.map((item) =>
                              item.id === row.id ? { ...item, description: value } : item,
                            ),
                          }))
                        }
                        rows={2}
                      />
                      <TextField
                        label={localize('com_ui_ontology_definition')}
                        value={row.definition}
                        onChange={(value) =>
                          setDraft((current) => ({
                            ...current,
                            functions: current.functions.map((item) =>
                              item.id === row.id ? { ...item, definition: value } : item,
                            ),
                          }))
                        }
                        rows={3}
                      />
                    </div>
                  ))}
                </ChildList>
              )}
              {tab === 'relationships' && (
                <ChildList
                  emptyLabel={localize('com_ui_ontology_class_relationships_empty')}
                  addLabel={localize('com_ui_ontology_add_relationship')}
                  onAdd={addRelationship}
                  count={draft.relationships.length}
                >
                  {draft.relationships.map((row) => (
                    <div key={row.id} className="space-y-3 rounded-lg border border-border-light p-3">
                      <RowHeader
                        label={localize('com_ui_delete')}
                        onRemove={() =>
                          setDraft((current) => ({
                            ...current,
                            relationships: current.relationships.filter((item) => item.id !== row.id),
                          }))
                        }
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <TextField
                          label={localize('com_ui_ontology_internal_name')}
                          value={row.name}
                          onChange={(value) => {
                            clearError();
                            setDraft((current) => ({
                              ...current,
                              relationships: current.relationships.map((item) =>
                                item.id === row.id ? { ...item, name: value } : item,
                              ),
                            }));
                          }}
                          mono
                          identifier
                          required
                        />
                        <TextField
                          label={localize('com_ui_ontology_display_name')}
                          value={row.displayName}
                          onChange={(value) =>
                            setDraft((current) => ({
                              ...current,
                              relationships: current.relationships.map((item) =>
                                item.id === row.id ? { ...item, displayName: value } : item,
                              ),
                            }))
                          }
                        />
                      </div>
                      <EntitySelect
                        entities={targets}
                        endpoint="to"
                        value={row.to}
                        required
                        onValueChange={(to) =>
                          setDraft((current) => ({
                            ...current,
                            relationships: current.relationships.map((item) =>
                              item.id === row.id ? { ...item, to } : item,
                            ),
                          }))
                        }
                      />
                      <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                        <span>{localize('com_ui_ontology_cardinality')}</span>
                        <select
                          value={row.cardinality}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              relationships: current.relationships.map((item) =>
                                item.id === row.id ? { ...item, cardinality: event.target.value } : item,
                              ),
                            }))
                          }
                          className={`${INPUT} h-10`}
                        >
                          <option value="">{localize('com_ui_none')}</option>
                          {ONTOLOGY_CARDINALITIES.map((item) => (
                            <option key={item} value={item}>
                              {localize(`com_ui_ontology_cardinality_${item.replaceAll('-', '_')}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <TextField
                        label={localize('com_ui_description')}
                        hint={localize('com_ui_ontology_description_hint')}
                        value={row.description}
                        onChange={(value) =>
                          setDraft((current) => ({
                            ...current,
                            relationships: current.relationships.map((item) =>
                              item.id === row.id ? { ...item, description: value } : item,
                            ),
                          }))
                        }
                        rows={2}
                      />
                    </div>
                  ))}
                </ChildList>
              )}
              {tab === 'binding' && (
                <div className="space-y-3">
                  {pendingFieldCount > 0 ? (
                    <p className="text-xs leading-5 text-text-secondary">
                      {localize('com_ui_ontology_class_import_pending', { count: pendingFieldCount })}
                    </p>
                  ) : draft.binding ? <>
                    <div className="rounded-xl border border-border-light bg-surface-secondary p-3">
                      <p className="font-mono text-sm text-text-primary">{draft.binding.datasource.name} / {draft.binding.table.name}</p>
                      <p className="mt-1 text-xs text-text-secondary">{localize('com_ui_ontology_class_binding_ready', { table: draft.binding.table.name, count: draft.binding.mappings.length })}</p>
                    </div>
                    <button type="button" onClick={() => setTab('properties')} className="min-h-10 w-full rounded-lg border border-border-light text-sm text-text-primary hover:bg-surface-hover">{localize('com_ui_ontology_class_edit_properties')}</button>
                  </> : <>
                    <p className="text-xs leading-5 text-text-secondary">{localize('com_ui_ontology_class_binding_hint')}</p>
                    <button type="button" onClick={() => setTab('properties')} className="min-h-10 w-full rounded-lg border border-border-light text-sm text-text-primary hover:bg-surface-hover">{localize('com_ui_ontology_class_go_to_properties')}</button>
                  </>}
                </div>
              )}
              {shownError && (
                <p role="alert" className="rounded-lg border border-border-destructive bg-surface-destructive/10 p-3 text-xs leading-5 text-text-destructive">
                  {shownError}
                </p>
              )}
            </div>
          </div>
        }
        selection={{
          selectHandler: submit,
          selectText: localize('com_ui_confirm'),
        }}
      />
    </OGDialog>
  );
}

function ChildList({
  count,
  addLabel,
  emptyLabel,
  onAdd,
  children,
}: {
  count: number;
  addLabel: string;
  emptyLabel: string;
  onAdd: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      {count === 0 && <p className="text-sm text-text-secondary">{emptyLabel}</p>}
      {children}
      <button
        type="button"
        onClick={onAdd}
        className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-medium text-sm text-text-secondary hover:bg-surface-hover"
      >
        <Plus className="size-4" aria-hidden="true" />
        {addLabel}
      </button>
    </div>
  );
}

function RowHeader({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={onRemove}
        className="flex size-8 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary"
        aria-label={label}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
