import { parseOntology } from '../model';
import { relationsAmongClasses, type ReuseRelation } from '../reuse';

export type { ReuseRelation };

export function relationsAmong(masterSource: string, entityNames: string[]): ReuseRelation[] {
  return relationsAmongClasses(masterSource, entityNames);
}

export function buildProductYaml(
  code: string,
  entityNames: string[],
  masterSource: string,
): string {
  const model = parseOntology(masterSource);
  const selected = new Set(entityNames);
  const classBlocks = model.classes
    .filter((item) => selected.has(item.name))
    .map((item) => {
      const props = model.properties.filter((property) => property.owner === item.name);
      const propLines =
        props.length === 0
          ? ''
          : `\n    properties:\n${props
              .map(
                (property) =>
                  `      ${property.name}:\n        type: ${property.datatype || 'string'}`,
              )
              .join('\n')}`;
      return `  ${item.name}:\n    displayName: ${item.displayName || item.name}${
        item.description ? `\n    description: ${item.description}` : ''
      }${propLines}`;
    })
    .join('\n');

  const relBlocks = model.relationships
    .filter(
      (rel) =>
        rel.kind === 'relationship' && selected.has(rel.from) && selected.has(rel.to),
    )
    .map(
      (rel) =>
        `  ${rel.definitionName || rel.name}:\n    displayName: ${rel.displayName || rel.name}\n    from: ${rel.from}\n    to: ${rel.to}\n    cardinality: ${rel.cardinality || 'one-to-many'}`,
    )
    .join('\n');

  return `ontology: ${code.replace(/[^A-Za-z0-9]/g, '')}Product
version: "0.1"
displayName: ${code} Product Ontology
description: Generated from Master reuse.

classes:
${classBlocks}

relationships:
${relBlocks}
`;
}
