import { parseAolContent } from '@ontology/aol-validator';
import { bindingTypeFamily } from '@ontology/shared';
import yaml from 'js-yaml';
import { redactSecrets } from '../datasource/crypto.js';
import { DatasourceError } from '../datasource/types.js';
import { listDatabaseSchema } from '../datasource/drivers.js';
import { loadDatasourceConfigByName } from '../datasource/service.js';
import { getOntologyDocument, OntologyDocumentError } from '../ontology/documentService.js';
import { bindingAlias, columnTypeName, normalizeIdentifier } from '../ontology/reverse.js';
import { parseAndValidateOntologyContent } from '../ontology/validate.js';
import { inspectBindingForOntology } from './service.js';

export async function draftBindingFromDatasource(
  ontologyId: string,
  datasource: string,
  draftContent?: string,
) {
  const ontology = await getOntologyDocument(ontologyId);
  const content = draftContent ?? ontology.content;
  const parsed = parseAndValidateOntologyContent(content);
  if (parsed.errorCount || parsed.metadata.ontologyKey !== ontology.ontologyKey) {
    throw new OntologyDocumentError(
      parsed.issues.slice(0, parsed.errorCount).join('\n') || 'Content must belong to the requested ontology.',
      400,
      'INVALID_CONTENT',
    );
  }
  const config = await loadDatasourceConfigByName(datasource);
  if (!config) {
    throw new OntologyDocumentError('Datasource not found.', 404, 'NOT_FOUND');
  }
  const schema = await listDatabaseSchema(config).catch((error: unknown) => {
    const message = error instanceof Error ? redactSecrets(error.message) : 'Schema lookup failed.';
    throw new DatasourceError(message, 502, 'DRIVER_ERROR');
  });
  const doc = parseAolContent(content);
  const alias = bindingAlias(datasource);
  const tables: Record<string, unknown> = Object.create(null);
  const classBindings: Record<string, unknown> = Object.create(null);
  for (const cls of Object.values(doc.classes)) {
    if (!cls.instantiable) continue;
    const classKey = normalizeIdentifier(cls.name);
    if (!classKey) continue;
    const candidates = schema.filter((table) => normalizeIdentifier(table.name) === classKey);
    if (candidates.length !== 1) continue;
    const [table] = candidates;
    const primary = table.columns.filter((column) => column.primary).map((column) => column.name);
    const mappings = Object.entries(cls.properties).flatMap(([name, property]) => {
      const propertyKey = normalizeIdentifier(name);
      if (!propertyKey) return [];
      const matches = table.columns.filter((column) => normalizeIdentifier(column.name) === propertyKey);
      if (matches.length !== 1) return [];
      const [column] = matches;
      const expected = bindingTypeFamily(property.typeRef ?? '');
      const actual = bindingTypeFamily(column.type);
      return expected && actual && expected !== actual ? [] : [[name, column.name]];
    });
    tables[table.name] = {
      ...(primary.length ? { keys: { primary } } : {}),
      columns: Object.fromEntries(table.columns.map((column) => [column.name, { type: columnTypeName(column.type) }])),
    };
    // Keyless candidates retain their mappings so the reviewer can supply a key.
    // B10 prevents these candidates from being published prematurely.
    classBindings[cls.name] = {
      source: `${alias}.tables.${table.name}`,
      mappings: Object.fromEntries(mappings),
    };
  }
  const bindingContent = yaml.dump({
    binding: ontology.ontologyKey,
    boundOntology: ontology.ontologyKey,
    boundOntologyVersion: parsed.metadata.version,
    datasources: { [alias]: { type: 'rdbms', connection: datasource, tables } },
    ...(Object.keys(classBindings).length ? { classBindings } : {}),
  }, { noRefs: true });
  const { validation } = await inspectBindingForOntology(bindingContent, ontology.ontologyKey, content);
  return { binding: { content: bindingContent }, validation };
}
