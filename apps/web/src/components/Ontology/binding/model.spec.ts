import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { validatePairContentBrowser } from '@ontology/aol-validator/browser';
import { deleteOntologyClass, parseOntology } from '../model';
import {
  applyClassDeletionToBinding,
  BindingModelError,
  cascadeRemoveClassFromBinding,
  createClassBinding,
  deletedOntologyBindings,
  editOntologyBindings,
  formatBindingYaml,
  generateClassBindingTemplate,
  generateOntologyBinding,
  isPropertyPrimaryKeyMapping,
  mergeClassBindingFromTable,
  orphanedOntologyBindings,
  planClassDeletionImpact,
  planPropertyDeletionImpact,
  relationshipsUsingBindingSource,
  removeClassBindingMapping,
  replaceClassBindingFromTable,
  replayBindingDraftChange,
  parseBinding,
  resolveSource,
  relationshipBindingTable,
  setBindingOntologyVersion,
  setClassBindingColumn,
  setClassBindingPrimaryKeys,
  setRelationshipBinding,
  suggestMappings,
} from './model';

const metadata = {
  ontology: 'plant',
  version: '1.0.0',
  displayName: 'Plant',
  description: '',
};

it('matches distinct Chinese properties to their same-named columns', () => {
  const { properties } = parseOntology('classes: {Item: {properties: {国家: {type: string}, 地区: {type: string}}}}');
  const table = { columns: [{ name: '地区', type: 'text' }, { name: '国家', type: 'text' }] };
  expect(suggestMappings(properties, table, [])).toEqual([
    { property: '国家', column: '国家' },
    { property: '地区', column: '地区' },
  ]);
});

it('prefers exact Chinese column names and skips ambiguous normalized matches', () => {
  const { properties } = parseOntology('classes: {Item: {properties: {国家: string, 国_家: string, 地_区: string}}}');
  const table = { columns: [
    { name: '国家', type: 'text' },
    { name: '国家_', type: 'text' },
    { name: '地区', type: 'text' },
  ] };
  expect(suggestMappings(properties, table, [])).toEqual([
    { property: '国家', column: '国家' },
    { property: '地_区', column: '地区' },
  ]);
});

describe('cleaning up bindings for deleted ontology terms', () => {
  const binding = `
datasources: { db: { tables: { shipments: { columns: { id: bigint } } } } }
classBindings:
  Shipment: { source: db.tables.shipments, mappings: { id: id } }
  Package: { source: db.tables.shipments, mappings: { id: id } }
relationshipBindings:
  ships:
    source: { class: Order, datasource: db.tables.orders }
    target: { class: Shipment, datasource: db.tables.shipments }
    bridge: { datasource: db.tables.links }
    props: { datasource: db.tables.links, mappings: { sequence: seq } }
  unrelated: {}
`;
  const ontology = `
classes: { Order: {}, Shipment: {}, Package: {} }
relationships:
  ships:
    pairs:
      - { from: Order, to: Shipment }
      - { from: Order, to: Package }
`;
  const before = parseOntology(ontology);

  it('removes only the deleted relationship binding and restores its full definition on undo', () => {
    const removals = deletedOntologyBindings(binding, before, { ...before, relationships: [] });
    expect(removals).toEqual({ classBindings: [], relationshipBindings: ['ships'] });
    const deleted = editOntologyBindings(binding, removals!);
    expect(parseBinding(deleted).relationshipBindings.map(({ name }) => name)).toEqual(['unrelated']);
    expect(editOntologyBindings(deleted, removals!, binding)).toBe(binding);

    const edited = deleted.replace('unrelated: {}', 'unrelated: { source: { class: Updated } }');
    const restored = editOntologyBindings(edited, removals!, binding);
    expect(parseBinding(restored).relationshipBindings).toEqual([
      expect.objectContaining({ name: 'unrelated', source: expect.objectContaining({ className: 'Updated' }) }),
      parseBinding(binding).relationshipBindings[0],
    ]);
    expect(parseBinding(editOntologyBindings(restored, removals!)).relationshipBindings)
      .toEqual(parseBinding(edited).relationshipBindings);
  });

  it('cleans up a removed bound endpoint pair even if another pair remains', () => {
    expect(deletedOntologyBindings(binding, before, { ...before, relationships: before.relationships.slice(1) }))
      .toEqual({ classBindings: [], relationshipBindings: ['ships'] });
    expect(deletedOntologyBindings(binding, before, { ...before, relationships: before.relationships.slice(0, 1) }))
      .toBeNull();
  });

  it('undoes and redoes graph deletion of a class with both class and relationship bindings', () => {
    const after = parseOntology(deleteOntologyClass(ontology, 'Shipment'));
    const removals = deletedOntologyBindings(binding, before, after);
    expect(removals).toEqual({ classBindings: ['Shipment'], relationshipBindings: ['ships'] });
    const deleted = editOntologyBindings(binding, removals!);
    const original = parse(binding);
    expect(parse(deleted)).toEqual({
      ...original,
      classBindings: { Package: original.classBindings.Package },
      relationshipBindings: { unrelated: {} },
    });
    const changed = deleted.replace('mappings: {id: id}', 'mappings: {id: package_id}');
    const undone = editOntologyBindings(changed, removals!, binding);
    expect(parse(undone).classBindings).toEqual({
      Shipment: original.classBindings.Shipment,
      Package: { ...original.classBindings.Package, mappings: { id: 'package_id' } },
    });
    expect(parse(editOntologyBindings(undone, removals!))).toEqual(parse(changed));
  });

  it('lists orphaned entries for YAML saves and skips a broken YAML draft', () => {
    const model = parseBinding(binding);
    expect(orphanedOntologyBindings(model, parseOntology('classes: ['))).toBeNull();
    expect(orphanedOntologyBindings(model, parseOntology('classes: { Package: {} }'))).toEqual({
      classBindings: ['Shipment'],
      relationshipBindings: ['ships', 'unrelated'],
    });
  });
});

