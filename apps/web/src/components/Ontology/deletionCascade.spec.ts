import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { orphanedOntologyBindings, parseBinding } from './binding/model';
import type { GraphSelection } from './Inspector';
import type { OntologyDataProperty } from './model';
import { deleteOntologyClass, parseOntology } from './model';
import {
  formatOntologyDeletionDescription,
  groupOntologyDeletionImpact,
  planOntologyDeletion,
} from './deletionCascade';

const localize = (key: string) => key;

const warehouseBinding = `
datasources:
  rs_dw:
    queries:
      q_warehouse: { columns: { id: bigint, name: text } }
classBindings:
  Warehouse:
    source: rs_dw.queries.q_warehouse
    keys: { primary: [id] }
    mappings: { warehouseId: id, warehouseName: name }
relationshipBindings: {}
`;

const ontology = `
classes:
  Warehouse:
    properties:
      warehouseId: { type: string }
      warehouseName: { type: string }
  Store: {}
relationships:
  links:
    pairs: [{ from: Warehouse, to: Store }]
`;

function propertySelection(name: string): GraphSelection {
  const model = parseOntology(ontology);
  const property = model.properties.find(
    (item) => item.owner === 'Warehouse' && item.name === name,
  );
  if (!property) {
    throw new Error(`missing property ${name}`);
  }
  return { kind: 'property', value: property };
}

