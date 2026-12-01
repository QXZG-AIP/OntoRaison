type TypeFamily = 'text' | 'number' | 'boolean' | 'time';

const TEXT = new Set([
  'string',
  'text',
  'varchar',
  'char',
  'nvarchar',
  'nchar',
  'uuid',
  'json',
  'jsonb',
  'enum',
  'character',
  'character varying',
  'tinytext',
  'mediumtext',
  'longtext',
  'clob',
  'fixedstring',
]);
const NUMBER = new Set([
  'number',
  'integer',
  'int',
  'bigint',
  'decimal',
  'float',
  'double',
  'numeric',
  'smallint',
  'tinyint',
  'mediumint',
  'real',
  'int32',
  'int64',
  'uint32',
  'uint64',
  'float32',
  'float64',
]);
const BOOLEAN = new Set(['boolean', 'bool', 'bit']);
const TIME = new Set([
  'date',
  'datetime',
  'timestamp',
  'time',
  'timestamptz',
  'timestamp with time zone',
  'date32',
  'datetime64',
]);

/** Groups ontology and database type names that can be stored in each other. */
export function bindingTypeFamily(raw: string): TypeFamily | null {
  let value = raw.trim().toLowerCase();
  value = value.replace(/^nullable\(/, '').replace(/^lowcardinality\(/, '');
  if (value.endsWith(')')) {
    value = value.slice(0, -1);
  }
  value = value.replace(/\(.*$/, '').trim();
  if (TEXT.has(value)) {
    return 'text';
  }
  if (NUMBER.has(value)) {
    return 'number';
  }
  if (BOOLEAN.has(value)) {
    return 'boolean';
  }
  if (TIME.has(value)) {
    return 'time';
  }
  return null;
}
