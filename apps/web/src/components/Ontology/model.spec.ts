import { isMap } from 'yaml';
import {
  addOntologyClass,
  addOntologyClassNamed,
  addOntologyDataProperty,
  addOntologyDataProperties,
  addOntologyFunction,
  addOntologyIndividual,
  addOntologyLabelToClasses,
  addOntologyMetric,
  addOntologyRelationship,
  addOntologyStandard,
  deleteOntologyDataProperty,
  deleteOntologyClass,
  deleteOntologyIndividual,
  deleteOntologyRelationship,
  formatOntologyYaml,
  parseEditableDocument,
  parseOntology,
  readMetricReferences,
  setMetricReferences,
  bumpOntologyPatchVersion,
  maxOntologyVersion,
  nextPublishVersion,
  setOntologyStandardMetrics,
  setOntologyVersion,
  updateOntologyClass,
  updateOntologyDataProperty,
  updateOntologyFunction,
  updateOntologyIndividual,
  updateOntologyMetadata,
  updateOntologyMetric,
  updateOntologyRelationship,
  updateOntologyStandard,
  validateOntology,
} from './model';

const source = `# ontology comment
ontology: example
classes:
  Agent:
    abstract: true
    properties:
      name: { type: string }
  Person:
    subclassOf: Agent
    description: A person
relationships:
  worksFor:
    from: Person
    to: Organization
    cardinality: many-to-one
  knows:
    pairs:
      - { from: Person, to: Agent }
      - { from: Agent, to: Person }
`;

