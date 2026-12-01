import { useMemo } from 'react';
import { ArrowRight, Database, KeyRound, Link2 } from 'lucide-react';
import type { TOntologyBinding } from '@ontology/shared';
import type { OntologyDataProperty, OntologyModel, OntologyRelationship } from '../model';
import type { BindingModel, ClassBinding, RelationshipBinding } from './model';
import { useGetOntologyBindingsQuery } from '~/data-provider';
import { parseBinding, relationshipBindingTable, resolveSource, SOURCE_KIND_LOCALE_KEYS } from './model';
import { useLocalize } from '~/hooks';

interface ClassBindingPanelProps {
  ontologyId: string | null | undefined;
  model: OntologyModel;
  className?: string;
  /** When set, only this relationship is shown. */
  relationship?: OntologyRelationship;
  historicalContent?: string | null;
  onSelectRelationship: (id: string) => void;
}

interface ParsedBinding {
  binding: Pick<TOntologyBinding, 'id' | 'bindingKey'> & { revision?: number };
  model: BindingModel;
}

type Localize = ReturnType<typeof useLocalize>;

const CARD_CLASS = 'overflow-hidden rounded-xl border border-border-light bg-surface-secondary';
const COLUMN_CLASS = 'truncate font-mono text-xs text-morandi-blue-600 dark:text-morandi-blue-400';

/** Own data properties plus those inherited through `subclassOf`, nearest class first. */
function classPropertiesWithInheritance(
  model: OntologyModel,
  className: string,
): OntologyDataProperty[] {
  const parents = new Map<string, string[]>();
  for (const relationship of model.relationships) {
    if (relationship.kind === 'inheritance') {
      parents.set(relationship.from, [...(parents.get(relationship.from) ?? []), relationship.to]);
    }
  }
  const order: string[] = [];
  const queue = [className];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (order.includes(current)) {
      continue;
    }
    order.push(current);
    queue.push(...(parents.get(current) ?? []));
  }
  const seen = new Set<string>();
  return order.flatMap((owner) =>
    model.properties.filter((property) => {
      if (property.owner !== owner || seen.has(property.name)) {
        return false;
      }
      seen.add(property.name);
      return true;
    }),
  );
}