describe('generateClassBindingTemplate', () => {
  it('builds a table and mappings from class properties and a datasource', () => {
    const yaml = generateClassBindingTemplate(
      '',
      metadata,
      'Weld',
      [
        {
          id: '1',
          name: 'id',
          owner: 'Weld',
          datatype: 'string',
          values: [],
          description: '',
          required: true,
        },
        {
          id: '2',
          name: 'length',
          owner: 'Weld',
          datatype: 'number',
          values: [],
          description: '',
          required: false,
        },
      ],
      { name: 'mes', dbtype: 'mysql' },
    );
    const model = parseBinding(yaml);
    expect(model.error).toBeNull();
    expect(model.datasources[0]).toMatchObject({ alias: 'mes', type: 'rdbms', connection: 'mes' });
    const binding = model.classBindings.get('Weld');
    expect(binding?.source).toBe('mes.tables.Weld');
    expect(binding?.primaryKeys).toEqual(['id']);
    expect(binding?.mappings).toEqual([
      { property: 'id', column: 'id' },
      { property: 'length', column: 'length' },
    ]);
    expect(
      model.sourcesByPath.get('mes.tables.Weld')?.columns.map((column) => column.name),
    ).toEqual(['id', 'length']);
  });

  it('keeps a renamed column when the template is generated again', () => {
    const first = generateClassBindingTemplate('', metadata, 'Weld', [
      {
        id: '1',
        name: 'id',
        owner: 'Weld',
        datatype: 'string',
        values: [],
        description: '',
        required: true,
      },
    ], { name: 'mes', dbtype: 'mysql' });
    const renamed = setClassBindingColumn(first, 'Weld', 'id', 'weld_id', 'string');
    const again = generateClassBindingTemplate(renamed, metadata, 'Weld', [
      {
        id: '1',
        name: 'id',
        owner: 'Weld',
        datatype: 'string',
        values: [],
        description: '',
        required: true,
      },
    ], { name: 'mes', dbtype: 'mysql' });
    expect(parseBinding(again).classBindings.get('Weld')?.mappings).toEqual([
      { property: 'id', column: 'weld_id' },
    ]);
  });
});

describe('generateOntologyBinding', () => {
  const property = (
    name: string,
    owner: string,
    datatype: string,
  ) => ({
    id: `${owner}.${name}`,
    name,
    owner,
    datatype,
    values: [],
    description: '',
    required: false,
  });

  it('maps classes and relationships onto real tables and columns', () => {
    const result = generateOntologyBinding(
      metadata,
      [
        { name: 'Weld' },
        { name: 'Plant' },
        { name: 'Missing' },
      ],
      [
        property('id', 'Weld', 'string'),
        property('length', 'Weld', 'number'),
        property('note', 'Weld', 'number'),
        property('id', 'Plant', 'string'),
        property('name', 'Plant', 'string'),
      ],
      [
        { name: 'placedAt', from: 'Weld', to: 'Plant', kind: 'relationship' },
        { name: 'subclassOf', from: 'Weld', to: 'Plant', kind: 'subclass' },
      ],
      { name: 'mes', dbtype: 'mysql' },
      [
        {
          name: 'weld',
          columns: [
            { name: 'id', type: 'varchar', primary: true },
            { name: 'length', type: 'decimal', primary: false },
            { name: 'note', type: 'varchar', primary: false },
          ],
        },
        {
          name: 'plant',
          columns: [
            { name: 'id', type: 'varchar', primary: true },
            { name: 'name', type: 'varchar', primary: false },
            { name: 'weld_id', type: 'varchar', primary: false },
          ],
        },
      ],
    );
    const model = parseBinding(result.yaml);
    expect(result.classCount).toBe(2);
    expect(result.relationshipCount).toBe(1);
    expect(model.classBindings.get('Missing')).toBeUndefined();
    expect(model.classBindings.get('Weld')?.mappings).toEqual([
      { property: 'id', column: 'id' },
      { property: 'length', column: 'length' },
    ]);
    expect(model.classBindings.get('Weld')?.source).toBe('mes.tables.weld');
    const placed = model.relationshipBindings[0];
    expect(placed?.name).toBe('placedAt');
    expect(placed?.source).toMatchObject({ className: 'Weld', keys: ['id'], joinOn: ['id'] });
    expect(placed?.source.datasource).toBe('mes.tables.weld');
    expect(placed?.target.datasource).toBe('mes.tables.plant');
    expect(placed?.target.joinOn).toEqual(['weld_id']);
    expect(model.sourcesByPath.get('mes.tables.plant')?.columns.map(({ name }) => name)).toContain('weld_id');
    expect(relationshipBindingTable(model, { ...placed!.source, datasource: 'mes' }, 'Weld')?.path).toBe('mes.tables.weld');
  });
});

describe('parseBinding sources', () => {
  const binding = [
    'binding: plant.default',
    'boundOntology: plant',
    'datasources:',
    '  mes:',
    '    type: mysql',
    '    connection: MES',
    '    tables:',
    '      weld:',
    '        keys: { primary: [id] }',
    '        columns:',
    '          id: { type: integer }',
    '    views:',
    '      v_weld:',
    '        keys: { primary: [id] }',
    '        columns:',
    '          id: { type: bigint }',
    '    queries:',
    '      weld_q:',
    '        sql: SELECT id, length FROM weld',
    '        keys: { primary: [id] }',
    '        columns:',
    '          id: { type: integer }',
    '          length: { type: decimal }',
    'classBindings:',
    '  Weld: { source: mes.queries.weld_q }',
  ].join('\n');

  it('reads tables, views and named queries with their declared columns', () => {
    const model = parseBinding(binding);
    expect([...model.sourcesByPath.keys()]).toEqual([
      'mes.tables.weld',
      'mes.views.v_weld',
      'mes.queries.weld_q',
    ]);
    expect(model.sourcesByPath.get('mes.views.v_weld')).toMatchObject({
      kind: 'views',
      name: 'v_weld',
      primaryKeys: ['id'],
      columns: [{ name: 'id', type: 'bigint' }],
    });
    expect(model.sourcesByPath.get('mes.queries.weld_q')).toMatchObject({
      kind: 'queries',
      name: 'weld_q',
      primaryKeys: ['id'],
      columns: [
        { name: 'id', type: 'integer' },
        { name: 'length', type: 'decimal' },
      ],
    });
  });

  it('does not add an undeclared column to a named query', () => {
    const next = setClassBindingColumn(binding, 'Weld', 'length', 'missing_col', 'number');
    const model = parseBinding(next);
    expect(model.classBindings.get('Weld')?.mappings).toEqual([
      { property: 'length', column: 'missing_col' },
    ]);
    expect(
      model.sourcesByPath.get('mes.queries.weld_q')?.columns.map((column) => column.name),
    ).toEqual(['id', 'length']);
  });
});

