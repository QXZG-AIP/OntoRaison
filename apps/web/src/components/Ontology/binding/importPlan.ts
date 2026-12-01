import { bindingTypeFamily } from '@ontology/shared';
import { isValidOntologyIdentifier } from '../issues';
import { isTypeMismatch, type ClassBindingMapping, type DatabaseSchemaTable } from './model';

export function suggestClassName(table: string): string {
  const name = table.replace(/ies$/i, 'y').replace(/(?<!s)s$/i, '');
  return (name.match(/[a-z0-9]+/gi) ?? [])
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join('').replace(/^\d+/, '');
}

function inferType(raw: string): string | undefined {
  const type = raw.trim().toLowerCase();
  if (/bool|\bbit\b/.test(type)) return 'boolean';
  if (/date|time/.test(type)) return type === 'date' ? 'date' : 'datetime';
  if (/json/.test(type)) return 'object';
  if (/decimal|numeric|float|double|real/.test(type)) return 'number';
  if (/\b(?:tinyint|smallint|mediumint|int|integer|bigint|serial|bigserial|u?int(?:32|64))\b/.test(type)) return 'integer';
  if (type === 'string' || /char|text|uuid|enum/.test(type)) return 'string';
  const family = bindingTypeFamily(raw);
  if (family === 'text') return 'string';
  if (family === 'number') return 'number';
}

type ImportConflict = { key: string; params?: Record<string, string> };

export function planImport(
  table: DatabaseSchemaTable | undefined,
  selected: ReadonlySet<string>,
  properties: readonly { name: string; datatype: string }[],
  mappings: ReadonlyMap<string, string>,
) {
  const byName = new Map(properties.map((item) => [item.name.trim(), item.datatype]));
  const byColumn = new Map([...mappings].map(([property, column]) => [column, property]));
  const columns = (table?.columns ?? []).map((column) => {
    const words = column.name.toLowerCase().match(/[a-z0-9\p{Script=Han}]+/gu) ?? [];
    const name = words.map((word, index) => index ? word[0].toUpperCase() + word.slice(1) : word).join('');
    return { column, name: byColumn.get(column.name) ?? name };
  });
  const counts = new Map<string, number>();
  for (const { column, name } of columns) {
    if (selected.has(column.name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const rows = columns.map(({ column, name }) => {
    const inferred = inferType(column.type);
    const datatype = inferred ?? 'string';
    const existing = byName.get(name);
    const mapping = mappings.get(name);
    const checked = selected.has(column.name);
    let conflict: ImportConflict | undefined;
    if (checked) {
      if (!isValidOntologyIdentifier(name)) {
        conflict = { key: 'com_ui_import_conflict_name' };
      } else if ((counts.get(name) ?? 0) > 1) {
        conflict = { key: 'com_ui_import_conflict_duplicate', params: { name } };
      } else if (existing != null && isTypeMismatch(existing, datatype)) {
        conflict = { key: 'com_ui_import_conflict_type', params: { name, existing, datatype } };
      } else if (mapping != null && mapping !== column.name) {
        conflict = { key: 'com_ui_import_conflict_mapping', params: { name, column: mapping } };
      }
    }
    return { column, name, datatype, review: !inferred, checked, conflict,
      add: checked && !conflict && existing == null,
      map: checked && !conflict && mapping == null };
  });
  return {
    rows,
    add: rows.filter((row) => row.add).map((row) => ({
      name: row.name, datatype: row.datatype, required: row.column.primary,
    })),
    mappings: rows.filter((row) => row.map).map((row) => ({
      property: row.name, column: row.column.name,
    })),
    conflicts: rows.filter((row) => row.conflict),
  };
}

type BindingProperty = { name: string; datatype: string };

export function planClassBindingReplacement(
  table: DatabaseSchemaTable,
  properties: readonly BindingProperty[],
  mappings: readonly ClassBindingMapping[],
  importColumns?: ReadonlySet<string>,
) {
  const previous = new Map(mappings.map(({ property, column }) => [property, column]));
  const compatibleColumns = (datatype: string) => table.columns.filter((column) => !isTypeMismatch(datatype, column.type));
  const existing = properties.map((property) => {
    const columns = compatibleColumns(property.datatype);
    const oldColumn = previous.get(property.name);
    const proposal = columns.find((column) => column.name === (oldColumn || property.name));
    const suggested = proposal && (inferType(proposal.type) || proposal.type.trim().toLowerCase() === property.datatype.toLowerCase())
      ? proposal.name : '';
    return { ...property, columns, oldColumn, suggested, isNew: false };
  });
  const suggestions = new Map(existing.flatMap(({ name, suggested }) => suggested ? [[name, suggested] as const] : []));
  const selected = importColumns && planImport(table, importColumns, properties, suggestions);
  const added = selected ? selected.rows.filter((row) => row.add) : [];
  return {
    primaryKeys: table.columns.filter((column) => column.primary).map((column) => column.name),
    additions: selected ? selected.add : [],
    importConflicts: selected ? selected.conflicts : [],
    rows: [...existing, ...added.map(({ name, datatype, column }) => ({
      name, datatype, columns: compatibleColumns(datatype), oldColumn: undefined,
      suggested: column.name, isNew: true,
    }))],
  };
}
