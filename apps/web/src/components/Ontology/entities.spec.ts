import {
  buildEntityGroups,
  buildEntityHierarchy,
  countEntityGroups,
  filterEntityGroups,
} from './entities';
import { parseOntology } from './model';

const source = `ontology: example
classes:
  Asset:
    description: A physical asset
    properties:
      assetid: { type: string, required: true }
      created_at: { type: datetime }
  Station:
    subclassOf: Asset
    properties:
      station_of: { type: Asset }
      capacity: { type: integer }
relationships:
  hasStation:
    from: Asset
    to: Station
`;

describe('ontology entity sidebar model', () => {
  it('groups classes and their owned properties without creating datatype entries', () => {
    const groups = buildEntityGroups(parseOntology(source));

    expect(groups.classes.map((entry) => entry.label)).toEqual(['Asset', 'Station']);
    expect(groups.classes[0].target).toEqual({ kind: 'class', name: 'Asset' });
    expect(groups.properties.map((entry) => entry.label)).toEqual([
      'assetid',
      'capacity',
      'created_at',
      'station_of',
    ]);
    expect(groups.properties[0].detail).toBe('Asset');
    expect(groups.properties.map((entry) => entry.target)).toEqual([
      { kind: 'property', owner: 'Asset', name: 'assetid' },
      { kind: 'property', owner: 'Station', name: 'capacity' },
      { kind: 'property', owner: 'Asset', name: 'created_at' },
      { kind: 'property', owner: 'Station', name: 'station_of' },
    ]);
  });

  it('counts every section regardless of the active search', () => {
    const groups = buildEntityGroups(parseOntology(source));

    expect(countEntityGroups(groups)).toEqual({
      classes: 2,
      properties: 4,
      relationships: 1,
      functions: 0,
      metrics: 0,
      standards: 0,
      individuals: 0,
    });
  });

  it('flags external classes and sorts them last', () => {
    const groups = buildEntityGroups(
      parseOntology(`classes:
  Alpha:
    properties: {}
relationships:
  uses:
    from: Alpha
    to: Zulu
`),
    );

    expect(groups.classes.map((entry) => entry.label)).toEqual(['Alpha', 'Zulu']);
    expect(groups.classes[1].external).toBe(true);
  });

  it('filters classes and owned definitions by name, datatype, or owner', () => {
    const groups = buildEntityGroups(parseOntology(source));

    const byDatatype = filterEntityGroups(groups, 'integer');
    expect(byDatatype.properties.map((entry) => entry.label)).toEqual(['capacity']);
    expect(byDatatype.classes).toHaveLength(0);

    expect(filterEntityGroups(groups, 'asset.created').properties.map((e) => e.label)).toEqual([
      'created_at',
    ]);

    const byOwner = filterEntityGroups(groups, 'station');
    expect(byOwner.classes.map((entry) => entry.label)).toEqual(['Station']);
    expect(byOwner.properties.map((entry) => entry.label)).toEqual(['capacity', 'station_of']);

    expect(filterEntityGroups(groups, '   ')).toBe(groups);
  });

  it('groups top-level metrics and standards', () => {
    const groups = buildEntityGroups(
      parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
metrics:
  throughput:
    displayName: 产量
    description: 产量
    guidance: 汇总
    facts: [Line]
standards:
  grade:
    displayName: 等级
    description: 等级
    definition: 分档
`),
    );

    expect(groups.metrics.map((entry) => entry.target)).toEqual([
      { kind: 'metric', name: 'throughput' },
    ]);
    expect(groups.standards.map((entry) => entry.label)).toEqual(['等级']);
    expect(countEntityGroups(groups)).toEqual(
      expect.objectContaining({ metrics: 1, standards: 1 }),
    );
  });

  it('nests relationships under their source class and standards under metrics', () => {
    const model = parseOntology(`ontology: x
version: "1"
displayName: X
classes:
  Line:
    displayName: Line
  Station:
    displayName: Station
relationships:
  contains:
    from: Line
    to: Station
metrics:
  throughput:
    displayName: 产量
    judgedBy: [grade]
standards:
  grade:
    displayName: 等级
  orphan:
    displayName: 未关联
`);
    const groups = buildEntityGroups(model);
    const hierarchy = buildEntityHierarchy(model, groups, groups, false);

    expect(
      hierarchy.classBranches.find((branch) => branch.owner === 'Line')?.relationships.map(
        (entry) => entry.label,
      ),
    ).toEqual(['contains']);
    expect(
      hierarchy.classBranches.find((branch) => branch.owner === 'Station')?.relationships,
    ).toEqual([]);
    expect(hierarchy.metricBranches[0]?.standards.map((entry) => entry.label)).toEqual([
      '等级',
    ]);
    expect(hierarchy.unlinkedStandards.map((entry) => entry.label)).toEqual(['未关联']);
  });

  it('keeps the parent metric visible when searching for a nested standard', () => {
    const model = parseOntology(`classes: {}
metrics:
  throughput:
    judgedBy: [grade]
standards:
  grade:
    displayName: 等级
`);
    const groups = buildEntityGroups(model);
    const filtered = filterEntityGroups(groups, '等级');
    const hierarchy = buildEntityHierarchy(model, groups, filtered, true);

    expect(hierarchy.metricBranches).toHaveLength(1);
    expect(hierarchy.metricBranches[0]?.metricEntry.label).toBe('throughput');
    expect(hierarchy.metricBranches[0]?.standards.map((entry) => entry.label)).toEqual([
      '等级',
    ]);
  });

  it('exposes class and metric aliases and lets search match them', () => {
    const groups = buildEntityGroups(
      parseOntology(`classes:
  Employee:
    aliases: [Staff, 员工]
  Organization: {}
metrics:
  headcount:
    displayName: Headcount
    aliases: [HC]
    facts: [Employee]
`),
    );

    expect(groups.classes.find((entry) => entry.id === 'class:Employee')?.aliases).toEqual([
      'Staff',
      '员工',
    ]);
    expect(groups.metrics[0]?.aliases).toEqual(['HC']);

    expect(filterEntityGroups(groups, 'staff').classes.map((entry) => entry.label)).toEqual([
      'Employee',
    ]);
    expect(filterEntityGroups(groups, '员工').classes).toHaveLength(1);
    expect(filterEntityGroups(groups, 'hc').metrics).toHaveLength(1);
    expect(filterEntityGroups(groups, 'nomatch').classes).toHaveLength(0);
  });

  it('returns empty groups for invalid YAML', () => {
    const groups = buildEntityGroups(parseOntology('classes: ['));

    expect(countEntityGroups(groups)).toEqual({
      classes: 0,
      properties: 0,
      relationships: 0,
      functions: 0,
      metrics: 0,
      standards: 0,
      individuals: 0,
    });
    expect(filterEntityGroups(groups, 'asset').classes).toHaveLength(0);
  });

  it('groups named individuals and counts them', () => {
    const groups = buildEntityGroups(
      parseOntology(`classes:
  OrderStatus:
    displayName: Order status
individuals:
  Pending:
    type: OrderStatus
    displayName: 待处理
    aliases: [Wait]
`),
    );

    expect(groups.individuals.map((entry) => entry.target)).toEqual([
      { kind: 'individual', name: 'Pending' },
    ]);
    expect(groups.individuals[0]?.label).toBe('待处理');
    expect(groups.individuals[0]?.aliases).toEqual(['Wait']);
    expect(groups.individuals[0]?.detail).toBe('OrderStatus');
    expect(countEntityGroups(groups)).toEqual(
      expect.objectContaining({ individuals: 1 }),
    );
  });

  it('lets search match individual name, displayName, and aliases', () => {
    const groups = buildEntityGroups(
      parseOntology(`classes:
  OrderStatus: {}
individuals:
  Pending:
    type: OrderStatus
    displayName: 待处理
    aliases: [Wait, 等待]
`),
    );

    expect(filterEntityGroups(groups, 'pending').individuals).toHaveLength(1);
    expect(filterEntityGroups(groups, '待处理').individuals).toHaveLength(1);
    expect(filterEntityGroups(groups, 'wait').individuals).toHaveLength(1);
    expect(filterEntityGroups(groups, '等待').individuals).toHaveLength(1);
    expect(filterEntityGroups(groups, 'nomatch').individuals).toHaveLength(0);
  });

  it('nests individuals under their type class and keeps missing types visible', () => {
    const model = parseOntology(`classes:
  OrderStatus:
    displayName: Order status
  Line:
    displayName: Line
individuals:
  Pending:
    type: OrderStatus
    displayName: 待处理
  Ghost:
    type: MissingClass
    displayName: 幽灵
`);
    const groups = buildEntityGroups(model);
    const hierarchy = buildEntityHierarchy(model, groups, groups, false);

    expect(
      hierarchy.classBranches.find((branch) => branch.owner === 'OrderStatus')?.individuals.map(
        (entry) => entry.label,
      ),
    ).toEqual(['待处理']);
    expect(
      hierarchy.classBranches.find((branch) => branch.owner === 'Line')?.individuals,
    ).toEqual([]);
    expect(hierarchy.unlinkedIndividuals.map((entry) => entry.label)).toEqual(['幽灵']);
  });

  it('keeps the parent class visible when searching for a nested individual', () => {
    const model = parseOntology(`classes:
  OrderStatus:
    displayName: Order status
individuals:
  Pending:
    type: OrderStatus
    displayName: 待处理
`);
    const groups = buildEntityGroups(model);
    const filtered = filterEntityGroups(groups, '待处理');
    const hierarchy = buildEntityHierarchy(model, groups, filtered, true);

    expect(hierarchy.classBranches).toHaveLength(1);
    expect(hierarchy.classBranches[0]?.owner).toBe('OrderStatus');
    expect(hierarchy.classBranches[0]?.individuals.map((entry) => entry.label)).toEqual([
      '待处理',
    ]);
  });
});
