import { describe, expect, it } from 'vitest';
import {
  collectBindingColumnIssues,
  collectRelationshipPropertyIssues,
  type ColumnLookup,
} from './columns.js';

const ontology = `
ontology: weld
classes:
  Weld:
    properties:
      length:
        type: number
      name:
        type: string
`;

const binding = `
binding: weld.default
boundOntology: weld
datasources:
  mes:
    type: mysql
    connection: MES
classBindings:
  Weld:
    source: mes.tables.weld_seam
    keys:
      primary: [id]
    mappings:
      length: length
      name: title
`;

function lookup(
  columns: { name: string; type: string }[],
): (connectionName: string, tableName: string) => Promise<ColumnLookup> {
  return async () => ({ columns });
}

describe('collectBindingColumnIssues', () => {
  it('rejects invalid source paths before looking up the table', async () => {
    const issues = await collectBindingColumnIssues(
      binding.replace('mes.tables.weld_seam', 'mes.tables.weld_seam.extra'),
      ontology,
      async () => { throw new Error('Unexpected lookup'); },
    );
    expect(issues).toEqual(['Binding source for “Weld” is invalid.']);
  });

  it('accepts a named query source and validates against its declared columns', async () => {
    const queryBinding = `
binding: weld.default
boundOntology: weld
datasources:
  mes:
    type: mysql
    connection: MES
    queries:
      weld_q:
        sql: SELECT id, length, title FROM weld_seam
        keys:
          primary: [id]
        columns:
          id: { type: integer }
          length: { type: decimal }
          title: { type: varchar }
classBindings:
  Weld:
    source: mes.queries.weld_q
    keys:
      primary: [id]
    mappings:
      length: length
      name: title
`;
    await expect(
      collectBindingColumnIssues(queryBinding, ontology, async () => {
        throw new Error('Unexpected lookup');
      }),
    ).resolves.toEqual([]);
    await expect(
      collectBindingColumnIssues(
        queryBinding.replace('name: title', 'name: missing'),
        ontology,
        async () => { throw new Error('Unexpected lookup'); },
      ),
    ).resolves.toEqual(['Binding column “missing” does not exist on MES.weld_q.']);
  });

  it('rejects a query source that the binding never declares', async () => {
    await expect(
      collectBindingColumnIssues(
        binding.replace('mes.tables.weld_seam', 'mes.queries.weld_q'),
        ontology,
        async () => { throw new Error('Unexpected lookup'); },
      ),
    ).resolves.toEqual(['Binding query “weld_q” was not found on datasource “mes”.']);
  });

  it('accepts a view source', async () => {
    await expect(
      collectBindingColumnIssues(
        binding.replace('mes.tables.weld_seam', 'mes.views.weld_view'),
        ontology,
        lookup([
          { name: 'id', type: 'int' },
          { name: 'length', type: 'decimal' },
          { name: 'title', type: 'varchar' },
        ]),
      ),
    ).resolves.toEqual([]);
  });

  it('rejects mappings to missing ontology properties even when the database column exists', async () => {
    const issues = await collectBindingColumnIssues(
      binding.replace('name: title', 'missing: title'),
      ontology,
      lookup([
        { name: 'id', type: 'int' },
        { name: 'length', type: 'decimal' },
        { name: 'title', type: 'varchar' },
      ]),
    );
    expect(issues).toEqual(['Binding property “Weld.missing” does not exist or has no type.']);
  });
  it('rejects a column that is not on the live table', async () => {
    const issues = await collectBindingColumnIssues(
      binding,
      ontology,
      lookup([
        { name: 'id', type: 'int' },
        { name: 'length', type: 'decimal' },
      ]),
    );
    expect(issues).toEqual([
      'Binding column “title” does not exist on MES.weld_seam.',
    ]);
  });

  it('rejects a mapped column whose type family differs from the property', async () => {
    const issues = await collectBindingColumnIssues(
      binding,
      ontology,
      lookup([
        { name: 'id', type: 'int' },
        { name: 'length', type: 'varchar' },
        { name: 'title', type: 'varchar' },
      ]),
    );
    expect(issues).toEqual([
      'Binding column “length” (varchar) does not match property Weld.length (number).',
    ]);
  });

  it('accepts matching names and type families', async () => {
    const issues = await collectBindingColumnIssues(
      binding,
      ontology,
      lookup([
        { name: 'id', type: 'int' },
        { name: 'length', type: 'decimal' },
        { name: 'title', type: 'varchar' },
      ]),
    );
    expect(issues).toEqual([]);
  });

  it('rejects a missing table, datasource, and a failed read', async () => {
    await expect(
      collectBindingColumnIssues(binding, ontology, async () => ({ columns: [] })),
    ).resolves.toEqual([
      'Binding table “weld_seam” was not found on datasource “MES”.',
    ]);
    await expect(
      collectBindingColumnIssues(binding, ontology, async () => ({ error: 'not_found' })),
    ).resolves.toEqual(['Binding datasource “MES” was not found.']);
    await expect(
      collectBindingColumnIssues(binding, ontology, async () => ({ error: 'timed out' })),
    ).resolves.toEqual(['Binding datasource “MES” could not be read: timed out']);
  });
});