function ClassBindingCard({
  classBinding,
  bindingModel,
  properties,
  localize,
}: {
  classBinding: ClassBinding;
  bindingModel: BindingModel;
  properties: OntologyDataProperty[];
  localize: Localize;
}) {
  const table = resolveSource(bindingModel, classBinding.source);
  const datasource = bindingModel.datasources.find((item) => item.alias === table?.datasource);
  const title = datasource?.connection || datasource?.alias || classBinding.source;
  const columns = new Map(classBinding.mappings.map((item) => [item.property, item.column]));
  const unmapped = properties.filter((property) => !columns.has(property.name));

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-morandi-blue-600 text-white">
          <Database className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-text-primary">{title}</p>
          <p className={COLUMN_CLASS}>{classBinding.source}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {table && (
            <span className="rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] uppercase text-text-secondary">
              {localize(SOURCE_KIND_LOCALE_KEYS[table.kind])}
            </span>
          )}
          {datasource?.type && (
            <span className="rounded bg-surface-tertiary px-1.5 py-0.5 text-[10px] uppercase text-text-secondary">
              {datasource.type}
            </span>
          )}
        </div>
      </div>
      <dl className="space-y-1.5 border-t border-border-light px-3 py-2.5">
        {classBinding.primaryKeys.length > 0 && (
          <div className="flex items-center gap-2">
            <dt className="flex min-w-0 flex-1 items-center gap-1 text-xs text-text-secondary">
              <KeyRound className="size-3" aria-hidden="true" />
              {localize('com_ui_ontology_binding_keys')}
            </dt>
            <dd className={COLUMN_CLASS}>{classBinding.primaryKeys.join(', ')}</dd>
          </div>
        )}
        {classBinding.mappings.map((mapping) => (
          <div key={mapping.property} className="flex items-center gap-2">
            <dt className="min-w-0 flex-1 truncate text-sm text-text-primary">{mapping.property}</dt>
            <ArrowRight className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
            <dd className={`${COLUMN_CLASS} min-w-0 flex-1 text-right`}>{mapping.column}</dd>
          </div>
        ))}
        {unmapped.map((property) => (
          <div key={property.name} className="flex items-center gap-2 opacity-60">
            <dt className="min-w-0 flex-1 truncate text-sm text-text-secondary">{property.name}</dt>
            <ArrowRight className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
            <dd className="min-w-0 flex-1 text-right text-xs text-text-tertiary">
              {localize('com_ui_ontology_binding_status_unmapped')}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function RelationshipBindingRow({
  item,
  bindingModel,
  relationshipId,
  onSelect,
}: {
  item: RelationshipBinding;
  bindingModel: BindingModel;
  relationshipId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const endpoint = (end: RelationshipBinding['source']) => {
    const table = resolveSource(bindingModel, end.datasource) ??
      relationshipBindingTable(bindingModel, end, end.className);
    const columns = end.joinOn.length ? end.joinOn : end.keys;
    return `${table?.name ?? end.datasource}.${columns.join(',')}`;
  };
  const from = endpoint(item.source);
  const to = endpoint(item.target);
  return (
    <button
      type="button"
      disabled={!relationshipId}
      onClick={() => relationshipId && onSelect(relationshipId)}
      className="w-full space-y-1 px-3 py-2 text-left hover:bg-surface-hover disabled:cursor-default"
    >
      <span className="flex items-center gap-1.5 text-sm text-text-primary">
        <Link2 className="size-3.5 text-text-tertiary" aria-hidden="true" />
        {item.name}
        <span className="ml-auto text-xs text-text-tertiary">
          {item.source.className} → {item.target.className}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <span className={`${COLUMN_CLASS} min-w-0 flex-1`}>{from}</span>
        <ArrowRight className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <span className={`${COLUMN_CLASS} min-w-0 flex-1 text-right`}>{to}</span>
      </span>
    </button>
  );
}

/** Read-only view of how a class is bound to data sources, resolved from the ontology's binding files. */
export default function ClassBindingPanel({
  ontologyId,
  model,
  className,
  relationship,
  historicalContent,
  onSelectRelationship,
}: ClassBindingPanelProps) {
  const localize = useLocalize();
  const bindingsQuery = useGetOntologyBindingsQuery(ontologyId, model.metadata.version);
  const none = (
    <p className="rounded-lg bg-surface-secondary p-3 text-xs leading-5 text-text-secondary">
      {localize('com_ui_ontology_binding_entity_none')}
    </p>
  );

  const parsed = useMemo<ParsedBinding[]>(() => {
    if (historicalContent !== undefined) {
      if (historicalContent === null) return [];
      const snapshot = parseBinding(historicalContent);
      return [{ binding: { id: 'snapshot', bindingKey: snapshot.metadata.binding }, model: snapshot }];
    }
    return (bindingsQuery.data?.bindings ?? []).map((binding) => ({
        binding,
        model: parseBinding(binding.content),
      }));
  }, [bindingsQuery.data, historicalContent]);
  const properties = useMemo(
    () => (className ? classPropertiesWithInheritance(model, className) : []),
    [model, className],
  );

  if (historicalContent === undefined && (!ontologyId || !bindingsQuery.data)) {
    return null;
  }
  if (parsed.length === 0) {
    return none;
  }

  const relationshipId = (binding: RelationshipBinding): string | undefined =>
    model.relationships.find(
      (item) => item.kind === 'relationship' && (item.definitionName || item.name) === binding.name &&
        item.from === binding.source.className && item.to === binding.target.className,
    )?.id;

  const views = parsed.map(({ binding, model: bindingModel }) => ({
    binding,
    bindingModel,
    classBinding: className ? bindingModel.classBindings.get(className) : undefined,
    relationships: bindingModel.relationshipBindings.filter((item) =>
      relationship
        ? relationshipId(item) === relationship.id
        : Boolean(className) &&
          (item.source.className === className || item.target.className === className),
    ),
  }));
  const bound = views.filter((view) => view.classBinding || view.relationships.length > 0);
  if (bound.length === 0) {
    return none;
  }

  return (
    <div className="space-y-3">
      {views.map(({ binding, bindingModel }) => {
        const boundVersion = bindingModel.metadata.boundOntologyVersion;
        if (bindingModel.error) {
          return (
            <p key={binding.id} className="text-xs text-text-destructive">
              {localize('com_ui_ontology_binding_parse_error', { message: bindingModel.error })}
            </p>
          );
        }
        if (!boundVersion || boundVersion === model.metadata.version) {
          return null;
        }
        return (
          <p
            key={binding.id}
            className="rounded-md bg-surface-secondary px-2.5 py-1.5 text-xs text-morandi-amber-600 dark:text-morandi-amber-400"
          >
            {localize('com_ui_ontology_binding_version_mismatch', {
              bound: boundVersion,
              current: model.metadata.version,
            })}
          </p>
        );
      })}

      {bound.map(({ binding, bindingModel, classBinding, relationships }) => (
        <div key={binding.id} className="space-y-2">
          {classBinding && (
            <ClassBindingCard
              classBinding={classBinding}
              bindingModel={bindingModel}
              properties={properties}
              localize={localize}
            />
          )}
          {relationships.length > 0 && (
            <div className={`${CARD_CLASS} divide-y divide-border-light`}>
              {relationships.map((item) => (
                <RelationshipBindingRow
                  key={item.name}
                  item={item}
                  bindingModel={bindingModel}
                  relationshipId={relationshipId(item)}
                  onSelect={onSelectRelationship}
                />
              ))}
            </div>
          )}
          <p className="px-1 font-mono text-[11px] text-text-tertiary">
            {binding.bindingKey}
            {binding.revision != null && ` · ${localize('com_ui_ontology_binding_revision', { revision: binding.revision })}`}
          </p>
        </div>
      ))}
    </div>
  );
}