it('reads AOL v0.9 relationship bridge and edge-property mappings', () => {
  const model = parseBinding(`
binding: workforce.pg
boundOntology: workforce
boundOntologyVersion: 0.9.0
datasources: {}
classBindings: {}
relationshipBindings:
  worksFor:
    bridge:
      datasource: hr.tables.employment
      sourceJoinOn: [employee_id]
      targetJoinOn: [organization_id]
    source:
      class: Employee
      datasource: hr.tables.employees
      keys: [id]
    target:
      class: Organization
      datasource: hr.tables.organizations
      keys: [id]
    props:
      datasource: hr.tables.employment
      mappings:
        since: started_at
        role: job_title
`);

  expect(model.relationshipBindings[0]).toMatchObject({
    bridge: {
      datasource: 'hr.tables.employment',
      sourceJoinOn: ['employee_id'],
      targetJoinOn: ['organization_id'],
    },
    props: {
      datasource: 'hr.tables.employment',
      mappings: [
        { property: 'since', column: 'started_at' },
        { property: 'role', column: 'job_title' },
      ],
    },
  });
});

describe('resolveSource', () => {
  const model = parseBinding(
    [
      'binding: plant.default',
      'boundOntology: plant',
      'datasources:',
      '  mes:',
      '    connection: MES',
      '    queries:',
      '      weld_q:',
      '        sql: SELECT id FROM weld',
      '        columns:',
      '          id: { type: integer }',
      'classBindings:',
      '  Weld: { source: mes.queries.weld_q }',
      '  Seam: { source: mes.views.v_seam }',
      'relationshipBindings: {}',
    ].join('\n'),
  );

  it('prefers the declared source', () => {
    expect(resolveSource(model, 'mes.queries.weld_q')).toMatchObject({
      kind: 'queries',
      name: 'weld_q',
      columns: [{ name: 'id', type: 'integer' }],
    });
  });

  it('falls back to the path for an undeclared view', () => {
    expect(resolveSource(model, 'mes.views.v_seam')).toEqual({
      path: 'mes.views.v_seam',
      datasource: 'mes',
      kind: 'views',
      name: 'v_seam',
      primaryKeys: [],
      columns: [],
    });
  });

  it('rejects strings that are not a source path', () => {
    expect(resolveSource(model, 'mes.tables')).toBeUndefined();
    expect(resolveSource(model, '')).toBeUndefined();
  });
});

it('writes a relationship between two tables with no class binding and preserves other entries', () => {
  const content = 'datasources: {mes: {connection: legacy}}\nrelationshipBindings: {old: {target: {keys: [site_code], joinOn: [site_code]}}}\n';
  const datasource = { name: 'mes', dbtype: 'postgres' };
  const updated = setRelationshipBinding(content, metadata, {
    name: 'locatedAt',
    source: { className: 'Weld', datasource: '', keys: ['id'], joinOn: ['plant_id'] },
    target: { className: 'Plant', datasource: '', keys: ['id'], joinOn: ['id'] },
  }, {
    source: { datasource, table: { name: 'welds', columns: [
      { name: 'id', type: 'integer', primary: true },
      { name: 'plant_id', type: 'integer' },
    ] } },
    target: { datasource, table: { name: 'plants', columns: [{ name: 'id', type: 'integer', primary: true }] } },
  });
  expect(updated).toContain('      keys:\n        - site_code\n      joinOn:\n        - site_code');
  expect(updated).toContain('      keys:\n        - id\n      joinOn:\n        - plant_id');
  expect(updated).toContain('      keys:\n        - id\n      joinOn:\n        - id');
  const result = parseBinding(updated);
  expect(result.classBindings.size).toBe(0);
  expect(result.datasources.map(({ connection }) => connection)).toEqual(['legacy', 'mes']);
  expect(result.relationshipBindings.map(({ name }) => name)).toEqual(['old', 'locatedAt']);
  expect(result.relationshipBindings[1].source.datasource).toBe('mes_2.tables.welds');
  expect(result.relationshipBindings[1].target.datasource).toBe('mes_2.tables.plants');
});

