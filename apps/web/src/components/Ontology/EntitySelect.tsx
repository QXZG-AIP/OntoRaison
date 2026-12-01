import { useLocalize } from '~/hooks';
import SearchableSelect from './SearchableSelect';

type EntityOption = { name: string; displayName: string };

export default function EntitySelect({
  entities,
  endpoint,
  value,
  onValueChange,
  disabled,
  required = false,
}: {
  entities: EntityOption[];
  endpoint: 'from' | 'to';
  value: string;
  onValueChange: (name: string) => void;
  disabled?: boolean;
  /** Marks the endpoint as required by the save action. */
  required?: boolean;
}) {
  const localize = useLocalize();
  const label = localize(endpoint === 'from' ? 'com_ui_ontology_from' : 'com_ui_ontology_to');
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center gap-1 text-xs font-medium text-text-secondary">
        {label}
        {required && (
          <span className="text-text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </div>
      <SearchableSelect
        options={entities.map(({ name, displayName }) => ({
          value: name,
          label: displayName && displayName !== name ? `${displayName} · ${name}` : name,
        }))}
        value={value}
        label={label}
        placeholder={localize(endpoint === 'from'
          ? 'com_ui_ontology_relationship_select_source'
          : 'com_ui_ontology_relationship_select_target')}
        searchPlaceholder={localize('com_ui_ontology_search_entity_names')}
        noResults={localize('com_ui_ontology_no_matching_entities')}
        onValueChange={onValueChange}
        disabled={disabled}
        required={required}
      />
    </div>
  );
}
