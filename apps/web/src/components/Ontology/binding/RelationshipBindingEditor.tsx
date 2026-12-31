import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@librechat/client';
import {
  useDatasourceSchemaMutation,
  useGetDatasourcesQuery,
} from '~/data-provider';
import { pairPrecheck, type PairIssue } from '../validationGate';
import { useLocalize } from '~/hooks';
import { localizeOntologyApiError, localizeOntologyMutationError } from '../issues';
import { DiagnosticList } from '../diagnostics/DiagnosticsSummary';
import { parseOntology, type OntologyIndividual, type OntologyMetadata, type OntologyRelationship } from '../model';
import {
  isTypeMismatch,
  parseBinding,
  relationshipBindingTable,
  removeRelationshipBinding,
  resolveSource,
  setRelationshipBinding,
  type BindingModel,
  type DatabaseSchemaTable,
  type RelationshipBindingEnd,
} from './model';
import { usePendingForm } from '../pendingForms';
import SearchableTableSelect from './SearchableTableSelect';

type Side = 'source' | 'target';
type Endpoint = { connection: string; alias?: string; table?: DatabaseSchemaTable; keys: string[] };
type Datasource = { id: string; name: string; dbtype: string };
type Join = Record<Side, string>;
type ValueMapRow = { sourceValue: string; individual: string };

const SIDES = ['source', 'target'] as const;
const BUTTON = 'min-h-9 rounded-lg border border-border-light px-3 text-xs hover:bg-surface-hover disabled:opacity-40';
const PRIMARY = 'min-h-9 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-40';

function initialEndpoint(model: BindingModel | null, end: RelationshipBindingEnd | undefined, className: string): Endpoint {
  const table = relationshipBindingTable(model, end, className);
  const alias = table?.datasource || end?.datasource.split('.tables.')[0];
  const datasource = model?.datasources.find((item) => item.alias === alias);
  const classBinding = model?.classBindings.get(className);
  const classKeys = classBinding?.source === table?.path ? classBinding?.primaryKeys : undefined;
  const keys = end?.keys.length ? end.keys : classKeys?.length ? classKeys : table?.primaryKeys ?? [];
  return {
    connection: datasource?.connection || alias || '',
    alias,
    table: table && {
      name: table.name,
      columns: table.columns.map((column) => ({ ...column, primary: table.primaryKeys.includes(column.name) })),
    },
    keys,
  };
}