describe('planOntologyDeletion', () => {
  it('blocks property deletion when the mapping column is a primary key', () => {
    const plan = planOntologyDeletion(ontology, warehouseBinding, propertySelection('warehouseId'));
    expect(plan).toEqual({
      kind: 'blocked',
      messageKey: 'com_ui_ontology_delete_property_pk_blocked',
    });
  });

  it('lists binding impact paths for class deletion', () => {
    const model = parseOntology(ontology);
    const warehouse = model.classes.find((item) => item.name === 'Warehouse');
    const selection: GraphSelection = { kind: 'class', value: warehouse! };
    const plan = planOntologyDeletion(ontology, warehouseBinding, selection);
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines).toEqual(
      expect.arrayContaining([
        'relationships.links',
        'classBindings.Warehouse',
        'datasources.rs_dw.queries.q_warehouse',
      ]),
    );
    expect(groupOntologyDeletionImpact(plan.descriptionLines)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'relationships',
          items: expect.arrayContaining(['links']),
        }),
        expect.objectContaining({
          key: 'classBindings',
          items: expect.arrayContaining(['Warehouse']),
        }),
      ]),
    );
    const description = formatOntologyDeletionDescription(plan, localize);
    expect(description).toContain('• Warehouse');
    expect(description).toContain('• links');
    expect(description).toContain('com_ui_ontology_cascade_impact_class_bindings');
    expect(description).toContain('com_ui_ontology_cascade_impact_relationships');
  });

  it('notes when a property has no binding mapping to remove', () => {
    const extra: OntologyDataProperty = {
      id: '1',
      name: 'extra',
      owner: 'Warehouse',
      datatype: 'string',
      values: [],
      description: '',
      required: false,
    };
    const plan = planOntologyDeletion(ontology, warehouseBinding, { kind: 'property', value: extra });
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines).toEqual([]);
    expect(plan.emptyMappingNote).toBe(true);
    expect(formatOntologyDeletionDescription(plan, localize)).toContain(
      'com_ui_ontology_delete_property_no_mapping',
    );
  });

  it('apply removes the property mapping and deletes the class binding resource', () => {
    const propertyPlan = planOntologyDeletion(ontology, warehouseBinding, propertySelection('warehouseName'));
    expect(propertyPlan.kind).toBe('confirm');
    if (propertyPlan.kind !== 'confirm') {
      return;
    }
    const propertyResult = propertyPlan.apply();
    expect(propertyResult.nextOntology).not.toContain('warehouseName:');
    expect(parseYaml(propertyResult.nextBinding!).classBindings.Warehouse.mappings).toEqual({
      warehouseId: 'id',
    });

    const model = parseOntology(ontology);
    const warehouse = model.classes.find((item) => item.name === 'Warehouse');
    const classPlan = planOntologyDeletion(ontology, warehouseBinding, {
      kind: 'class',
      value: warehouse!,
    });
    expect(classPlan.kind).toBe('confirm');
    if (classPlan.kind !== 'confirm') {
      return;
    }
    const classResult = classPlan.apply();
    expect(parseOntology(classResult.nextOntology).classes.some((item) => item.name === 'Warehouse')).toBe(
      false,
    );
    const classBindingYaml = parseYaml(classResult.nextBinding!);
    expect(classBindingYaml.classBindings.Warehouse).toBeUndefined();
    expect(classResult.nextBinding).not.toContain('q_warehouse');
    expect(classResult.nextOntology).toBe(deleteOntologyClass(ontology, 'Warehouse'));
  });

  it('lists individuals when deleting a class and removes them on apply', () => {
    const withIndividuals = `${ontology}
individuals:
  Main:
    type: Warehouse
    properties:
      warehouseName: north
  Shop:
    type: Store
`;
    const model = parseOntology(withIndividuals);
    const warehouse = model.classes.find((item) => item.name === 'Warehouse');
    const plan = planOntologyDeletion(withIndividuals, warehouseBinding, {
      kind: 'class',
      value: warehouse!,
    });
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines).toEqual(expect.arrayContaining(['individuals.Main']));
    expect(plan.descriptionLines).not.toContain('individuals.Shop');
    const result = plan.apply();
    expect(parseOntology(result.nextOntology).individuals.map((item) => item.name)).toEqual(['Shop']);
  });

  it('lists and removes individual property values when deleting a class property', () => {
    const withIndividuals = `${ontology}
individuals:
  Main:
    type: Warehouse
    properties:
      warehouseName: north
      warehouseId: w1
`;
    const model = parseOntology(withIndividuals);
    const property = model.properties.find(
      (item) => item.owner === 'Warehouse' && item.name === 'warehouseName',
    );
    const plan = planOntologyDeletion(withIndividuals, warehouseBinding, {
      kind: 'property',
      value: property!,
    });
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines).toEqual(
      expect.arrayContaining(['individuals.Main.properties.warehouseName']),
    );
    const result = plan.apply();
    expect(parseOntology(result.nextOntology).individuals[0]?.properties).toEqual({
      warehouseId: 'w1',
    });
  });

  it('lists value-map entries that name a deleted individual and leaves the binding unchanged', () => {
    const withIndividuals = `
classes:
  Product: {}
  Category: {}
individuals:
  Retail:
    type: Category
relationships:
  categorized:
    from: Product
    to: Category
`;
    const valueMapBinding = `
relationshipBindings:
  categorized:
    source:
      class: Product
      datasource: warehouse.tables.products
      keys: [id]
      joinOn: [status]
    target:
      class: Category
      datasource: warehouse.tables.products
      keys: [status]
      toValueMap:
        approved: Retail
`;
    const model = parseOntology(withIndividuals);
    const retail = model.individuals.find((item) => item.name === 'Retail');
    const plan = planOntologyDeletion(withIndividuals, valueMapBinding, {
      kind: 'individual',
      value: retail!,
    });
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines.join('\n')).toContain('toValueMap');
    expect(plan.descriptionLines.join('\n')).toContain('Retail');
    const result = plan.apply();
    expect(parseOntology(result.nextOntology).individuals).toEqual([]);
    expect(result.nextBinding).toBeUndefined();
    expect(parseBinding(valueMapBinding).relationshipBindings[0]?.target.toValueMap).toEqual({
      approved: 'Retail',
    });
  });

  it('lists value-map entries naming individuals removed by a class deletion', () => {
    const withIndividuals = `
classes:
  Product: {}
  Category: {}
individuals:
  Retail:
    type: Category
relationships:
  categorized:
    from: Product
    to: Category
`;
    const valueMapBinding = `
relationshipBindings:
  categorized:
    source:
      class: Product
      datasource: warehouse.tables.products
      keys: [id]
      joinOn: [status]
    target:
      class: Category
      datasource: warehouse.tables.products
      keys: [status]
      toValueMap:
        approved: Retail
`;
    const model = parseOntology(withIndividuals);
    const category = model.classes.find((item) => item.name === 'Category');
    const plan = planOntologyDeletion(withIndividuals, valueMapBinding, {
      kind: 'class',
      value: category!,
    });
    expect(plan.kind).toBe('confirm');
    if (plan.kind !== 'confirm') {
      return;
    }
    expect(plan.descriptionLines).toEqual(
      expect.arrayContaining([
        'individuals.Retail',
        'relationshipBindings.categorized.target.toValueMap.approved=Retail',
      ]),
    );
  });

  it('regression: save path still detects orphaned class bindings', () => {
    const binding = parseBinding(`
classBindings:
  Ghost: { source: ds.tables.t, mappings: { id: id } }
relationshipBindings: {}
`);
    expect(
      orphanedOntologyBindings(binding, parseOntology('classes: { Live: {} }')),
    ).toEqual({
      classBindings: ['Ghost'],
      relationshipBindings: [],
    });
  });
});