describe('ontology graph model', () => {
  it('parses classes, inheritance, relationships, and external references', () => {
    const model = parseOntology(source);

    expect(model.error).toBeNull();
    expect(model.classes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Agent', abstract: true, propertyCount: 1 }),
        expect.objectContaining({ name: 'Person', external: false }),
        expect.objectContaining({ name: 'Organization', external: true }),
      ]),
    );
    expect(model.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'inheritance', from: 'Person', to: 'Agent' }),
        expect.objectContaining({ name: 'worksFor', cardinality: 'many-to-one' }),
        expect.objectContaining({ name: 'knows', from: 'Agent', to: 'Person' }),
      ]),
    );
    expect(model.properties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          owner: 'Agent',
          name: 'name',
          datatype: 'string',
          required: false,
        }),
      ]),
    );
  });

  it('renames a class and updates references without dropping comments', () => {
    const updated = updateOntologyClass(source, 'Person', {
      name: 'Employee',
      displayName: 'Employee',
      description: 'An employee',
      abstract: false,
      instantiable: true,
    }).source;
    const model = parseOntology(updated);

    expect(updated).toContain('# ontology comment');
    expect(model.classes.some((item) => item.name === 'Person')).toBe(false);
    expect(model.classes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Employee' })]),
    );
    expect(model.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: 'Employee', to: 'Agent' }),
        expect.objectContaining({ name: 'worksFor', from: 'Employee' }),
      ]),
    );
  });

  it('rejects a digit-leading or reserved class name when the draft is edited', () => {
    const rename = {
      displayName: 'First',
      description: '',
      abstract: false,
      instantiable: true,
    };

    expect(() => addOntologyClassNamed(source, '1stClass')).toThrow(
      'Class name “1stClass” is not a valid term name.',
    );
    expect(() => updateOntologyClass(source, 'Person', { ...rename, name: '1stClass' })).toThrow(
      'Class name “1stClass” is not a valid term name.',
    );
    expect(() => addOntologyClassNamed(source, 'string')).toThrow(
      'Class name “string” is not a valid term name.',
    );
    expect(parseOntology(addOntologyClassNamed(source, '_Hidden').source).classes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: '_Hidden' })]),
    );
    expect(parseOntology(addOntologyClassNamed(source, 'Line-1').source).classes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Line-1' })]),
    );
  });

  it('rejects digit-leading property, relationship, function, metric, and standard names', () => {
    const named = `ontology: demo
version: "1"
displayName: Demo
classes:
  Person:
    displayName: Person
    properties:
      name: { type: string }
    functions:
      greet:
        displayName: Greet
        description: Hello
        definition: greet()
  Organization:
    displayName: Organization
relationships:
  worksFor:
    displayName: Works for
    from: Person
    to: Organization
metrics:
  headcount:
    displayName: Headcount
    description: Headcount
    guidance: Count people
    facts: [Person]
standards:
  grade:
    displayName: Grade
    description: Grade
    definition: Pass
`;

    expect(() =>
      updateOntologyDataProperty(named, 'Person', 'name', {
        name: '1st',
        datatype: 'string',
        values: [],
        description: '',
        required: false,
      }),
    ).toThrow('Property name “1st” is not a valid term name.');
    expect(() =>
      updateOntologyRelationship(named, 'worksFor', {
        name: '1rel',
        displayName: 'Works for',
        from: 'Person',
        to: 'Organization',
        description: '',
        cardinality: 'many-to-one',
      }),
    ).toThrow('Relationship name “1rel” is not a valid term name.');
    expect(() =>
      updateOntologyFunction(named, 'Person', 'greet', {
        name: '1fn',
        displayName: 'Greet',
        description: 'Hello',
        definition: 'greet()',
      }),
    ).toThrow('Function name “1fn” is not a valid term name.');
    expect(() =>
      updateOntologyMetric(named, 'headcount', {
        name: '1metric',
        displayName: 'Headcount',
        description: 'Headcount',
        guidance: 'Count people',
      }),
    ).toThrow('Metric name “1metric” is not a valid term name.');
    expect(() =>
      updateOntologyStandard(named, 'grade', {
        name: '1standard',
        displayName: 'Grade',
        description: 'Grade',
        definition: 'Pass',
      }),
    ).toThrow('Standard name “1standard” is not a valid term name.');
    expect(() =>
      updateOntologyMetadata(named, {
        ontology: '1mod',
        version: '1',
        displayName: 'Demo',
        description: '',
      }),
    ).toThrow('ontology “1mod” is not a valid module name.');
  });

  it('reports digit-leading draft names with the same term-name rule used on save', () => {
    const issues = validateOntology(`ontology: "1mod"
version: "1"
displayName: Demo
classes:
  "1stClass":
    displayName: First
    properties:
      "2nd": { type: string }
relationships:
  "3rd":
    displayName: Third
    from: "1stClass"
    to: "1stClass"
`);

    expect(issues).toEqual(
      expect.arrayContaining([
        'ontology “1mod” is not a valid module name.',
        'Class name “1stClass” is not a valid term name.',
        'Property name “1stClass.2nd” is not a valid term name.',
        'Relationship name “3rd” is not a valid term name.',
      ]),
    );
  });

  it('reports an individual whose name collides with a class or is not a term name', () => {
    const collision = validateOntology(`ontology: demo
version: "1"
displayName: Demo
classes:
  Pending:
    displayName: Pending
individuals:
  Pending:
    type: Pending
`);
    expect(collision.some((issue) => issue.includes('Pending'))).toBe(true);

    const invalid = validateOntology(`ontology: demo
version: "1"
displayName: Demo
classes:
  OrderStatus:
    displayName: Order status
individuals:
  "1Pending":
    type: OrderStatus
`);
    expect(invalid).toEqual(
      expect.arrayContaining(['Individual name “1Pending” is not a valid term name.']),
    );
  });

  it('adds classes and relationships and edits relationship metadata', () => {
    const withClass = addOntologyClass(source);
    const withRelationship = addOntologyRelationship(withClass.source, withClass.name, 'Agent');
    const updated = updateOntologyRelationship(withRelationship.source, withRelationship.name, {
      name: 'extendsAgent',
      displayName: 'Extends agent',
      from: withClass.name,
      to: 'Agent',
      description: 'Extension link',
      cardinality: 'many-to-one',
    });
    const model = parseOntology(updated.source);

    expect(model.classes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'NewClass' })]),
    );
    expect(model.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'extendsAgent',
          from: 'NewClass',
          to: 'Agent',
          cardinality: 'many-to-one',
        }),
      ]),
    );
  });

  it.each(['', 'relationships:\n', 'relationships: []\n', 'relationships: {}\n'])(
    'adds the first relationship with an empty or missing relationships section (%j)',
    (section) => {
      const original = `ontology: example\nclasses: { Person: {}, Agent: {} }\n${section}`;
      const first = addOntologyRelationship(original, 'Person', 'Agent');
      const second = addOntologyRelationship(first.source, 'Agent', 'Person');
      expect(parseOntology(second.source).relationships).toEqual([
        expect.objectContaining({ name: 'relatedTo', from: 'Person', to: 'Agent' }),
        expect.objectContaining({ name: 'relatedTo2', from: 'Agent', to: 'Person' }),
      ]);
    },
  );

  it('reports a non-empty relationships list instead of discarding its entries', () => {
    const original = 'relationships:\n  - from: Person\n    to: Agent\n';
    expect(() => addOntologyRelationship(original, 'Person', 'Agent'))
      .toThrow('The relationships section must map relationship names to definitions.');
  });

  it('removes only connected pairs when deleting a class', () => {
    const updated = deleteOntologyClass(source, 'Person');
    const model = parseOntology(updated);

    expect(model.classes.some((item) => item.name === 'Person')).toBe(false);
    expect(model.relationships.some((item) => item.name === 'worksFor')).toBe(false);
    expect(model.relationships.some((item) => item.name === 'knows')).toBe(false);
  });

  it('deletes a selected inheritance without deleting either class', () => {
    const model = parseOntology(source);
    const inheritance = model.relationships.find((item) => item.kind === 'inheritance');
    expect(inheritance).toBeDefined();

    const updated = deleteOntologyRelationship(source, inheritance!);
    const updatedModel = parseOntology(updated);

    expect(updatedModel.classes.some((item) => item.name === 'Person')).toBe(true);
    expect(updatedModel.relationships.some((item) => item.kind === 'inheritance')).toBe(false);
  });

  it('reports invalid YAML instead of producing a partial graph', () => {
    expect(parseOntology('classes:\n  Person: [').error).toBeTruthy();
  });

  it('parses array item datatypes for semantic property links', () => {
    const model = parseOntology(
      `classes:\n  Person:\n    properties:\n      aliases: { type: array, items: { type: string }, required: true }\n`,
    );

    expect(model.properties).toEqual([
      expect.objectContaining({
        owner: 'Person',
        name: 'aliases',
        datatype: 'array<string>',
        required: true,
      }),
    ]);
  });

  it('edits and deletes data properties without dropping surrounding class data', () => {
    const updated = updateOntologyDataProperty(source, 'Agent', 'name', {
      name: 'aliases',
      datatype: 'array<string>',
      values: [],
      description: 'Known aliases',
      required: true,
    }).source;
    const updatedModel = parseOntology(updated);

    expect(updated).toContain('# ontology comment');
    expect(updatedModel.properties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          owner: 'Agent',
          name: 'aliases',
          datatype: 'array<string>',
          description: 'Known aliases',
          required: true,
        }),
      ]),
    );

    const deleted = deleteOntologyDataProperty(updated, 'Agent', 'aliases');
    expect(parseOntology(deleted).properties).toHaveLength(0);
    expect(parseOntology(deleted).classes.some((item) => item.name === 'Agent')).toBe(true);
  });

  it('renames individual property keys when a class property is renamed', () => {
    const withIndividuals = `ontology: example
classes:
  Agent:
    properties:
      score: { type: number }
  Person:
    properties:
      score: { type: number }
individuals:
  Alice:
    type: Person
    properties:
      score: 9
  Bob:
    type: Agent
    properties:
      score: 4.5
`;
    const updated = updateOntologyDataProperty(withIndividuals, 'Agent', 'score', {
      name: 'rating',
      datatype: 'number',
      values: [],
      description: '',
      required: false,
    }).source;
    const model = parseOntology(updated);

    expect(model.individuals.find((item) => item.name === 'Bob')?.properties).toEqual({
      rating: 4.5,
    });
    expect(model.individuals.find((item) => item.name === 'Alice')?.properties).toEqual({
      score: 9,
    });
  });

  it('keeps the old individual key when the rename target already exists there', () => {
    const withIndividuals = `ontology: example
classes:
  Agent:
    properties:
      score: { type: number }
individuals:
  Bob:
    type: Agent
    properties:
      score: 4.5
      rating: 7
`;
    const updated = updateOntologyDataProperty(withIndividuals, 'Agent', 'score', {
      name: 'rating',
      datatype: 'number',
      values: [],
      description: '',
      required: false,
    }).source;

    expect(parseOntology(updated).individuals[0]?.properties).toEqual({ score: 4.5, rating: 7 });
  });

  it('parses the current AOL metadata, display fields, functions, metrics, standards, and enums', () => {
    const aolSource = `ontology: production-line
version: "1.0"
displayName: 生产线本体
description: 制造领域
classes:
  Line:
    displayName: 生产线
    instantiable: false
    properties:
      status:
        type: enum
        values: [running, stopped]
        required: true
    functions:
      start:
        displayName: 启动
        definition: 启动生产线
  Station:
    displayName: 工位
relationships:
  contains:
    displayName: 包含
    from: Line
    to: Station
    cardinality: one-to-many
metrics:
  efficiency:
    displayName: 效率
    description: 产出除以计划产出
    guidance: 产出除以计划产出
    facts: [Line]
    dimensions: [Station]
    judgedBy: [target]
standards:
  target:
    displayName: 目标效率
    description: 效率门槛
    definition: 效率不低于 95%
`;
    const model = parseOntology(aolSource);

    expect(model.metadata).toEqual({
      ontology: 'production-line',
      version: '1.0',
      displayName: '生产线本体',
      description: '制造领域',
    });
    expect(model.classes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Line',
          displayName: '生产线',
          instantiable: false,
          functionCount: 1,
        }),
      ]),
    );
    expect(model.properties[0]).toEqual(
      expect.objectContaining({ datatype: 'enum', values: ['running', 'stopped'] }),
    );
    expect(model.functions[0]).toEqual(
      expect.objectContaining({ owner: 'Line', name: 'start', displayName: '启动' }),
    );
    expect(model.metrics[0]).toEqual(
      expect.objectContaining({ name: 'efficiency', facts: ['Line'], judgedBy: ['target'] }),
    );
    expect(model.standards[0]).toEqual(
      expect.objectContaining({ name: 'target', displayName: '目标效率' }),
    );
    expect(model.relationships).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'contains', displayName: '包含' })]),
    );
    expect(validateOntology(aolSource)).toEqual([]);
  });

  it('reads AOL v0.9 aliases and relationship edge properties', () => {
    const model = parseOntology(`
ontology: workforce
version: 0.9.0
displayName: Workforce
classes:
  Employee:
    displayName: Employee
    aliases: [Staff, Worker]
  Organization:
    displayName: Organization
relationships:
  worksFor:
    from: Employee
    to: Organization
    properties:
      since: { type: date, required: true }
metrics:
  headcount:
    displayName: Headcount
    aliases: [HC]
    facts: [Employee]
`);

    expect(model.classes.find((item) => item.name === 'Employee')?.aliases).toEqual(['Staff', 'Worker']);
    expect(model.metrics[0]?.aliases).toEqual(['HC']);
    expect(model.relationships[0]?.properties).toEqual([
      { name: 'since', datatype: 'date', description: '', required: true },
    ]);
  });

  it('writes, preserves and removes class and metric aliases', () => {
    const base = `ontology: workforce
version: 0.9.0
displayName: Workforce
classes:
  Employee:
    displayName: Employee
    aliases: [Staff]
metrics:
  headcount:
    displayName: Headcount
    description: Headcount
    guidance: Count employees
    facts: [Employee]
`;
    const classUpdate = { name: 'Employee', displayName: 'Employee', description: '', abstract: false, instantiable: true };
    const metricUpdate = { name: 'headcount', displayName: 'Headcount', description: 'Headcount', guidance: 'Count employees' };

    // Omitting aliases leaves them untouched.
    const untouched = updateOntologyMetric(
      updateOntologyClass(base, 'Employee', classUpdate).source,
      'headcount',
      metricUpdate,
    ).source;
    expect(parseOntology(untouched).classes[0]?.aliases).toEqual(['Staff']);

    // Blanks and duplicates are dropped; the list is written as a flow sequence.
    const edited = updateOntologyMetric(
      updateOntologyClass(base, 'Employee', {
        ...classUpdate,
        aliases: [' Staff ', 'Worker', 'Staff', ''],
      }).source,
      'headcount',
      { ...metricUpdate, aliases: ['HC'] },
    ).source;
    const model = parseOntology(edited);
    expect(model.classes[0]?.aliases).toEqual(['Staff', 'Worker']);
    expect(model.metrics[0]?.aliases).toEqual(['HC']);
    expect(edited).toContain('aliases: [ Staff, Worker ]');
    expect(validateOntology(edited)).toEqual([]);

    // An empty list removes the key because AOL rejects `aliases: []`.
    const cleared = updateOntologyClass(edited, 'Employee', { ...classUpdate, aliases: [] }).source;
    expect(cleared).not.toContain('aliases: []');
    expect(parseOntology(cleared).classes[0]?.aliases).toEqual([]);
    expect(validateOntology(cleared)).toEqual([]);
  });

  it('reads and writes labels across all four labelable term kinds', () => {
    const base = `ontology: workforce
version: 0.9.0
displayName: Workforce
classes:
  Employee:
    displayName: Employee
    labels: [Staff]
relationships:
  worksAt:
    displayName: Works at
    from: Employee
    to: Store
    labels: [Staff]
metrics:
  headcount:
    displayName: Headcount
    description: Headcount
    guidance: Count employees
    facts: [Employee]
    labels: [Reporting]
standards:
  accuracy:
    displayName: Accuracy
    description: Accurate
    definition: Accuracy matters
    labels: [Reporting]
`;

    const model = parseOntology(base);
    expect(model.classes[0]?.labels).toEqual(['Staff']);
    expect(model.relationships[0]?.labels).toEqual(['Staff']);
    expect(model.metrics[0]?.labels).toEqual(['Reporting']);
    expect(model.standards[0]?.labels).toEqual(['Reporting']);

    // Blanks and duplicates are dropped; written as a flow sequence.
    const edited = updateOntologyClass(base, 'Employee', {
      name: 'Employee',
      displayName: 'Employee',
      description: '',
      abstract: false,
      instantiable: true,
      labels: [' Staff ', 'Staff', ''],
    }).source;
    expect(parseOntology(edited).classes[0]?.labels).toEqual(['Staff']);
    expect(edited).toContain('labels: [ Staff ]');

    // An empty list removes the key because AOL rejects `labels: []`.
    const cleared = updateOntologyClass(edited, 'Employee', {
      name: 'Employee',
      displayName: 'Employee',
      description: '',
      abstract: false,
      instantiable: true,
      labels: [],
    }).source;
    expect(cleared).not.toContain('labels: []');
    expect(parseOntology(cleared).classes[0]?.labels).toEqual([]);
  });

  it('tolerates a hand-written illegal labels: [] without crashing', () => {
    const source = `ontology: workforce
version: 0.9.0
displayName: Workforce
classes:
  Employee:
    displayName: Employee
    labels: []
`;
    const model = parseOntology(source);
    expect(model.error).toBeNull();
    expect(model.classes[0]?.labels).toEqual([]);
  });

  it('creates a named class with aliases, and omits the key when there are none', () => {
    const base = 'ontology: workforce\nversion: 0.9.0\nclasses:\n  Org: {}\n';
    const withAliases = addOntologyClassNamed(base, 'Employee', {
      displayName: 'Employee',
      aliases: ['Staff', ' Staff ', '员工'],
    }).source;
    expect(parseOntology(withAliases).classes.find((item) => item.name === 'Employee')?.aliases)
      .toEqual(['Staff', '员工']);

    const without = addOntologyClassNamed(base, 'Employee', { aliases: [] }).source;
    expect(without).not.toContain('aliases');
  });

  it('adds AOL class children without dropping neighboring definitions', () => {
    const base = `ontology: factory
version: "1"
displayName: Factory
classes:
  Asset:
    displayName: Asset
`;
    const withProperty = addOntologyDataProperty(base, 'Asset');
    const withFunction = addOntologyFunction(withProperty.source, 'Asset');
    const withMetric = addOntologyMetric(withFunction.source, { fact: 'Asset' });
    const withStandard = addOntologyStandard(withMetric.source, {
      judgedByMetric: withMetric.name,
    });
    const model = parseOntology(withStandard.source);

    expect(model.properties).toHaveLength(1);
    expect(model.functions).toHaveLength(1);
    expect(model.metrics).toHaveLength(1);
    expect(model.metrics[0].facts).toEqual(['Asset']);
    expect(model.standards).toHaveLength(1);
    expect(model.metrics[0].judgedBy).toEqual([model.standards[0].name]);
    expect(model.classes[0]).toEqual(
      expect.objectContaining({ propertyCount: 1, functionCount: 1 }),
    );
  });

  it('keeps a blank displayName from ever reaching the YAML', () => {
    const base = `ontology: factory
version: "1"
displayName: Factory
classes:
  Asset:
    displayName: Asset
`;
    // description/definition/guidance are plain strings the schema always lists,
    // so a blank stub keeps them blank. displayName is minLength 1, so a blank
    // edit is a no-op that preserves the existing value instead of writing the
    // `""`/missing shapes the schema rejects.
    const functionPath = ['classes', 'Asset', 'functions', 'test'];
    const createdFunction = addOntologyFunction(base, 'Asset');
    const blankFunction = updateOntologyFunction(
      createdFunction.source,
      'Asset',
      createdFunction.name,
      { name: 'test', displayName: '', description: '', definition: '' },
    ).source;
    const blankDoc = parseEditableDocument(blankFunction);
    expect(blankDoc.getIn([...functionPath, 'displayName'])).toBe('New function');
    expect(blankDoc.getIn([...functionPath, 'description'])).toBe('');
    expect(blankDoc.getIn([...functionPath, 'definition'])).toBe('');
    expect(validateOntology(blankFunction)).toEqual([]);

    // A non-blank edit writes through; a later blank edit keeps that value.
    const namedFunction = updateOntologyFunction(blankFunction, 'Asset', 'test', {
      name: 'test', displayName: 'Test', description: '', definition: '',
    }).source;
    const clearedFunction = updateOntologyFunction(namedFunction, 'Asset', 'test', {
      name: 'test', displayName: '   ', description: '', definition: '',
    }).source;
    expect(parseEditableDocument(clearedFunction).getIn([...functionPath, 'displayName']))
      .toBe('Test');

    const createdMetric = addOntologyMetric(clearedFunction, { fact: 'Asset' });
    const blankMetric = updateOntologyMetric(createdMetric.source, createdMetric.name, {
      name: 'throughput',
      displayName: '',
      description: '',
      guidance: '',
    }).source;
    const metricDoc = parseEditableDocument(blankMetric);
    expect(metricDoc.getIn(['metrics', 'throughput', 'displayName'])).toBe('New metric');
    expect(metricDoc.getIn(['metrics', 'throughput', 'guidance'])).toBe('');

    const createdStandard = addOntologyStandard(blankMetric, {});
    const blankStandard = updateOntologyStandard(createdStandard.source, createdStandard.name, {
      name: 'sla',
      displayName: '',
      description: '',
      definition: '',
    }).source;
    const standardDoc = parseEditableDocument(blankStandard);
    expect(standardDoc.getIn(['standards', 'sla', 'displayName'])).toBe('New standard');
    expect(standardDoc.getIn(['standards', 'sla', 'definition'])).toBe('');
  });

  it('adds several named properties to an existing property map', () => {
    const base = `ontology: factory
version: "1"
displayName: Factory
classes:
  Asset:
    properties:
      code: { type: string }
`;
    const result = addOntologyDataProperties(base, 'Asset', [
      { name: 'id', datatype: 'integer', required: true },
      { name: 'createdAt', datatype: 'datetime' },
    ]);

    expect(result.added).toEqual(['id', 'createdAt']);
    expect(parseOntology(result.source).properties).toEqual(expect.arrayContaining([
      expect.objectContaining({ owner: 'Asset', name: 'id', datatype: 'integer', required: true }),
      expect.objectContaining({ owner: 'Asset', name: 'createdAt', datatype: 'datetime' }),
    ]));
  });

  it('reports dangling endpoints and enum properties without values', () => {
    const issues = validateOntology(`ontology: invalid
version: "1"
displayName: Invalid
classes:
  Asset:
    displayName: Asset
    properties:
      state: { type: enum }
relationships:
  missing:
    from: Asset
    to: Missing
`);

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining('referenced but not defined'),
        expect.stringContaining('needs values'),
        expect.stringContaining('undefined endpoint'),
      ]),
    );
  });

  it('accepts float and double to match the backend primitive catalog', () => {
    const issues = validateOntology(`ontology: demo
version: "1"
displayName: Demo
classes:
  Sensor:
    displayName: Sensor
    properties:
      reading: { type: float }
      precision: { type: double }
`);
    expect(issues).toEqual([]);
  });

  it('formats property maps as readable blocks after edits', () => {
    const blockSource = `ontology: demo
version: "1"
displayName: Demo
classes:
  Plant:
    displayName: 生产车间
    description: 生产车间
    properties:
      plantid:
        type: string
        required: true
      name:
        type: string
`;
    const formatted = formatOntologyYaml(blockSource);
    expect(formatted).toContain('plantid:\n        type: string\n        required: true');
    expect(formatted).toContain('name:\n        type: string');
    expect(formatted).toContain('displayName: 生产车间');

    const added = addOntologyDataProperty(blockSource, 'Plant');
    expect(added.source).toMatch(/\w+:\n\s+type: string/);

    const updated = updateOntologyDataProperty(blockSource, 'Plant', 'name', {
      name: 'name',
      datatype: 'string',
      description: '',
      values: [],
      required: true,
    });
    expect(updated.source).toContain('name:\n        type: string\n        required: true');
  });

  it('writes a standard back through each metric judgedBy list', () => {
    const base = `ontology: factory
version: "1"
displayName: Factory
classes:
  Line:
    displayName: 生产线
metrics:
  efficiency:
    displayName: 效率
    description: 产出除以计划产出
    guidance: 产出除以计划产出
    facts: [Line]
    judgedBy: [sla]
  quality:
    displayName: 质量
    description: 不良率
    guidance: 不良率
    facts: [Line]
    judgedBy: [sla, target]
standards:
  sla:
    displayName: SLA
    description: 服务等级
    definition: 响应时间不高于 2 小时
  target:
    displayName: 目标
    description: 目标值
    definition: 达到目标值
`;
    const added = setOntologyStandardMetrics(base, 'target', ['efficiency', 'quality']);
    const addedModel = parseOntology(added);
    expect(addedModel.metrics.find((item) => item.name === 'efficiency')?.judgedBy).toEqual([
      'sla',
      'target',
    ]);
    // Already judged by target: nothing is duplicated on re-apply.
    expect(
      parseOntology(setOntologyStandardMetrics(added, 'target', ['efficiency', 'quality']))
        .metrics.find((item) => item.name === 'quality')?.judgedBy,
    ).toEqual(['sla', 'target']);

    const dropped = setOntologyStandardMetrics(base, 'sla', ['efficiency']);
    const droppedModel = parseOntology(dropped);
    expect(droppedModel.metrics.find((item) => item.name === 'efficiency')?.judgedBy).toEqual([
      'sla',
    ]);
    expect(droppedModel.metrics.find((item) => item.name === 'quality')?.judgedBy).toEqual([
      'target',
    ]);
    expect(validateOntology(dropped)).toEqual([]);
  });

  it('parses named individuals and falls displayName back to the individual name', () => {
    const model = parseOntology(`ontology: statuses
version: "1"
displayName: Statuses
classes:
  OrderStatus:
    displayName: Order status
individuals:
  Pending:
    type: OrderStatus
    aliases: [Wait]
    labels: [ops]
    properties:
      code: pending
      meta:
        rank: 1
        tags: [open, wait]
  Shipped:
    type: OrderStatus
    displayName: Shipped
    description: Left the warehouse
`);

    expect(model.error).toBeNull();
    expect(model.individuals).toEqual([
      {
        id: 'individual:Pending',
        name: 'Pending',
        displayName: 'Pending',
        typeRef: 'OrderStatus',
        description: '',
        aliases: ['Wait'],
        labels: ['ops'],
        properties: { code: 'pending', meta: { rank: 1, tags: ['open', 'wait'] } },
      },
      {
        id: 'individual:Shipped',
        name: 'Shipped',
        displayName: 'Shipped',
        typeRef: 'OrderStatus',
        description: 'Left the warehouse',
        aliases: [],
        labels: [],
        properties: {},
      },
    ]);
  });

  it('adds, updates, renames, and deletes individuals in YAML', () => {
    const base = `ontology: statuses
version: "1"
displayName: Statuses
classes:
  OrderStatus:
    displayName: Order status
`;
    const created = addOntologyIndividual(base, 'OrderStatus');
    expect(created.name).toBe('newIndividual');
    expect(parseOntology(created.source).individuals).toEqual([
      expect.objectContaining({
        name: 'newIndividual',
        typeRef: 'OrderStatus',
        displayName: 'newIndividual',
        aliases: [],
        labels: [],
        properties: {},
      }),
    ]);
    expect(created.source).toContain('type: OrderStatus');

    const updated = updateOntologyIndividual(created.source, created.name, {
      name: 'Pending',
      displayName: 'Pending',
      typeRef: 'OrderStatus',
      description: 'Waiting to ship',
      aliases: [' Wait ', 'Wait', ''],
      labels: [' ops ', 'ops'],
      properties: { code: 'pending', meta: { rank: 1, tags: ['open'] } },
    });
    expect(updated.name).toBe('Pending');
    const model = parseOntology(updated.source);
    expect(model.individuals).toEqual([
      {
        id: 'individual:Pending',
        name: 'Pending',
        displayName: 'Pending',
        typeRef: 'OrderStatus',
        description: 'Waiting to ship',
        aliases: ['Wait'],
        labels: ['ops'],
        properties: { code: 'pending', meta: { rank: 1, tags: ['open'] } },
      },
    ]);
    expect(updated.source).toContain('type: OrderStatus');
    expect(updated.source).toContain('aliases:');
    expect(updated.source).toContain('labels:');
    expect(updated.source).toContain('code: pending');

    const deleted = deleteOntologyIndividual(updated.source, 'Pending');
    expect(parseOntology(deleted).individuals).toEqual([]);
    expect(deleted).not.toContain('Pending:');
  });

  it('rejects an individual name already used by a class, relationship, metric, or standard', () => {
    const named = `ontology: demo
version: "1"
displayName: Demo
classes:
  Person:
    displayName: Person
  Organization:
    displayName: Organization
relationships:
  worksFor:
    displayName: Works for
    from: Person
    to: Organization
metrics:
  headcount:
    displayName: Headcount
    description: Headcount
    guidance: Count people
    facts: [Person]
standards:
  grade:
    displayName: Grade
    description: Grade
    definition: Pass
individuals:
  Pending:
    type: Person
`;
    const update = {
      displayName: 'Pending',
      typeRef: 'Person',
      description: '',
      aliases: [],
      labels: [],
      properties: {},
    };

    expect(() => updateOntologyIndividual(named, 'Pending', { ...update, name: 'Person' })).toThrow(
      'Name “Person” is already used in classes.',
    );
    expect(() => updateOntologyIndividual(named, 'Pending', { ...update, name: 'worksFor' })).toThrow(
      'Name “worksFor” is already used in relationships.',
    );
    expect(() => updateOntologyIndividual(named, 'Pending', { ...update, name: 'headcount' })).toThrow(
      'Name “headcount” is already used in metrics.',
    );
    expect(() => updateOntologyIndividual(named, 'Pending', { ...update, name: 'grade' })).toThrow(
      'Name “grade” is already used in standards.',
    );
  });

  it('parses metric timeDimensions', () => {
    const model = parseOntology(
      'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n',
    );
    expect(model.metrics[0].timeDimensions).toEqual(['Order.orderDate']);
  });

  it('renames timeDimensions property references on property rename', () => {
    const source = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n';
    const result = updateOntologyDataProperty(source, 'Order', 'orderDate', {
      name: 'paidAt',
      datatype: 'date',
      description: '',
      required: false,
      values: [],
    });
    expect(result.source).toContain('Order.paidAt');
    expect(result.source).not.toContain('Order.orderDate');
  });

  it('drops timeDimensions property references on property delete', () => {
    const source = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\n      note: { type: string }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n';
    const deleted = deleteOntologyDataProperty(source, 'Order', 'orderDate');
    expect(parseOntology(deleted).metrics[0].timeDimensions).toEqual([]);
  });

  it('rewrites timeDimensions class prefixes on class rename', () => {
    const source = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n';
    const renamed = updateOntologyClass(source, 'Order', {
      name: 'Purchase',
      displayName: 'Order',
      description: '',
      abstract: false,
      instantiable: true,
    });
    expect(renamed.source).toContain('Purchase.orderDate');
    expect(renamed.source).not.toContain('Order.orderDate');
  });

  it('drops timeDimensions references on class delete', () => {
    const source = 'ontology: t\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    timeDimensions: [Order.orderDate]\n';
    const deleted = deleteOntologyClass(source, 'Order');
    expect(parseOntology(deleted).metrics[0].timeDimensions).toEqual([]);
  });

  it('reads and writes metric timeDimension references', () => {
    const document = parseEditableDocument(
      'ontology: t\nversion: 1.0.0\nmetrics:\n  sales:\n    facts: [Order]\n',
    );
    setMetricReferences(document, 'sales', 'timeDimensions', ['Order.orderDate']);
    const metrics = document.get('metrics', true);
    expect(isMap(metrics)).toBe(true);
    if (!isMap(metrics)) return;
    const entry = metrics.get('sales', true);
    expect(isMap(entry)).toBe(true);
    if (!isMap(entry)) return;
    expect(readMetricReferences(entry, 'timeDimensions')).toEqual(['Order.orderDate']);
    setMetricReferences(document, 'sales', 'timeDimensions', []);
    expect(document.getIn(['metrics', 'sales', 'timeDimensions'])).toBeUndefined();
  });
});