describe('relationship binding validation', () => {
  const relationshipOntology = `
relationships:
  placedAt: {from: Weld, to: Station}
`;
  const relationshipBinding = `
datasources:
  db: {connection: production}
relationshipBindings:
  placedAt:
    source:
      class: Weld
      datasource: db.tables.welds
      keys: [weld_id]
      joinOn: [line_id, station_id]
    target:
      class: Station
      datasource: db.tables.stations
      keys: [line_id, station_id]
`;
  const columns = async (_connection: string, table: string): Promise<ColumnLookup> => ({
    columns: [
      ...(table === 'welds' ? [{ name: 'weld_id', type: 'integer' }] : []),
      { name: 'line_id', type: 'integer' },
      { name: 'station_id', type: 'uuid' },
    ],
  });

  it('accepts an AOL-style composite join with implicit target columns and no class bindings', async () => {
    expect(await collectBindingColumnIssues(relationshipBinding, relationshipOntology, columns)).toEqual([]);
  });

  it('rejects mismatched column pairs and endpoints', async () => {
    expect(await collectBindingColumnIssues(
      relationshipBinding.replace('joinOn: [line_id, station_id]', 'joinOn: [station_id, line_id]'),
      relationshipOntology, columns,
    )).toContain('Binding relationship “placedAt” has invalid join columns.');
    expect(await collectBindingColumnIssues(
      relationshipBinding.replace('class: Station', 'class: Other'),
      relationshipOntology, columns,
    )).toContain('Binding relationship “placedAt” has invalid endpoints.');
  });

  it('allows an existing alias-only relationship binding to be carried forward', async () => {
    expect(await collectBindingColumnIssues(
      relationshipBinding.replace(/db\.tables\.\w+/g, 'db'),
      relationshipOntology, columns,
    )).toEqual([]);
    expect(await collectBindingColumnIssues(
      relationshipBinding.replace(/db\.tables\.\w+/g, 'db').replace(/      class: \w+\n/g, ''),
      relationshipOntology, columns,
    )).toEqual([]);
  });

  it('rejects an alias-only binding for a removed relationship', async () => {
    expect(await collectBindingColumnIssues(
      relationshipBinding.replace(/db\.tables\.\w+/g, 'db'),
      'relationships: {}', columns,
    )).toContain('Binding relationship “placedAt” has invalid endpoints.');
  });

  const bridgeBinding = `
datasources: { db: { connection: production } }
relationshipBindings:
  placedAt:
    source: { class: Weld, datasource: db.tables.welds, keys: [weld_id, lot_id] }
    target: { class: Station, datasource: db.tables.stations, keys: [station_id] }
    bridge:
      datasource: db.tables.placements
      sourceJoinOn: [weld_id, lot_id]
      targetJoinOn: [station_id]
`;
  const bridgeColumns = async (_connection: string, table: string): Promise<ColumnLookup> => {
    const weld = [{ name: 'weld_id', type: 'bigint' }, { name: 'lot_id', type: 'integer' }];
    const station = [{ name: 'station_id', type: 'uuid' }];
    const byTable: Record<string, ColumnLookup> = {
      welds: { columns: weld },
      stations: { columns: station },
      placements: { columns: [...weld, ...station] },
    };
    return byTable[table] ?? { columns: [] };
  };

  it('accepts bridge segments with different key types and arities', async () => {
    expect(await collectBindingColumnIssues(bridgeBinding, relationshipOntology, bridgeColumns)).toEqual([]);
  });

  it('rejects a missing bridge even when endpoint types match and no props are configured', async () => {
    const sameKeyTypes = bridgeBinding
      .replace('keys: [weld_id, lot_id]', 'keys: [weld_id]')
      .replace('keys: [station_id]', 'keys: [weld_id]')
      .replace('db.tables.stations', 'db.tables.welds')
      .replace('db.tables.placements', 'db.tables.missing');
    expect(await collectBindingColumnIssues(sameKeyTypes, relationshipOntology, bridgeColumns))
      .toContain('Binding relationship “placedAt” bridge datasource “db.tables.missing” could not be resolved.');
  });

  it('identifies the side with incorrect bridge length, type, or column', async () => {
    const result = await collectBindingColumnIssues(
      bridgeBinding
        .replace('sourceJoinOn: [weld_id, lot_id]', 'sourceJoinOn: [weld_id]')
        .replace('targetJoinOn: [station_id]', 'targetJoinOn: [lot_id]'),
      relationshipOntology, bridgeColumns,
    );
    expect(result).toEqual([
      'Binding relationship “placedAt” has invalid source bridge join columns: db.tables.welds (weld_id, lot_id) ↔ db.tables.placements (weld_id).',
      'Binding relationship “placedAt” has invalid target bridge join columns: db.tables.stations (station_id) ↔ db.tables.placements (lot_id).',
    ]);
    expect(await collectBindingColumnIssues(
      bridgeBinding.replace('targetJoinOn: [station_id]', 'targetJoinOn: [unknown]'),
      relationshipOntology, bridgeColumns,
    )).toEqual([expect.stringContaining('invalid target bridge join columns')]);
  });
});

