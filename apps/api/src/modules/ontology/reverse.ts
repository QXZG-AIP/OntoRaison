import yaml from 'js-yaml';
import { bindingTypeFamily } from '@ontology/shared';
import {
  createEmptyOntologyYaml,
  deriveOntologyModuleName,
} from './validate.js';

/**
 * Reverse generation: read a datasource's schema and draft an AOL ontology
 * plus its binding.
 *
 * The draft is *material*, not an ontology. Every generated name is a guess, so
 * descriptions carry that fact and the caller (editor or agent) must review the
 * result through the existing publish flow. Nothing here writes to the store.
 */

export type SchemaTable = {
  name: string;
  columns: { name: string; type: string; primary?: boolean }[];
};

export type ReverseDraftRequest = {
  /** Registered datasource name — never a connection string. */
  datasource: string;
  /** Only draft these tables when given. */
  includeTables?: string[];
  ontologyName?: string;
};

export type ReverseDraft = {
  ontology: { content: string; suggestedName: string };
  binding: { content: string; datasourceAlias: string };
  coverage: {
    tables: number;
    matched: number;
    unmatchedTables: string[];
    ambiguousClasses: string[];
  };
  warnings: string[];
};

/** Identifiers that must survive in an AOL document unchanged. */
const AOL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Database type names that carry no usable type family. */
const UNKNOWN_TYPE = 'string';

export function normalizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** AOL term names may not be digits-only or clash with datatype keywords. */
function safeClassName(tableName: string): string {
  const base = tableName
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  const pascal = base
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('') || 'Table';
  return /^[A-Za-z_]/.test(pascal) ? pascal : `T_${pascal}`;
}

export function columnTypeName(raw: string): string {
  const family = bindingTypeFamily(raw);
  switch (family) {
    case 'text':
      return 'string';
    case 'number':
      return raw.trim().toLowerCase().startsWith('int') ? 'integer' : 'number';
    case 'boolean':
      return 'boolean';
    case 'time':
      return raw.trim().toLowerCase().startsWith('date') && !raw.trim().toLowerCase().startsWith('datetime')
        ? 'date'
        : 'datetime';
    default:
      return UNKNOWN_TYPE;
  }
}

/** Exclude every table in a collision until the caller narrows the selection. */
function indexTables(tables: SchemaTable[]): {
  byIdentifier: Map<string, SchemaTable>;
  ambiguous: string[];
} {
  const byIdentifier = new Map<string, SchemaTable>();
  const ambiguous: string[] = [];
  const seen = new Set<string>();
  for (const table of tables) {
    const key = normalizeIdentifier(table.name);
    if (!key) continue;
    if (seen.has(key) || byIdentifier.has(key)) {
      const previous = byIdentifier.get(key);
      if (previous) ambiguous.push(previous.name);
      byIdentifier.delete(key);
      ambiguous.push(table.name);
      seen.add(key);
      continue;
    }
    byIdentifier.set(key, table);
  }
  return { byIdentifier, ambiguous };
}

function describeProperties(table: SchemaTable): { properties: Record<string, { type: string; required?: true }>; primaryKeys: string[] } {
  const properties: Record<string, { type: string; required?: true }> = {};
  const primaryKeys: string[] = [];
  for (const column of table.columns) {
    if (!AOL_IDENTIFIER.test(column.name)) {
      continue;
    }
    properties[column.name] = { type: columnTypeName(column.type) };
    if (column.primary) {
      primaryKeys.push(column.name);
      properties[column.name] = { ...properties[column.name], required: true };
    }
  }
  return { properties, primaryKeys };
}

export function bindingAlias(name: string): string {
  const alias = name.trim().replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(alias) ? alias : `source_${alias}`;
}

export type BuildReverseDraftInput = {
  schema: SchemaTable[];
  datasource: string;
  datasourceType: string;
  ontologyName?: string;
  includeTables?: string[];
};

/**
 * Pure draft builder. Keeping it free of the store is what makes the matching
 * rules unit-testable without a datasource.
 */