describe('mergeClassBindingFromTable', () => {
  it('reuses a physical table through its existing alias and keeps each class mapping independent', () => {
    const content = `
binding: plant.default
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources:
  MES: { connection: Other }
  warehouse:
    connection: MES
    type: rdbms
    tables:
      welds:
        keys: { primary: [id, weld_code] }
        columns:
          id: { type: bigint, description: Internal identifier }
          weld_code: { type: text, description: Business identifier }
classBindings:
  Weld:
    source: warehouse.tables.welds
    keys: { primary: [id, weld_code] }
    mappings: { code: weld_code }
`;
    const table = {
      name: 'welds',
      columns: [
        { name: 'id', type: 'bigint', primary: true },
        { name: 'weld_code', type: 'varchar' },
        { name: 'length', type: 'numeric' },
        { name: 'alternate_code', type: 'text' },
      ],
    };
    const next = mergeClassBindingFromTable(content, metadata, 'WeldSummary',
      { name: 'MES', dbtype: 'postgresql' }, table, [
        { property: 'code', column: 'weld_code' },
        { property: 'length', column: 'length' },
      ]);
    const model = parseBinding(next);
    const before = parse(content);
    const after = parse(next);
    expect(after.classBindings.Weld).toEqual(before.classBindings.Weld);
    expect(after.datasources.warehouse).toEqual({
      ...before.datasources.warehouse,
      tables: { welds: {
        ...before.datasources.warehouse.tables.welds,
        columns: {
          ...before.datasources.warehouse.tables.welds.columns,
          length: { type: 'number' },
        },
      } },
    });
    expect(model.classBindings.get('Weld')).toMatchObject({
      source: 'warehouse.tables.welds',
      mappings: [{ property: 'code', column: 'weld_code' }],
    });
    expect(model.classBindings.get('WeldSummary')).toMatchObject({
      source: 'warehouse.tables.welds',
      primaryKeys: ['id', 'weld_code'],
      mappings: [{ property: 'code', column: 'weld_code' }, { property: 'length', column: 'length' }],
    });
    expect(model.datasources.find(({ alias }) => alias === 'MES')?.connection).toBe('Other');

    const remapped = setClassBindingColumn(next, 'WeldSummary', 'code', 'alternate_code', 'string');
    const edited = setClassBindingPrimaryKeys(remapped, 'WeldSummary', ['id']);
    expect(parse(edited)).toEqual({
      ...after,
      classBindings: {
        Weld: after.classBindings.Weld,
        WeldSummary: {
          source: 'warehouse.tables.welds',
          keys: { primary: ['id'] },
          mappings: { code: 'alternate_code', length: 'length' },
        },
      },
    });
    const unmapped = setClassBindingColumn(edited, 'WeldSummary', 'code', '', 'string');
    expect(parse(unmapped).classBindings).toEqual({
      Weld: after.classBindings.Weld,
      WeldSummary: {
        source: 'warehouse.tables.welds',
        keys: { primary: ['id'] },
        mappings: { length: 'length' },
      },
    });
    const reapplied = mergeClassBindingFromTable(edited, metadata, 'WeldSummary',
      { name: 'MES', dbtype: 'postgresql' }, table, [{ property: 'code', column: 'weld_code' }]);
    expect(parse(reapplied)).toEqual(parse(edited));
  });

  it('reuses an existing alias for the same connection and rejects a different connection', () => {
    const source = [
      'binding: plant.default',
      'boundOntology: plant',
      'datasources:',
      '  custom: { connection: MES }',
      'classBindings:',
      '  Weld: { source: custom.tables.welds }',
    ].join('\n');
    const table = { name: 'welds', columns: [{ name: 'id', type: 'bigint', primary: true }] };
    const mapping = [{ property: 'id', column: 'id' }];
    const result = mergeClassBindingFromTable(source, metadata, 'Weld', { name: 'MES', dbtype: 'postgresql' }, table, mapping);
    expect(parseBinding(result).classBindings.get('Weld')?.source).toBe('custom.tables.welds');
    expect(() => mergeClassBindingFromTable(source, metadata, 'Weld', { name: 'Other', dbtype: 'postgresql' }, table, mapping)).toThrow();
  });
  it('creates a valid binding skeleton when this ontology has no binding yet', () => {
    const merged = mergeClassBindingFromTable(
      '',
      metadata,
      'Weld',
      { name: 'MES', dbtype: 'postgresql' },
      { name: 'welds', columns: [{ name: 'id', type: 'bigint', primary: true }] },
      [{ property: 'id', column: 'id' }],
    );
    const model = parseBinding(merged);
    expect(model.error).toBeNull();
    expect(model.metadata).toMatchObject({ binding: 'plant.default', boundOntology: 'plant' });
    expect(model.classBindings.get('Weld')).toMatchObject({
      source: 'MES.tables.welds',
      mappings: [{ property: 'id', column: 'id' }],
    });
  });

  it('adds a live table and mappings without replacing an existing mapping', () => {
    const source = `binding: plant.default\nboundOntology: plant\nboundOntologyVersion: 1.0.0\ndatasources: {}\nclassBindings:\n  Weld:\n    mappings:\n      code: legacy_code\nrelationshipBindings: {}\n`;
    const merged = mergeClassBindingFromTable(
      source,
      metadata,
      'Weld',
      { name: 'MES', dbtype: 'postgresql' },
      {
        name: 'welds',
        columns: [
          { name: 'id', type: 'bigint', primary: true },
          { name: 'code', type: 'varchar', primary: false },
          { name: 'length', type: 'numeric', primary: false },
        ],
      },
      [
        { property: 'code', column: 'code' },
        { property: 'length', column: 'length' },
      ],
    );
    const model = parseBinding(merged);
    expect(model.classBindings.get('Weld')).toMatchObject({
      source: 'MES.tables.welds',
      primaryKeys: ['id'],
      mappings: [
        { property: 'code', column: 'legacy_code' },
        { property: 'length', column: 'length' },
      ],
    });
    expect(
      model.sourcesByPath.get('MES.tables.welds')?.columns.map((column) => column.name),
    ).toEqual(['id', 'code', 'length']);
  });
});