function BindingSelect({ label, value, options, onChange, disabled }: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled || !options.length}>
      <SelectTrigger aria-label={label} className="h-9 min-w-0 w-full bg-presentation text-xs">
        <SelectValue placeholder={localize('com_ui_select')} />
      </SelectTrigger>
      <SelectContent className="!z-[220] border-border-light bg-surface-primary text-text-primary shadow-lg">
        {options.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function EndpointEditor({ className, side, value, datasources, onChange }: {
  className: string;
  side: Side;
  value: Endpoint;
  datasources: Datasource[];
  onChange: (value: Endpoint) => void;
}) {
  const localize = useLocalize();
  const schema = useDatasourceSchemaMutation();
  const request = useRef(0);
  const [loaded, setLoaded] = useState<DatabaseSchemaTable[]>([]);
  const [error, setError] = useState('');
  const datasource = datasources.find((item) => item.name === value.connection);
  const title = `${localize(side === 'source' ? 'com_ui_ontology_from' : 'com_ui_ontology_to')} · ${className}`;
  const tables = loaded.some((table) => table.name === value.table?.name) || !value.table
    ? loaded : [value.table, ...loaded];

  const load = () => {
    if (!datasource) return;
    const id = ++request.current;
    setError('');
    schema.mutate(datasource.id, {
      onSuccess: (response) => {
        if (request.current !== id) return;
        const tables = (response as { tables?: DatabaseSchemaTable[] }).tables ?? [];
        setLoaded(tables);
        const table = tables.find((item) => item.name === value.table?.name);
        if (table) onChange({ ...value, table });
        if (!tables.length) setError(localize('com_ui_ontology_binding_no_tables'));
      },
      onError: (error) => {
        if (request.current === id) setError(localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_schema_error'));
      },
    });
  };

  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border border-border-light px-2.5 pb-2.5">
      <legend className="px-1 text-xs font-medium text-text-primary">{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        <BindingSelect
          label={`${title} · ${localize('com_nav_setting_datasources')}`}
          value={value.connection}
          options={datasources.map((item) => ({ value: item.name, label: item.name }))}
          onChange={(connection) => {
            request.current++;
            setLoaded([]);
            setError('');
            onChange({ connection, keys: [] });
          }}
        />
        <button type="button" className={BUTTON} onClick={load} disabled={!datasource || schema.isLoading}>
          {localize('com_ui_ontology_binding_sync_read')}
        </button>
      </div>
      <SearchableTableSelect
        label={`${title} · ${localize('com_ui_ontology_binding_table')}`}
        tables={tables}
        table={value.table}
        disabled={schema.isLoading}
        onValueChange={(name) => {
          const table = tables.find((item) => item.name === name);
          if (table) onChange({ ...value, table, keys: table.columns.filter((column) => column.primary).map((column) => column.name) });
        }}
      />
      {value.table && (
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer">
            {localize('com_ui_ontology_relationship_binding_keys', { keys: value.keys.join(', ') || '—' })}
          </summary>
          <div className="mt-1 max-h-28 overflow-auto">
            {value.table.columns.map((column) => (
              <label key={column.name} className="flex items-center gap-2 py-1">
                <input type="checkbox" disabled={schema.isLoading} checked={value.keys.includes(column.name)} onChange={(event) => {
                  const keys = event.target.checked ? [...value.keys, column.name] : value.keys.filter((key) => key !== column.name);
                  onChange({ ...value, keys });
                }} />
                <span className="truncate font-mono">{column.name}</span>
              </label>
            ))}
          </div>
        </details>
      )}
      {error && <p role="alert" className="text-xs text-text-destructive">{error}</p>}
    </fieldset>
  );
}

function rowsFromMap(map: Record<string, string> | undefined): ValueMapRow[] {
  return Object.entries(map ?? {}).map(([sourceValue, individual]) => ({ sourceValue, individual }));
}

function mapFromRows(rows: ValueMapRow[]): Record<string, string> | undefined {
  const entries = rows
    .map((row) => [row.sourceValue.trim(), row.individual.trim()] as const)
    .filter(([sourceValue, individual]) => sourceValue && individual);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function ValueMapEditor({ side, className, individuals, rows, disabled, onChange }: {
  side: Side;
  className: string;
  individuals: OntologyIndividual[];
  rows: ValueMapRow[];
  disabled: boolean;
  onChange: (rows: ValueMapRow[]) => void;
}) {
  const localize = useLocalize();
  const candidates = individuals.filter((item) => item.typeRef === className);
  const addLabel = localize('com_ui_ontology_relationship_binding_value_map_add');
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-text-primary">
        {`${localize(side === 'source' ? 'com_ui_ontology_from' : 'com_ui_ontology_to')} · ${className}`}
      </p>
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1">
          <input
            aria-label={localize('com_ui_ontology_relationship_binding_value_map_source')}
            className="h-9 min-w-0 rounded-lg border border-border-light bg-presentation px-2 text-xs"
            value={row.sourceValue}
            disabled={disabled}
            onChange={(event) => onChange(rows.map((item, i) => i === index ? { ...item, sourceValue: event.target.value } : item))}
          />
          <BindingSelect
            label={localize('com_ui_ontology_relationship_binding_value_map_individual')}
            value={row.individual}
            disabled={disabled}
            options={candidates.map((item) => ({ value: item.name, label: item.name }))}
            onChange={(individual) => onChange(rows.map((item, i) => i === index ? { ...item, individual } : item))}
          />
          <button
            type="button"
            aria-label={localize('com_ui_ontology_relationship_binding_value_map_remove')}
            className="rounded p-1 hover:bg-surface-hover disabled:opacity-40"
            disabled={disabled}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        aria-label={`${addLabel} · ${className}`}
        className={`${BUTTON} inline-flex items-center gap-1`}
        disabled={disabled}
        onClick={() => onChange([...rows, { sourceValue: '', individual: '' }])}
      >
        <Plus className="size-3.5" />{addLabel}
      </button>
    </div>
  );
}

export default function RelationshipBindingEditor({ ontologyId, ontologyContent, content, metadata, relationship, disabled, saving, dirty, onChange, onCancel }: {
  ontologyId: string;
  ontologyContent: string;
  content: string | null;
  metadata: OntologyMetadata;
  relationship: OntologyRelationship;
  disabled: boolean;
  saving: boolean;
  dirty: boolean;
  onChange: (content: string) => void;
  onCancel: () => void;
}) {
  const localize = useLocalize();
  const [validationIssues, setValidationIssues] = useState<PairIssue[]>([]);
  const name = relationship.definitionName || relationship.name;
  const model = content ? parseBinding(content) : null;
  const binding = model?.relationshipBindings.find((item) => item.name === name);
  const occupied = binding && (binding.source.className !== relationship.from || binding.target.className !== relationship.to);
  const usesOtherSource = model && binding && SIDES.some((side) => {
    const source = resolveSource(model, binding[side].datasource);
    return source && source.kind !== 'tables';
  });
  const [editing, setEditing] = useState(false);
  const blocked = disabled || saving || Boolean(model?.error || occupied);
  const sourceJoin = binding?.source.joinOn.length ? binding.source.joinOn : binding?.source.keys;
  const targetJoin = binding?.target.joinOn.length ? binding.target.joinOn : binding?.target.keys;
  useEffect(() => {
    if (!content) {
      setValidationIssues([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const result = pairPrecheck(ontologyContent, content);
      setValidationIssues([...result.errors, ...result.warnings]);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [content, ontologyContent, ontologyId]);


  return (
    <div className="space-y-3">
      {occupied ? (
        <p role="status" className="text-xs text-text-secondary">{localize('com_ui_ontology_relationship_binding_occupied')}</p>
      ) : binding && !editing ? (
        <div className="space-y-1 rounded-lg bg-surface-secondary p-3 text-xs">
          {SIDES.map((side) => {
            const end = binding[side];
            const table = (model && resolveSource(model, end.datasource)) ??
              relationshipBindingTable(model, end, end.className);
            const columns = side === 'source' ? sourceJoin : targetJoin;
            return <p key={side} className="break-all font-mono">{end.className} · {table?.path ?? end.datasource} ({columns?.join(', ')})</p>;
          })}
        </div>
      ) : !editing && (
        <p className="text-xs text-text-secondary">{localize('com_ui_ontology_binding_entity_none')}</p>
      )}
      <DiagnosticList issues={validationIssues.map((issue) => issue.located)} />
      {usesOtherSource && <p className="text-xs text-text-secondary">{localize('com_ui_ontology_relationship_binding_edit_yaml')}</p>}
      {editing && !blocked && !usesOtherSource ? (
        <RelationshipForm
          content={content}
          metadata={metadata}
          model={model}
          relationship={relationship}
          onCancel={() => setEditing(false)}
          ontologyContent={ontologyContent}
          onApply={(next) => {
            onChange(next);
            setEditing(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} disabled={blocked || Boolean(usesOtherSource)} onClick={() => setEditing(true)}>
            {localize(binding ? 'com_ui_ontology_relationship_binding_edit' : 'com_ui_ontology_relationship_binding_add')}
          </button>
          {binding && content && !occupied && (
            <button
              type="button"
              className={`${BUTTON} text-text-destructive`}
              disabled={blocked}
              onClick={() => onChange(removeRelationshipBinding(content, name))}
            >
              {localize('com_ui_ontology_relationship_binding_remove')}
            </button>
          )}
          {dirty && (
            <button type="button" className={BUTTON} disabled={saving} onClick={onCancel}>
              {localize('com_ui_cancel')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function RelationshipForm({ content, metadata, model, relationship, ontologyContent, onApply, onCancel }: {
  content: string | null;
  metadata: OntologyMetadata;
  model: BindingModel | null;
  relationship: OntologyRelationship;
  ontologyContent: string;
  onApply: (content: string) => void;
  onCancel: () => void;
}) {
  const localize = useLocalize();
  const query = useGetDatasourcesQuery();
  const name = relationship.definitionName || relationship.name;
  const existing = model?.relationshipBindings.find((item) => item.name === name);
  const classNames = { source: relationship.from, target: relationship.to };
  const [endpoints, setEndpoints] = useState(() => ({
    source: initialEndpoint(model, existing?.source, relationship.from),
    target: initialEndpoint(model, existing?.target, relationship.to),
  }));
  const [joins, setJoins] = useState<Join[]>(() => {
    const source = existing?.source.joinOn.length ? existing.source.joinOn : existing?.source.keys ?? [];
    const target = existing?.target.joinOn.length ? existing.target.joinOn : existing?.target.keys ?? [];
    return Array.from({ length: Math.max(source.length, target.length, 1) }, (_, index) => ({
      source: source[index] ?? '', target: target[index] ?? '',
    }));
  });
  const individuals = parseOntology(ontologyContent).individuals;
  const [valueMaps, setValueMaps] = useState(() => ({
    source: rowsFromMap(existing?.source.fromValueMap),
    target: rowsFromMap(existing?.target.toValueMap),
  }));
  const fields = JSON.stringify({ joins, valueMaps, endpoints: SIDES.map((side) => {
    const { connection, table, keys } = endpoints[side];
    return [connection, table?.name, keys];
  }) });
  const initialFields = useRef(fields);
  usePendingForm(fields !== initialFields.current);
  const [error, setError] = useState('');
  const datasources: Datasource[] = (query.data as { datasources?: Datasource[] } | undefined)?.datasources ?? [];

  const changeEndpoint = (side: Side, value: Endpoint) => {
    if (value.connection !== endpoints[side].connection || value.table?.name !== endpoints[side].table?.name) {
      setJoins((items) => items.map((item) => ({ ...item, [side]: '' })));
    }
    setEndpoints((current) => ({ ...current, [side]: value }));
  };

  const columns = (side: Side) => endpoints[side].table?.columns ?? [];
  const mappedSide: Side | null = valueMaps.target.length ? 'target' : valueMaps.source.length ? 'source' : null;
  const mismatch = !mappedSide && joins.some((join) => isTypeMismatch(
    columns('source').find((column) => column.name === join.source)?.type,
    columns('target').find((column) => column.name === join.target)?.type,
  ));
  const mapsComplete = SIDES.every((side) =>
    valueMaps[side].every((row) => row.sourceValue.trim() && row.individual.trim()),
  );
  const complete = mapsComplete && (mappedSide == null || joins.length === 1) && SIDES.every((side) => {
    const endpoint = endpoints[side];
    const names = new Set(columns(side).map((column) => column.name));
    if (mappedSide === side) {
      return Boolean(endpoint.connection && endpoint.table);
    }
    return endpoint.connection && endpoint.table && endpoint.keys.length &&
      endpoint.keys.every((key) => names.has(key)) &&
      joins.every((join) => names.has(join[side])) &&
      new Set(joins.map((join) => join[side])).size === joins.length;
  });

  const suggest = (keySide: Side, foreignSide: Side): Join[] => {
    const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const keyEndpoint = endpoints[keySide];
    const pairs = keyEndpoint.keys.flatMap((key) => {
      const keyColumn = columns(keySide).find((column) => column.name === key);
      const normalizedKey = normalize(key);
      const candidates = new Set([
        normalize(classNames[keySide] + key),
        normalize((keyEndpoint.table?.name ?? '') + key),
        ...(normalizedKey !== 'id' ? [normalizedKey] : []),
      ]);
      const matches = columns(foreignSide).filter((column) =>
        candidates.has(normalize(column.name)) && !isTypeMismatch(keyColumn?.type, column.type));
      if (!keyColumn || matches.length !== 1) return [];
      const foreign = matches[0].name;
      return [keySide === 'source' ? { source: key, target: foreign } : { source: foreign, target: key }];
    });
    return pairs.length === keyEndpoint.keys.length &&
      new Set(pairs.map((pair) => pair[foreignSide])).size === pairs.length ? pairs : [];
  };
  const sourceSuggestion = suggest('source', 'target');
  const targetSuggestion = suggest('target', 'source');
  const suggested = sourceSuggestion.length && targetSuggestion.length
    ? JSON.stringify(sourceSuggestion) === JSON.stringify(targetSuggestion) ? sourceSuggestion : []
    : sourceSuggestion.length ? sourceSuggestion : targetSuggestion;

  const apply = () => {
    const { source, target } = endpoints;
    if (!complete || mismatch || !source.table || !target.table) return;
    const selection = (endpoint: Endpoint, table: DatabaseSchemaTable) => ({
      datasource: {
        name: endpoint.connection,
        dbtype: datasources.find((item) => item.name === endpoint.connection)?.dbtype ||
          model?.datasources.find((item) => item.alias === endpoint.alias)?.type || 'rdbms',
      },
      alias: endpoint.alias,
      table,
    });
    const toValueMap = mapFromRows(valueMaps.target);
    const fromValueMap = mapFromRows(valueMaps.source);
    const end = (side: Side): RelationshipBindingEnd => {
      const mapped = side === 'target' ? Boolean(toValueMap) : Boolean(fromValueMap);
      const oppositeJoin = joins.map((join) => join[side === 'source' ? 'target' : 'source']).filter(Boolean);
      return {
        className: classNames[side],
        datasource: '',
        keys: mapped && oppositeJoin.length ? oppositeJoin : endpoints[side].keys,
        joinOn: mapped ? [] : joins.map((join) => join[side]),
        ...(side === 'target' && toValueMap ? { toValueMap } : {}),
        ...(side === 'source' && fromValueMap ? { fromValueMap } : {}),
      };
    };
    try {
      onApply(setRelationshipBinding(content ?? '', metadata, { name, source: end('source'), target: end('target') }, {
        source: selection(source, source.table),
        target: selection(target, target.table),
      }));
    } catch (error) {
      setError(localizeOntologyMutationError(localize, error));
    }
  };

  return (
    <div className="space-y-3">
      {SIDES.map((side) => (
        <EndpointEditor key={side} side={side} className={classNames[side]} value={endpoints[side]} datasources={datasources} onChange={(value) => changeEndpoint(side, value)} />
      ))}
      {SIDES.map((side) => (
        <ValueMapEditor
          key={`${side}-map`}
          side={side}
          className={classNames[side]}
          individuals={individuals}
          rows={valueMaps[side]}
          disabled={mappedSide != null && mappedSide !== side}
          onChange={(rows) => {
            setValueMaps((current) => ({ ...current, [side]: rows }));
            if (valueMaps[side].length && !rows.length) {
              const table = endpoints[side].table;
              const keys = table?.columns.filter((column) => column.primary).map((column) => column.name) ?? [];
              setEndpoints((current) => ({
                ...current,
                [side]: { ...current[side], keys },
              }));
              setJoins((items) => items.map((item) => ({ ...item, [side]: keys[0] ?? '' })));
            }
          }}
        />
      ))}
      <div className="space-y-2">
        <p className="text-xs font-medium text-text-primary">{localize('com_ui_ontology_relationship_binding_join')}</p>
        <p className="text-xs text-text-secondary">{localize('com_ui_ontology_relationship_binding_help')}</p>
        {joins.map((join, index) => (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1">
            {SIDES.map((side) => (
              <div key={side} className={side === 'source' ? 'col-start-1 row-start-1' : 'col-start-3 row-start-1'}>
                <BindingSelect
                  label={`${classNames[side]} · ${localize(side === 'source' ? 'com_ui_ontology_from' : 'com_ui_ontology_to')} · ${index + 1}`}
                  value={join[side]}
                  onChange={(value) => setJoins((items) => items.map((item, i) => i === index ? { ...item, [side]: value } : item))}
                  options={columns(side).map((column) => ({ value: column.name, label: column.name }))}
                />
              </div>
            ))}
            <span aria-hidden="true" className="col-start-2 row-start-1 text-text-secondary">=</span>
            <button type="button" aria-label={localize('com_ui_delete')} className="col-start-4 row-start-1 rounded p-1 hover:bg-surface-hover disabled:opacity-40" disabled={joins.length === 1} onClick={() => setJoins((items) => items.filter((_, i) => i !== index))}>
              <X className="size-4" />
            </button>
          </div>
        ))}
        <button type="button" className={`${BUTTON} inline-flex items-center gap-1`} disabled={mappedSide != null} onClick={() => setJoins((items) => [...items, { source: '', target: '' }])}>
          <Plus className="size-3.5" />{localize('com_ui_ontology_relationship_binding_add_pair')}
        </button>
        {suggested.length > 0 && joins.every((join) => !join.source && !join.target) && (
          <button type="button" className={`${BUTTON} ml-2`} onClick={() => setJoins(suggested)}>
            {localize('com_ui_ontology_relationship_binding_suggest')}
          </button>
        )}
      </div>
      {mismatch && <p role="alert" className="text-xs text-text-destructive">{localize('com_ui_ontology_relationship_binding_mismatch')}</p>}
      {error && <p role="alert" className="text-xs text-text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={BUTTON} onClick={onCancel}>{localize('com_ui_cancel')}</button>
        <button type="button" className={PRIMARY} disabled={!complete || mismatch} onClick={apply}>{localize('com_ui_ontology_binding_sync_apply')}</button>
      </div>
    </div>
  );
}