export function buildReverseDraft(input: BuildReverseDraftInput): ReverseDraft {
  const { schema, datasource, datasourceType } = input;
  const all = input.includeTables?.length
    ? schema.filter((table) => input.includeTables!.includes(table.name))
    : schema;
  const { byIdentifier, ambiguous } = indexTables(all);

  const unmatchedTables: string[] = [];
  const classes: Record<string, unknown> = {};
  const relationships: Record<string, unknown> = {};
  const classSources: { className: string; tableName: string; primaryKeys: string[] }[] = [];

  for (const table of all) {
    const tableKey = normalizeIdentifier(table.name);
    if (!tableKey) {
      unmatchedTables.push(table.name);
      continue;
    }
    const chosen = byIdentifier.get(tableKey);
    if (chosen !== table) {
      // Ambiguous, so it is reported once by the index; skip the duplicate.
      continue;
    }
    const className = safeClassName(table.name);
    const { properties, primaryKeys } = describeProperties(table);
    // A partial composite key would identify the wrong rows.
    if (primaryKeys.length !== table.columns.filter((column) => column.primary).length) {
      primaryKeys.length = 0;
    }
    if (Object.keys(properties).length === 0) {
      unmatchedTables.push(table.name);
      continue;
    }
    classes[className] = {
      displayName: table.name,
      // Material, not an ontology: the provenance is part of the draft.
      description: `Generated from table ${table.name}; pending confirmation.`,
      properties,
    };
    classSources.push({ className, tableName: table.name, primaryKeys });
  }

  // Foreign-key heuristics: a column named `<class><key>` on a table whose own
  // primary key is `<key>` becomes a relationship. Left for the caller to
  // confirm — an incorrect guess is worse than none.
  const keyColumns = (tableName: string): Set<string> => {
    const table = all.find((item) => item.name === tableName);
    return new Set(
      (table?.columns ?? [])
        .filter((column) => column.primary)
        .map((column) => column.name.toLowerCase()),
    );
  };
  const relationshipsIndex: string[] = [];
  for (const entry of classSources) {
    const table = all.find((item) => item.name === entry.tableName);
    if (!table) {
      continue;
    }
    const ownKeys = keyColumns(entry.tableName);
    for (const target of classSources) {
      if (target.className === entry.className) {
        continue;
      }
      const targetKeys = [...keyColumns(target.tableName)];
      if (targetKeys.length !== 1) continue;
      for (const targetKey of targetKeys) {
        const candidates = [`${entry.tableName}_${targetKey}`, `${target.tableName}_${targetKey}`, targetKey];
        const hit = table.columns.find((column) =>
          candidates.includes(column.name.toLowerCase()) &&
          !ownKeys.has(column.name.toLowerCase()),
        );
        if (hit) {
          const name = `${target.className.toLowerCase()}Of${entry.className.toLowerCase()}`;
          if (relationshipsIndex.includes(name)) {
            continue;
          }
          relationshipsIndex.push(name);
          relationships[name] = {
            displayName: name,
            description: `Inferred from ${table.name}.${hit.name}; pending confirmation.`,
            from: entry.className,
            to: target.className,
            cardinality: 'many-to-one',
          };
          break;
        }
      }
    }
  }

  const displayName = input.ontologyName?.trim() || (all[0]?.name ?? 'database');
  const ontologyKey = deriveOntologyModuleName(displayName);
  const skeleton = yaml.load(createEmptyOntologyYaml(displayName)) as Record<string, unknown>;
  const ontologyDoc = {
    ...skeleton,
    ontology: ontologyKey,
    classes,
    relationships,
    // No metrics yet: a metric needs business judgement that a schema cannot supply.
    description: `Draft generated from ${datasource}; review before publishing.`,
  };
  const classBindings = Object.fromEntries(
    classSources.filter((entry) => entry.primaryKeys.length > 0).map((entry) => {
      return [
        entry.className,
        {
          source: `${bindingAlias(datasource)}.tables.${entry.tableName}`,
          keys: { primary: entry.primaryKeys },
          mappings: Object.fromEntries(
            Object.keys((classes[entry.className] as { properties: Record<string, unknown> }).properties)
              .map((property) => [property, property]),
          ),
        },
      ];
    }),
  );
  const bindingDoc = {
    binding: ontologyKey,
    boundOntology: ontologyKey,
    boundOntologyVersion: String(skeleton.version ?? '1.0.0'),
    description: `Generated from ${datasource}; pending confirmation.`,
    datasources: {
      [bindingAlias(datasource)]: {
        type: 'rdbms',
        connection: datasource,
        tables: Object.fromEntries(
          classSources.map((entry) => {
            const table = all.find((item) => item.name === entry.tableName);
            return [
              table?.name ?? entry.tableName,
              {
                ...(entry.primaryKeys.length ? { keys: { primary: entry.primaryKeys } } : {}),
                columns: Object.fromEntries(
                  (table?.columns ?? []).map((column) => [column.name, { type: columnTypeName(column.type) }]),
                ),
              },
            ];
          }),
        ),
      },
    },
    ...(Object.keys(classBindings).length ? { classBindings } : {}),
    relationshipBindings: {},
  };

  const warnings: string[] = [];
  const missingKeys = classSources.filter((entry) => entry.primaryKeys.length === 0);
  if (missingKeys.length > 0) {
    warnings.push(`Tables need confirmed primary keys before class bindings can be added: ${missingKeys.map((entry) => entry.tableName).join(', ')}.`);
  }
  if (ambiguous.length > 0) {
    warnings.push(`Several tables normalize to the same name: ${ambiguous.join(', ')}. Pick one explicitly.`);
  }
  if (unmatchedTables.length > 0) {
    warnings.push(`Tables without usable columns were skipped: ${unmatchedTables.join(', ')}.`);
  }
  if (all.length === 0) {
    warnings.push('No tables matched the request; the draft is empty.');
  }

  return {
    ontology: { content: yaml.dump(ontologyDoc, { lineWidth: -1, noRefs: true, sortKeys: false }), suggestedName: displayName },
    binding: { content: yaml.dump(bindingDoc, { lineWidth: -1, noRefs: true, sortKeys: false }), datasourceAlias: bindingAlias(datasource) },
    coverage: {
      tables: all.length,
      matched: classSources.length,
      unmatchedTables,
      ambiguousClasses: ambiguous,
    },
    warnings,
  };
}