describe('replaceClassBindingFromTable', () => {
  const binding = `
binding: plant.default
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources:
  warehouse:
    connection: Main
    tables:
      items: { keys: { primary: [id] }, columns: { id: { type: bigint, description: Main ID } } }
  Other_DB: { connection: Legacy }
classBindings:
  Product: { source: warehouse.tables.items, keys: { primary: [id] }, mappings: { code: old_code } }
  Summary: { source: warehouse.tables.items, keys: { primary: [id] }, mappings: { code: old_code } }
relationshipBindings:
  contains: { source: { class: Product, datasource: warehouse.tables.items } }
  reports: { source: { class: Summary, datasource: warehouse.tables.items } }
`;
  const table = { name: 'items', columns: [
    { name: 'item_id', type: 'integer', primary: true },
    { name: 'new_code', type: 'text' },
  ] };
  const datasource = { name: 'Other DB', dbtype: 'postgresql' };

  it('changes an existing binding to a same-named table on another datasource without modifying its neighbors', () => {
    const target = replaceClassBindingFromTable(
      binding, metadata, 'Product', datasource, table, [{ property: 'label', column: 'new_code' }],
      { source: 'warehouse.tables.items', primaryKeys: ['item_id'] },
    );
    const before = parse(binding);
    const after = parse(target);
    expect(after.classBindings).toEqual({
      Product: { source: 'Other_DB_2.tables.items', keys: { primary: ['item_id'] }, mappings: { label: 'new_code' } },
      Summary: before.classBindings.Summary,
    });
    expect(after.datasources.warehouse).toEqual(before.datasources.warehouse);
    expect(after.datasources.Other_DB).toEqual(before.datasources.Other_DB);
    expect(after.relationshipBindings).toEqual(before.relationshipBindings);
    expect(relationshipsUsingBindingSource(parseBinding(binding), 'Product', 'warehouse.tables.items')).toEqual(['contains']);
  });

  it('accepts leaving properties unbound and rejects stale or absent columns', () => {
    const target = replaceClassBindingFromTable(binding, metadata, 'Product', datasource, table, [],
      { source: 'warehouse.tables.items', primaryKeys: ['item_id'] });
    expect(parse(target).classBindings.Product.mappings).toEqual({});
    expect(() => replaceClassBindingFromTable(binding, metadata, 'Product', datasource, table, [],
      { source: 'warehouse.tables.items', primaryKeys: ['id'] })).toThrow('not on the new table');
    expect(() => replaceClassBindingFromTable(target, metadata, 'Product', datasource, table, [],
      { source: 'warehouse.tables.items', primaryKeys: ['item_id'] })).toThrow('existing binding changed');
  });

  it('pins legacy relationship endpoints to their original table when a class changes source', () => {
    const legacy = binding.replace(/relationshipBindings:[\s\S]+/, `relationshipBindings:
  contains:
    source: { datasource: warehouse }
    target: { datasource: warehouse, keys: [id] }
`);
    const relationships = parseOntology('relationships: {contains: {from: Product, to: Summary}}').relationships;
    expect(relationshipsUsingBindingSource(parseBinding(legacy), 'Product', 'warehouse.tables.items', relationships))
      .toEqual(['contains']);
    const target = replaceClassBindingFromTable(legacy, metadata, 'Product', { ...datasource, name: 'Main' },
      { ...table, name: 'replacement' }, [], { source: 'warehouse.tables.items', primaryKeys: ['item_id'], relationships });
    expect(parse(target).relationshipBindings.contains).toEqual({
      source: { class: 'Product', datasource: 'warehouse.tables.items', keys: ['id'] },
      target: { class: 'Summary', datasource: 'warehouse.tables.items', keys: ['id'] },
    });
  });

  it('preserves values referenced by aliases outside the replaced binding', () => {
    const aliased = binding.replace('mappings: { code: old_code }', 'mappings: &shared { code: old_code }')
      .replace('keys: { primary: [id] }, mappings: { code: old_code } }', 'keys: { primary: [id] }, mappings: *shared }');
    expect(parse(aliased).classBindings.Summary.mappings).toEqual({ code: 'old_code' });
    const target = replaceClassBindingFromTable(aliased, metadata, 'Product', datasource, table,
      [{ property: 'code', column: 'new_code' }], { source: 'warehouse.tables.items', primaryKeys: ['item_id'] });
    const result = parse(target);
    expect(result.classBindings.Product.mappings).toEqual({ code: 'new_code' });
    expect(result.classBindings.Summary).toEqual(parse(aliased).classBindings.Summary);
  });

  it('replays replacement without overwriting a later edit to a separate binding', () => {
    const target = replaceClassBindingFromTable(binding, metadata, 'Product', datasource, table,
      [{ property: 'newField', column: 'new_code' }], { source: 'warehouse.tables.items', primaryKeys: ['item_id'] });
    const changed = setClassBindingPrimaryKeys(target, 'Summary', ['old_code']);
    const undone = replayBindingDraftChange(changed, target, binding);
    expect(parse(undone).classBindings.Product).toEqual(parse(binding).classBindings.Product);
    expect(parse(undone).classBindings.Summary.keys.primary).toEqual(['old_code']);
    const redone = replayBindingDraftChange(undone, binding, target);
    expect(parse(redone)).toEqual(parse(changed));
    expect(() => replayBindingDraftChange(setClassBindingPrimaryKeys(changed, 'Product', ['new_code']), target, binding))
      .toThrow('binding changed after');
  });
});

describe('setBindingOntologyVersion', () => {
  it('updates only boundOntologyVersion and preserves comments', () => {
    const source =
      '# keep\nbinding: plant.default\nboundOntology: plant\nboundOntologyVersion: 0.1.3\ndatasources: {}\nclassBindings: {}\nrelationshipBindings: {}\n';
    const next = setBindingOntologyVersion(source, '0.1.4');
    expect(parse(next).boundOntologyVersion).toBe('0.1.4');
    expect(next).toContain('# keep');
  });

  it('returns invalid YAML unchanged', () => {
    expect(setBindingOntologyVersion('binding: [', '0.1.4')).toBe('binding: [');
  });
});

it('replays a 1 MiB binding with 200 entries within the performance budget', () => {
  const padding = 'x'.repeat(700_000);
  const entries = Array.from({ length: 200 }, (_, index) => [
    `  C${index}:`,
    `    source: ds.tables.t${index}`,
    `    keys: { primary: [id_${index}] }`,
    `    mappings: { id: id_${index} }`,
  ].join('\n')).join('\n');
  const before = `binding: perf\nboundOntology: perf\nboundOntologyVersion: '1'\npadding: "${padding}"\nclassBindings:\n${entries}\n`;
  const after = before.replace('keys: { primary: [id_0] }', 'keys: { primary: [id_0, extra] }');

  const started = performance.now();
  const replayed = replayBindingDraftChange(after, after, before);
  const elapsed = performance.now() - started;

  expect(elapsed).toBeLessThan(5000);
  expect(replayed).toContain('keys: { primary: [id_0] }');
  expect(replayed).toContain('C199:');
});

describe('primary-key property mapping checks', () => {
  const binding = `
datasources: { ds: { queries: { q: { columns: { id: bigint, name: text } } } } }
classBindings:
  Warehouse:
    source: ds.queries.q
    keys: { primary: [id, code] }
    mappings: { warehouseId: id, warehouseName: name, warehouse_id: orphan_name }
`;

  it('detects when a mapped column is in keys.primary', () => {
    expect(isPropertyPrimaryKeyMapping(binding, 'Warehouse', 'warehouseId')).toBe(true);
  });

  it('treats composite primary keys as blocking when any mapped column matches', () => {
    const withCode = `${binding}\n`.replace(
      'mappings: { warehouseId: id, warehouseName: name, warehouse_id: orphan_name }',
      'mappings: { warehouseId: id, regionCode: code, warehouseName: name, warehouse_id: orphan_name }',
    );
    expect(isPropertyPrimaryKeyMapping(withCode, 'Warehouse', 'regionCode')).toBe(true);
    expect(isPropertyPrimaryKeyMapping(withCode, 'Warehouse', 'warehouseName')).toBe(false);
  });

  it('does not block when the property has no mapping even if the name matches a primary column', () => {
    expect(isPropertyPrimaryKeyMapping(binding, 'Warehouse', 'warehouse_id')).toBe(false);
    expect(isPropertyPrimaryKeyMapping(binding, 'Warehouse', 'missing')).toBe(false);
  });

  it('returns false when the class binding is missing', () => {
    expect(isPropertyPrimaryKeyMapping(binding, 'Missing', 'warehouseId')).toBe(false);
  });
});

