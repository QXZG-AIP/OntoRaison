import { useLocalize } from '~/hooks';
import SearchableSelect from '../SearchableSelect';
import type { DatabaseSchemaTable } from './model';

export default function SearchableTableSelect({
  tables,
  table,
  onValueChange,
  disabled,
  label: labelOverride,
}: {
  tables: DatabaseSchemaTable[];
  table: DatabaseSchemaTable | undefined;
  onValueChange: (name: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const localize = useLocalize();
  const label = labelOverride ?? localize('com_ui_ontology_binding_table');
  return (
    <SearchableSelect
      options={tables.map((item) => ({
        value: item.name,
        label: `${item.name} · ${item.columns.length}`,
        searchText: item.name,
      }))}
      value={table?.name ?? ''}
      label={label}
      placeholder={label}
      searchPlaceholder={localize('com_ui_ontology_binding_search_tables')}
      noResults={localize('com_ui_ontology_binding_no_matching_tables')}
      onValueChange={onValueChange}
      disabled={disabled}
    />
  );
}
