import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useToastContext } from '@librechat/client';
import type { OntologyDataProperty, OntologyMetadata } from '../model';
import { useDatasourceSchemaMutation, useGetDatasourcesQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import {
  generateOntologyBinding,
  type DatabaseSchemaTable,
  type OntologyBindingClass,
  type OntologyBindingRelationship,
} from './model';

interface BindingCreatePanelProps {
  metadata: OntologyMetadata;
  classes: OntologyBindingClass[];
  properties: OntologyDataProperty[];
  relationships: OntologyBindingRelationship[];
  disabled?: boolean;
  onCreate: (content: string) => void;
}

function readDatasources(data: unknown): { id: string; name: string; dbtype: string }[] {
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

/** Creates a binding YAML by matching ontology classes and relationships to a live database. */
export default function BindingCreatePanel({
  metadata,
  classes,
  properties,
  relationships,
  disabled = false,
  onCreate,
}: BindingCreatePanelProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const datasourcesQuery = useGetDatasourcesQuery();
  const schemaMutation = useDatasourceSchemaMutation();
  const datasources = useMemo(
    () => readDatasources(datasourcesQuery.data),
    [datasourcesQuery.data],
  );
  const [picked, setPicked] = useState('');
  const selectedId = picked || datasources[0]?.id || '';
  const selected = datasources.find((item) => item.id === selectedId) ?? null;

  const create = () => {
    if (!selected || disabled) {
      return;
    }
    schemaMutation.mutate(selected.id, {
      onSuccess: (data) => {
        const generated = generateOntologyBinding(
          metadata,
          classes,
          properties,
          relationships,
          selected,
          readTables(data),
        );
        onCreate(generated.yaml);
        showToast({
          status: generated.classCount > 0 ? 'success' : 'warning',
          message: localize('com_ui_ontology_binding_generated', {
            classes: generated.classCount,
            relationships: generated.relationshipCount,
          }),
        });
      },
      onError: (error) => {
        const response = (error as { response?: { data?: { error?: string } } } | null)?.response
          ?.data?.error;
        showToast({
          status: 'error',
          message: response || localize('com_ui_ontology_binding_schema_error'),
        });
      },
    });
  };

  return (
    <div className="flex w-full max-w-md flex-col items-stretch gap-3 text-left">
      <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
        <span>{localize('com_nav_setting_datasources')}</span>
        <div className="relative">
          <select
            value={selectedId}
            disabled={disabled || datasources.length === 0}
            onChange={(event) => setPicked(event.target.value)}
            className="h-10 w-full appearance-none rounded-lg border border-border-light bg-presentation px-3 pr-10 text-sm text-text-primary disabled:opacity-60"
          >
            {datasources.length === 0 ? (
              <option value="">{localize('com_ui_ontology_binding_no_datasource')}</option>
            ) : (
              datasources.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.dbtype}
                </option>
              ))
            )}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
        </div>
      </label>
      <button
        type="button"
        onClick={create}
        disabled={disabled || !selected || schemaMutation.isLoading}
        className="min-h-10 cursor-pointer rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {localize('com_ui_ontology_binding_create_from_source')}
      </button>
    </div>
  );
}