describe('property deletion impact and mapping cleanup', () => {
  const binding = `
datasources: { ds: { queries: { q: { columns: { id: bigint, name: text } } } } }
classBindings:
  Warehouse:
    source: ds.queries.q
    keys: { primary: [id] }
    mappings: { warehouseId: id, warehouseName: name }
`;

  it('blocks deletion when the mapped column is a primary key', () => {
    expect(planPropertyDeletionImpact(binding, 'Warehouse', 'warehouseId')).toEqual({
      blocked: true,
      reason: expect.stringContaining('primary'),
      mappings: [],
    });
  });

  it('lists the mapping path for a normal property', () => {
    expect(planPropertyDeletionImpact(binding, 'Warehouse', 'warehouseName')).toEqual({
      blocked: false,
      mappings: ['classBindings.Warehouse.mappings.warehouseName'],
    });
  });

  it('explains when there is no mapping to remove', () => {
    expect(planPropertyDeletionImpact(binding, 'Warehouse', 'unused')).toEqual({
      blocked: false,
      mappings: [],
      reason: expect.stringContaining('mapping'),
    });
  });

  it('removes a mapping entry without touching other mappings', () => {
    const next = removeClassBindingMapping(binding, 'Warehouse', 'warehouseName');
    expect(parse(next).classBindings.Warehouse.mappings).toEqual({ warehouseId: 'id' });
  });

  it('is a no-op when classBinding or mapping is missing', () => {
    expect(parse(removeClassBindingMapping(binding, 'Missing', 'warehouseName'))).toEqual(parse(binding));
    expect(parse(removeClassBindingMapping(binding, 'Warehouse', 'missing')).classBindings.Warehouse.mappings)
      .toEqual(parse(binding).classBindings.Warehouse.mappings);
  });
});

describe('class deletion impact and cascade prune', () => {
  const ontology = `
classes: { Warehouse: {}, Store: {}, Order: {} }
relationships:
  ships:
    pairs:
      - { from: Order, to: Warehouse }
      - { from: Order, to: Store }
`;
  const before = parseOntology(ontology);
  const binding = `
datasources:
  rs_dw:
    connection: DW
    queries:
      q_warehouse: { columns: { id: bigint } }
      q_shared: { columns: { id: bigint } }
classBindings:
  Warehouse: { source: rs_dw.queries.q_warehouse, mappings: { id: id } }
  Store: { source: rs_dw.queries.q_shared, mappings: { id: id } }
relationshipBindings:
  ships:
    source: { class: Order, datasource: rs_dw.queries.q_shared }
    target: { class: Warehouse, datasource: rs_dw.queries.q_warehouse }
    bridge: { datasource: rs_dw.queries.q_shared }
    props: { datasource: rs_dw.queries.q_shared, mappings: { seq: seq } }
  other: { source: { class: Store, datasource: rs_dw.queries.q_shared } }
`;

  it('lists class bindings, orphaned relationships, and exclusive datasource resources', () => {
    const after = parseOntology(deleteOntologyClass(ontology, 'Warehouse'));
    const impact = planClassDeletionImpact(binding, after, before);
    expect(impact.classBindings).toEqual(['Warehouse']);
    expect(impact.relationshipBindings).toContain('ships');
    expect(impact.datasourceResources).toContain('datasources.rs_dw.queries.q_warehouse');
    expect(impact.datasourceResources).not.toContain('datasources.rs_dw.queries.q_shared');
    expect(impact.emptyDatasourceAliases).toEqual([]);
  });

  it('plans empty datasource aliases when the last resource is pruned', () => {
    const solo = `
datasources:
  solo:
    connection: Solo
    queries:
      only: { columns: { id: bigint } }
classBindings:
  Warehouse: { source: solo.queries.only }
relationshipBindings: {}
`;
    const impact = planClassDeletionImpact(
      solo,
      parseOntology('classes: {}'),
      parseOntology('classes: { Warehouse: {} }'),
    );
    expect(impact.classBindings).toEqual(['Warehouse']);
    expect(impact.datasourceResources).toEqual(['datasources.solo.queries.only']);
    expect(impact.emptyDatasourceAliases).toEqual(['solo']);
  });

  it('applies cascade removal and keeps shared queries', () => {
    const after = parseOntology(deleteOntologyClass(ontology, 'Warehouse'));
    const impact = planClassDeletionImpact(binding, after, before);
    const next = applyClassDeletionToBinding(binding, impact);
    const parsed = parse(next);
    expect(parsed.classBindings).toEqual({
      Store: { source: 'rs_dw.queries.q_shared', mappings: { id: 'id' } },
    });
    expect(parsed.relationshipBindings).toEqual({ other: { source: { class: 'Store', datasource: 'rs_dw.queries.q_shared' } } });
    expect(parsed.datasources.rs_dw.queries).toEqual({ q_shared: { columns: { id: 'bigint' } } });
    expect(parsed.datasources.rs_dw.queries.q_warehouse).toBeUndefined();
  });

  it('supports cascadeRemoveClassFromBinding with ontology after state', () => {
    const after = parseOntology(deleteOntologyClass(ontology, 'Warehouse'));
    const next = cascadeRemoveClassFromBinding(binding, 'Warehouse', after, before);
    expect(parseBinding(next).classBindings.has('Warehouse')).toBe(false);
    expect(parse(next).datasources.rs_dw.queries.q_warehouse).toBeUndefined();
  });

  it('returns empty content unchanged and rejects broken YAML', () => {
    expect(applyClassDeletionToBinding('', { classBindings: [], relationshipBindings: [], datasourceResources: [], emptyDatasourceAliases: [] })).toBe('');
    expect(() => applyClassDeletionToBinding('classBindings: [', {
      classBindings: ['X'], relationshipBindings: [], datasourceResources: [], emptyDatasourceAliases: [],
    })).toThrow(BindingModelError);
  });
});

