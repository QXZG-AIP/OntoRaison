import { Document, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { OntologyEntityTarget } from './graphTypes';
import type { OntologyModel, OntologyRelationship } from './model';
import {
  addOntologyRelationship,
  deleteOntologyClass,
  deleteOntologyRelationship,
  getMap,
  OntologyModelError,
  parseEditableDocument,
  parseOntology,
  serialize,
  updateOntologyRelationship,
} from './model';

export type OntologyClipboard =
  | { kind: 'class'; name: string; yaml: string }
  | {
      kind: 'relationship';
      name: string;
      displayName: string;
      from: string;
      to: string;
      description: string;
      cardinality: string;
      inheritance: boolean;
    };

function takenNames(model: OntologyModel): Set<string> {
  const taken = new Set<string>();
  for (const item of model.classes) {
    taken.add(item.name);
  }
  for (const item of model.relationships) {
    if (item.kind === 'relationship') {
      taken.add(item.definitionName);
    }
  }
  for (const item of model.metrics) {
    taken.add(item.name);
  }
  for (const item of model.standards) {
    taken.add(item.name);
  }
  for (const item of model.individuals) {
    taken.add(item.name);
  }
  return taken;
}

function availableName(source: string, baseName: string): string {
  const taken = takenNames(parseOntology(source));
  const base = baseName.trim() || 'NewClass';
  if (!taken.has(base)) {
    return base;
  }
  let index = 2;
  while (taken.has(`${base}${index}`)) {
    index += 1;
  }
  return `${base}${index}`;
}

export function copyOntologyClass(source: string, name: string): OntologyClipboard {
  const document = parseEditableDocument(source);
  const classMap = getMap(document, ['classes', name]);
  if (!classMap) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  return {
    kind: 'class',
    name,
    yaml: new Document(classMap.toJS(document)).toString({ lineWidth: 0 }),
  };
}

export function copyOntologyRelationship(relationship: OntologyRelationship): OntologyClipboard {
  return {
    kind: 'relationship',
    name: relationship.kind === 'inheritance' ? 'subclassOf' : relationship.definitionName,
    displayName: relationship.displayName,
    from: relationship.from,
    to: relationship.to,
    description: relationship.description,
    cardinality: relationship.cardinality,
    inheritance: relationship.kind === 'inheritance',
  };
}

export function cutOntologyClass(
  source: string,
  name: string,
): { source: string; clipboard: OntologyClipboard } {
  const clipboard = copyOntologyClass(source, name);
  return { source: deleteOntologyClass(source, name), clipboard };
}

export function cutOntologyRelationship(
  source: string,
  relationship: OntologyRelationship,
): { source: string; clipboard: OntologyClipboard } {
  return {
    source: deleteOntologyRelationship(source, relationship),
    clipboard: copyOntologyRelationship(relationship),
  };
}

function pasteClass(source: string, clipboard: Extract<OntologyClipboard, { kind: 'class' }>) {
  const snippet = parseDocument(clipboard.yaml);
  if (!isMap(snippet.contents)) {
    throw new OntologyModelError('The copied class could not be pasted.');
  }
  const document = parseEditableDocument(source);
  if (!getMap(document, ['classes'])) {
    document.set('classes', document.createNode({}));
  }
  const name = availableName(source, clipboard.name);
  document.setIn(['classes', name], document.createNode(snippet.contents.toJS(snippet)));
  const target: OntologyEntityTarget = { kind: 'class', name };
  return { source: serialize(document), target };
}

function subclassTargets(value: unknown): string[] {
  if (isScalar(value)) {
    return typeof value.value === 'string' ? [value.value] : [];
  }
  if (!isSeq(value)) {
    return [];
  }
  const targets: string[] = [];
  for (const item of value.items) {
    if (isScalar(item) && typeof item.value === 'string') {
      targets.push(item.value);
    }
  }
  return targets;
}

function pasteInheritance(
  source: string,
  clipboard: Extract<OntologyClipboard, { kind: 'relationship' }>,
) {
  const document = parseEditableDocument(source);
  const classes = getMap(document, ['classes']);
  if (!classes?.has(clipboard.from) || !classes.has(clipboard.to)) {
    throw new OntologyModelError('Relationship endpoints must reference defined classes.');
  }
  const classDefinition = getMap(document, ['classes', clipboard.from]);
  if (!classDefinition) {
    throw new OntologyModelError('The selected class no longer exists.');
  }
  const current: unknown = classDefinition.get('subclassOf', true);
  const parents = subclassTargets(current);
  if (parents.includes(clipboard.to)) {
    throw new OntologyModelError('The inheritance already exists.');
  }
  const nextParents = [...parents, clipboard.to];
  classDefinition.set('subclassOf', nextParents.length === 1 ? nextParents[0] : nextParents);
  const nextSource = serialize(document);
  const created = parseOntology(nextSource).relationships.find(
    (item) =>
      item.kind === 'inheritance' && item.from === clipboard.from && item.to === clipboard.to,
  );
  const target: OntologyEntityTarget = created
    ? { kind: 'relationship', id: created.id }
    : { kind: 'class', name: clipboard.from };
  return { source: nextSource, target };
}

function pasteRelationship(
  source: string,
  clipboard: Extract<OntologyClipboard, { kind: 'relationship' }>,
) {
  if (clipboard.inheritance) {
    return pasteInheritance(source, clipboard);
  }
  const created = addOntologyRelationship(source, clipboard.from, clipboard.to);
  const name = availableName(created.source, clipboard.name);
  const updated = updateOntologyRelationship(created.source, created.name, {
    name,
    displayName: clipboard.displayName,
    from: clipboard.from,
    to: clipboard.to,
    description: clipboard.description,
    cardinality: clipboard.cardinality,
  });
  const target: OntologyEntityTarget = { kind: 'relationship', id: `relationship:${updated.name}:0` };
  return { source: updated.source, target };
}

export function pasteOntologyClipboard(
  source: string,
  clipboard: OntologyClipboard,
): { source: string; target: OntologyEntityTarget } {
  if (clipboard.kind === 'class') {
    return pasteClass(source, clipboard);
  }
  return pasteRelationship(source, clipboard);
}