describe('ontology yaml version', () => {
  it('bumps the patch segment and leaves the rest of the document unchanged', () => {
    expect(bumpOntologyPatchVersion('1.0.0')).toBe('1.0.1');
    expect(bumpOntologyPatchVersion('1.2.9')).toBe('1.2.10');
    expect(bumpOntologyPatchVersion('1')).toBe('2');

    const source = 'ontology: sample\nversion: 1.0.0\nclasses:\n  Line:\n    displayName: 产线\n';
    const next = setOntologyVersion(source, bumpOntologyPatchVersion('1.0.0'));
    expect(next).toBe('ontology: sample\nversion: 1.0.1\nclasses:\n  Line:\n    displayName: 产线\n');
  });

  it('bumps above the highest known published or remote version', () => {
    expect(nextPublishVersion('0.1.3', '0.1.3', ['0.1.4'])).toBe('0.1.5');
    expect(nextPublishVersion('0.1.4', '0.1.3', ['0.1.4'])).toBe('0.1.5');
    expect(nextPublishVersion('0.2.0', '0.1.3', ['0.1.4'])).toBe('0.2.0');
    expect(nextPublishVersion('0.1.3', '0.1.3', [])).toBe('0.1.4');
    expect(nextPublishVersion('0.1.3', null, [])).toBe('0.1.3');
    expect(maxOntologyVersion(['0.10.0', '0.9.9'])).toBe('0.10.0');
  });
});

describe('addOntologyLabelToClasses', () => {
  const domainSource = `ontology: example
classes:
  Order:
    displayName: 订单
    labels: [销售]
  Customer:
    displayName: 客户
`;

  it('adds the label to every named class and keeps existing labels', () => {
    const next = addOntologyLabelToClasses(domainSource, ['Order', 'Customer'], '供应链');
    const model = parseOntology(next);
    expect(model.classes.find((item) => item.name === 'Order')?.labels).toEqual(['销售', '供应链']);
    expect(model.classes.find((item) => item.name === 'Customer')?.labels).toEqual(['供应链']);
  });

  it('leaves classes that already carry the label untouched and ignores unknown names', () => {
    const next = addOntologyLabelToClasses(domainSource, ['Order', 'Missing'], '销售');
    const model = parseOntology(next);
    expect(model.classes.find((item) => item.name === 'Order')?.labels).toEqual(['销售']);
    expect(model.classes.find((item) => item.name === 'Customer')?.labels ?? []).toEqual([]);
  });

  it('rejects a blank domain name', () => {
    expect(() => addOntologyLabelToClasses(domainSource, ['Order'], '   ')).toThrow();
  });
});