describe('cascade delete undo and race', () => {
  const ontology = `classes: { Warehouse: {}, Store: {} }\nrelationships:\n  links: { pairs: [{ from: Store, to: Warehouse }] }`;
  const before = parseOntology(ontology);
  const binding = `
datasources:
  rs_dw:
    connection: DW
    queries:
      q_warehouse: { columns: { id: bigint } }
      q_store: { columns: { id: bigint } }
classBindings:
  Warehouse: { source: rs_dw.queries.q_warehouse, mappings: { id: id } }
  Store: { source: rs_dw.queries.q_store, mappings: { id: id } }
relationshipBindings:
  links:
    source: { class: Store, datasource: rs_dw.queries.q_store }
    target: { class: Warehouse, datasource: rs_dw.queries.q_warehouse }
`;

  it('restores pruned query resources on undo via replayBindingDraftChange', () => {
    const afterOntology = parseOntology(deleteOntologyClass(ontology, 'Warehouse'));
    const beforeCascade = binding;
    const afterCascade = cascadeRemoveClassFromBinding(binding, 'Warehouse', afterOntology, before);
    expect(parse(afterCascade).datasources.rs_dw.queries.q_warehouse).toBeUndefined();
    const restored = replayBindingDraftChange(afterCascade, afterCascade, beforeCascade);
    expect(parse(restored)).toEqual(parse(beforeCascade));
  });

  it('rejects undo when a removed binding entry was reintroduced after cascade', () => {
    const afterOntology = parseOntology(deleteOntologyClass(ontology, 'Warehouse'));
    const beforeCascade = binding;
    const afterCascade = cascadeRemoveClassFromBinding(binding, 'Warehouse', afterOntology, before);
    const warehouseSource = parseBinding(beforeCascade).sourcesByPath.get('rs_dw.queries.q_warehouse')!;
    const edited = createClassBinding(afterCascade, 'Warehouse', warehouseSource);
    expect(() => replayBindingDraftChange(edited, afterCascade, beforeCascade)).toThrow('binding changed after');
  });
});

it('plans and applies class deletion on a large binding within the performance budget', () => {
  const padding = 'p'.repeat(700_000);
  const classLines = Array.from({ length: 100 }, (_, index) => [
    `  C${index}: { source: ds.tables.t${index}, mappings: { id: id_${index} } }`,
  ].join('\n')).join('\n');
  const relationshipLines = Array.from({ length: 100 }, (_, index) => [
    `  R${index}:`,
    `    source: { class: C${index}, datasource: ds.tables.t${index} }`,
    `    target: { class: C${(index + 1) % 100}, datasource: ds.tables.t${(index + 1) % 100} }`,
  ].join('\n')).join('\n');
  const binding = `binding: perf\nboundOntology: perf\nboundOntologyVersion: '1'\npadding: "${padding}"\n` +
    `datasources:\n  ds:\n    connection: Perf\n    tables:\n${Array.from({ length: 100 }, (_, index) =>
      `      t${index}: { columns: { id_${index}: bigint } }`,
    ).join('\n')}\nclassBindings:\n${classLines}\nrelationshipBindings:\n${relationshipLines}\n`;
  const ontologyBefore = parseOntology(`classes: {${Array.from({ length: 100 }, (_, index) => `C${index}: {}`).join(', ')}}`);
  const ontologyAfter = parseOntology(`classes: {${Array.from({ length: 99 }, (_, index) => `C${index + 1}: {}`).join(', ')}}`);

  const started = performance.now();
  const impact = planClassDeletionImpact(binding, ontologyAfter, ontologyBefore);
  const pruned = applyClassDeletionToBinding(binding, impact);
  const elapsed = performance.now() - started;

  expect(elapsed).toBeLessThan(5000);
  expect(parseBinding(pruned).classBindings.has('C0')).toBe(false);
});

describe('formatBindingYaml', () => {
  it('normalizes relationship keys/joinOn to block lists', () => {
    const compact =
      'binding: demo\nboundOntology: plant\nboundOntologyVersion: "1.0.0"\n' +
      'datasources: {mes: {type: rdbms, connection: legacy}}\n' +
      'relationshipBindings: {old: {target: {keys: [site_code], joinOn: [site_code]}}}\n';
    const formatted = formatBindingYaml(compact);
    expect(formatted).toContain('keys:\n');
    expect(formatted).toContain('- site_code');
    expect(formatted).toContain('joinOn:\n');
    expect(formatted).not.toMatch(/keys:\s*\[site_code\]/);
  });

  it('returns invalid YAML unchanged', () => {
    const bad = 'binding: [\n';
    expect(formatBindingYaml(bad)).toBe(bad);
  });
});

describe('relationship value maps', () => {
  const valueMapBinding = `
binding: shop.default
boundOntology: shop
boundOntologyVersion: '1'
datasources:
  warehouse:
    connection: Warehouse
    type: rdbms
    tables:
      products:
        keys: { primary: [id] }
        columns: { id: integer, status: string }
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
        2: Wholesale
`;

  it('parses target toValueMap and source fromValueMap', () => {
    const targetMapped = parseBinding(valueMapBinding).relationshipBindings[0];
    expect(targetMapped?.target.toValueMap).toEqual({ approved: 'Retail', '2': 'Wholesale' });
    expect(targetMapped?.source.fromValueMap).toBeUndefined();

    const sourceMapped = parseBinding(`
relationshipBindings:
  categorized:
    source:
      class: Product
      datasource: warehouse.tables.products
      keys: [status]
      fromValueMap: { open: Retail }
    target:
      class: Category
      datasource: warehouse.tables.products
      keys: [id]
      joinOn: [status]
`).relationshipBindings[0];
    expect(sourceMapped?.source.fromValueMap).toEqual({ open: 'Retail' });
    expect(sourceMapped?.target.toValueMap).toBeUndefined();
  });

  it('writes value maps and deletes the YAML key when the map is empty', () => {
    const datasource = { name: 'Warehouse', dbtype: 'postgresql' };
    const tables = {
      source: {
        datasource,
        table: {
          name: 'products',
          columns: [
            { name: 'id', type: 'integer', primary: true },
            { name: 'status', type: 'string' },
          ],
        },
      },
      target: {
        datasource,
        table: {
          name: 'products',
          columns: [
            { name: 'id', type: 'integer', primary: true },
            { name: 'status', type: 'string' },
          ],
        },
      },
    };
    const written = setRelationshipBinding(valueMapBinding, metadata, {
      name: 'categorized',
      source: { className: 'Product', datasource: '', keys: ['id'], joinOn: ['status'] },
      target: {
        className: 'Category',
        datasource: '',
        keys: ['status'],
        joinOn: [],
        toValueMap: { approved: 'Retail', pending: 'Wholesale' },
      },
    }, tables);
    const parsed = parseBinding(written).relationshipBindings.find((item) => item.name === 'categorized');
    expect(parsed?.target.toValueMap).toEqual({ approved: 'Retail', pending: 'Wholesale' });
    expect(written).toContain('toValueMap:');
    expect(parse(written).relationshipBindings.categorized.target.joinOn).toBeUndefined();

    const cleared = setRelationshipBinding(written, metadata, {
      name: 'categorized',
      source: { className: 'Product', datasource: '', keys: ['id'], joinOn: ['status'] },
      target: {
        className: 'Category',
        datasource: '',
        keys: ['id'],
        joinOn: ['id'],
        toValueMap: {},
      },
    }, tables);
    expect(cleared).not.toContain('toValueMap');
    expect(parseBinding(cleared).relationshipBindings.find((item) => item.name === 'categorized')?.target.toValueMap)
      .toBeUndefined();
  });
});