describe('value-map endpoint live columns (B36 mirror)', () => {
  const valueMapOntology = `
relationships:
  hasStatus: {from: Order, to: OrderStatus}
`;
  const valueMapBinding = `
datasources:
  db: {connection: production}
relationshipBindings:
  hasStatus:
    source:
      class: Order
      datasource: db.tables.orders
      keys: [rid]
      joinOn: [status]
    target:
      class: OrderStatus
      datasource: db.tables.statuses
      keys: [status]
      toValueMap:
        ok: Approved
`;
  const columns = async (_connection: string, table: string): Promise<ColumnLookup> => ({
    columns: table === 'orders'
      ? [{ name: 'rid', type: 'integer' }, { name: 'status', type: 'string' }]
      : [{ name: 'name', type: 'string' }, { name: 'label', type: 'string' }],
  });

  it('accepts a value-map target whose placeholder table lacks the mapped FK column', async () => {
    expect(await collectBindingColumnIssues(valueMapBinding, valueMapOntology, columns)).toEqual([]);
  });

  it('accepts a value-map target pointing at the source table itself', async () => {
    expect(await collectBindingColumnIssues(
      valueMapBinding.replace('db.tables.statuses', 'db.tables.orders'),
      valueMapOntology, columns,
    )).toEqual([]);
  });

  it('still rejects a source missing the FK column', async () => {
    const noFk = async (_connection: string, table: string): Promise<ColumnLookup> => ({
      columns: table === 'orders'
        ? [{ name: 'rid', type: 'integer' }]
        : [{ name: 'name', type: 'string' }],
    });
    expect(await collectBindingColumnIssues(valueMapBinding, valueMapOntology, noFk))
      .toContain('Binding relationship “hasStatus” has invalid join columns.');
  });

  it('accepts a symmetric source fromValueMap endpoint', async () => {
    const flipped = `
datasources:
  db: {connection: production}
relationshipBindings:
  hasStatus:
    source:
      class: Order
      datasource: db.tables.statuses
      keys: [status]
      fromValueMap:
        ok: Approved
    target:
      class: OrderStatus
      datasource: db.tables.orders
      keys: [rid]
      joinOn: [status]
`;
    expect(await collectBindingColumnIssues(flipped, valueMapOntology, columns)).toEqual([]);
  });

  it('treats an empty value map as absent', async () => {
    expect(await collectBindingColumnIssues(
      valueMapBinding.replace('      toValueMap:\n        ok: Approved\n', '      toValueMap: {}\n'),
      valueMapOntology, columns,
    )).toContain('Binding relationship “hasStatus” has invalid join columns.');
  });
});

describe('AOL v0.9 relationship property validation', () => {
  const ontologyWithProps = `
relationships:
  worksFor:
    from: Employee
    to: Organization
    properties:
      since: { type: date, required: true }
      role: { type: string }
`;
  const relationshipWithProps = `
datasources:
  hr: { connection: hr }
relationshipBindings:
  worksFor:
    source: { class: Employee, datasource: hr.tables.employees, keys: [id], joinOn: [organization_id] }
    target: { class: Organization, datasource: hr.tables.organizations, keys: [id] }
    props:
      datasource: hr.tables.employees
      mappings: { role: job_title }
`;
  const columns = async (_connection: string, table: string): Promise<ColumnLookup> => ({
    columns: table === 'employees'
      ? [{ name: 'id', type: 'integer' }, { name: 'organization_id', type: 'integer' }, { name: 'job_title', type: 'varchar' }]
      : [{ name: 'id', type: 'integer' }],
  });

  it('returns B31 as a warning rather than a save-blocking error', async () => {
    await expect(collectRelationshipPropertyIssues(
      relationshipWithProps,
      ontologyWithProps,
      columns,
    )).resolves.toContainEqual(expect.objectContaining({ code: 'B31', level: 'warning' }));
  });

  it('reports the B29/B30/B32/B33 rule codes with their v0.9 severities', async () => {
    const result = await collectRelationshipPropertyIssues(
      relationshipWithProps
        .replace('datasource: hr.tables.employees\n      mappings: { role: job_title }', 'datasource: hr.tables.other\n      mappings: { missing: absent, role: absent, since: id }'),
      ontologyWithProps,
      columns,
    );
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'B33', level: 'error' }),
      expect.objectContaining({ code: 'B29', level: 'error' }),
      expect.objectContaining({ code: 'B30', level: 'warning' }),
      expect.objectContaining({ code: 'B32', level: 'warning' }),
    ]));
  });
});