describe('writers normalize live database types to binding types', () => {
  const sqlite = { name: 'ecom-channel-review', dbtype: 'sqlite' };
  const orders = {
    name: 'orders',
    columns: [
      { name: 'order_id', type: 'text', primary: true },
      { name: 'status', type: 'text' },
      { name: 'created_at', type: 'timestamp' },
      { name: 'gmv', type: 'integer' },
      { name: 'is_gift', type: 'boolean' },
    ],
  };
  const columnTypes = (yaml: string, path: string) =>
    parseBinding(yaml).sourcesByPath.get(path)?.columns.map(({ name, type }) => [name, type]);
  const prop = (name: string, owner: string, datatype: string, required = false) => ({
    id: `${owner}.${name}`, name, owner, datatype, values: [], description: '', required,
  });

  it('setRelationshipBinding writes rdbms and AOL column types', () => {
    const written = setRelationshipBinding('', metadata, {
      name: 'hasStatus',
      source: { className: 'Order', datasource: '', keys: ['order_id'], joinOn: ['status'] },
      target: { className: 'OrderStatus', datasource: '', keys: ['status'], joinOn: [], toValueMap: { paid: 'Paid' } },
    }, {
      source: { datasource: sqlite, table: orders },
      target: { datasource: sqlite, table: orders },
    });
    expect(parseBinding(written).datasources.map(({ type }) => type)).toEqual(['rdbms']);
    expect(columnTypes(written, 'ecom_channel_review.tables.orders')).toEqual([
      ['order_id', 'string'],
      ['status', 'string'],
    ]);
  });

  it('class binding writers write rdbms and AOL column types', () => {
    const template = generateClassBindingTemplate('', metadata, 'Order', [
      prop('orderId', 'Order', 'string', true),
    ], sqlite);
    expect(parseBinding(template).datasources.map(({ type }) => type)).toEqual(['rdbms']);

    const merged = mergeClassBindingFromTable('', metadata, 'Order', sqlite, orders, [
      { property: 'orderId', column: 'order_id' },
      { property: 'status', column: 'status' },
    ]);
    expect(parseBinding(merged).datasources.map(({ type }) => type)).toEqual(['rdbms']);
    expect(columnTypes(merged, 'ecom_channel_review.tables.orders')).toEqual([
      ['order_id', 'string'],
      ['status', 'string'],
    ]);

    const generated = generateOntologyBinding(metadata, [
      { name: 'Orders', external: false },
    ], [
      prop('orderId', 'Orders', 'string', true),
      prop('createdAt', 'Orders', 'datetime'),
      prop('gmv', 'Orders', 'integer'),
      prop('isGift', 'Orders', 'boolean'),
    ], [], sqlite, [orders]);
    expect(parseBinding(generated.yaml).datasources.map(({ type }) => type)).toEqual(['rdbms']);
    expect(columnTypes(generated.yaml, 'ecom_channel_review.tables.orders')).toEqual([
      ['order_id', 'string'],
      ['created_at', 'datetime'],
      ['gmv', 'integer'],
      ['is_gift', 'boolean'],
    ]);
  });

  it('keeps a non-relational dbtype so the binding schema still rejects it', () => {
    const written = generateClassBindingTemplate('', metadata, 'Order', [
      prop('orderId', 'Order', 'string', true),
    ], { name: 'mongo', dbtype: 'mongodb' });
    expect(parseBinding(written).datasources.map(({ type }) => type)).toEqual(['mongodb']);
  });

  it('produces a binding the schema accepts for a sqlite datasource', () => {
    const ontology = `ontology: plant
version: 1.0.0
displayName: Plant
classes:
  Order:
    displayName: Order
    properties:
      orderId: { type: string, required: true }
      status: { type: string }
  OrderStatus:
    displayName: OrderStatus
relationships:
  hasStatus:
    from: Order
    to: OrderStatus
    cardinality: many-to-one
individuals:
  Paid:
    type: OrderStatus
    displayName: Paid
`;
    const content = `binding: plant.default
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources:
  ecom:
    type: rdbms
    connection: ecom-channel-review
    tables:
      orders:
        keys: { primary: [order_id] }
        columns: { order_id: { type: string }, status: { type: string } }
classBindings:
  Order:
    source: ecom.tables.orders
    keys: { primary: [order_id] }
    mappings: { orderId: order_id, status: status }
`;
    const written = setRelationshipBinding(content, metadata, {
      name: 'hasStatus',
      source: { className: 'Order', datasource: '', keys: ['order_id'], joinOn: ['status'] },
      target: { className: 'OrderStatus', datasource: '', keys: ['status'], joinOn: [], toValueMap: { paid: 'Paid' } },
    }, {
      source: { datasource: sqlite, table: orders },
      target: { datasource: sqlite, table: orders },
    });
    const report = validatePairContentBrowser(ontology, written);
    expect(report.allFindings.filter((finding) => finding.severity === 'error')).toEqual([]);

    const mongo = setRelationshipBinding(content, metadata, {
      name: 'hasStatus',
      source: { className: 'Order', datasource: '', keys: ['order_id'], joinOn: ['status'] },
      target: { className: 'OrderStatus', datasource: '', keys: ['status'], joinOn: [] },
    }, {
      source: { datasource: { name: 'mongo', dbtype: 'mongodb' }, table: orders },
      target: { datasource: { name: 'mongo', dbtype: 'mongodb' }, table: orders },
    });
    expect(validatePairContentBrowser(ontology, mongo).errorCount).toBeGreaterThan(0);
  });
});
