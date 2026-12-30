import { unzipSync, zipSync } from 'fflate';
import {
  buildOntologyExportFileName,
  countOntologyImportStats,
  createOntologyZip,
  hasOntologyDraftContent,
  parseOntologyImport,
  readOntologyImportFile,
} from './transfer';

const SAMPLE = `ontology: demo.sample
version: 1.0.0
displayName: Sample
description: fixture
classes:
  Plant:
    displayName: Plant
    properties:
      plantId: { type: string, required: true }
  Line:
    displayName: Line
    properties:
      lineId: { type: string, required: true }
relationships:
  containsLines:
    from: Plant
    to: Line
    cardinality: one-to-many
    displayName: Contains lines
`;

const VIEWS_YAML = `views:
  - id: v1
    name: Line view
    code: line
    entityNames:
      - Plant
      - Line
  - id: v1
    name: Repeated id
    code: dup
    entityNames: [Plant]
  - name: Missing id
    code: noid
    entityNames: []
`;

const VIEWS = [{ id: 'v1', name: 'Line view', code: 'line', entityNames: ['Plant', 'Line'] }];

const BINDING = `binding: demo.sample.pg
boundOntology: demo.sample
boundOntologyVersion: 1.0.0
datasources:
  warehouse:
    type: rdbms
    connection: warehouse
classBindings:
  Plant:
    source: warehouse.tables.plants
    mappings:
      plantId: plant_id
`;

describe('ontology transfer', () => {
  it('keeps syntax errors from each malformed ZIP member with its real file name', async () => {
    const encoder = new TextEncoder();
    const result = await readOntologyImportFile(new File([zipSync({
      'aol.yaml': encoder.encode(SAMPLE),
      'one.aol.binding.yaml': encoder.encode('binding: ['),
      'nested/two.aol.binding.yaml': encoder.encode('binding: ['),
    })], 'broken.zip'));
    expect(result).toMatchObject({
      ok: false,
      fileErrors: [
        { code: 'syntax', fileName: 'one.aol.binding.yaml', diagnostics: [{ ruleId: 'PARSE' }] },
        { code: 'syntax', fileName: 'nested/two.aol.binding.yaml', diagnostics: [{ ruleId: 'PARSE' }] },
      ],
    });
  });

  it('accepts a valid YAML ontology import', () => {
    const result = parseOntologyImport(SAMPLE, 'sample.yaml');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.entityCount).toBe(2);
    expect(result.relationCount).toBe(1);
  });

  it('rejects non-yaml file names', () => {
    const result = parseOntologyImport(SAMPLE, 'sample.json');
    expect(result).toEqual({ ok: false, error: { code: 'invalid_format' } });
  });

  it('recognizes a standalone binding YAML by its content', async () => {
    const file = new File([BINDING], 'renamed.yaml', { type: 'text/yaml' });
    const result = await readOntologyImportFile(file);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe('binding');
      expect(result.bindings).toEqual([
        {
          bindingKey: 'demo.sample.pg',
          boundOntology: 'demo.sample',
          content: BINDING,
        },
      ]);
    }
  });

  it('accepts a ZIP containing one ontology and all binding YAML files', async () => {
    const file = new File(
      [
        zipSync({
          'aol.yaml': new TextEncoder().encode(SAMPLE),
          'demo.sample.pg.aol.binding.yaml': new TextEncoder().encode(BINDING),
        }),
      ],
      'demo.zip',
    );
    const result = await readOntologyImportFile(file);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe('bundle');
      expect(result.source).toContain('ontology: demo.sample');
      expect(result.bindings.map((item) => item.bindingKey)).toEqual(['demo.sample.pg']);
    }
  });

  it('allows an ontology-only ZIP and rejects a binding-only ZIP', async () => {
    const ontologyOnly = await readOntologyImportFile(
      new File([zipSync({ 'aol.yaml': new TextEncoder().encode(SAMPLE) })], 'ontology.zip'),
    );
    const bindingOnly = await readOntologyImportFile(
      new File([zipSync({ 'binding.yaml': new TextEncoder().encode(BINDING) })], 'binding.zip'),
    );

    expect(ontologyOnly).toMatchObject({ ok: true, kind: 'ontology', bindings: [] });
    expect(bindingOnly).toEqual({ ok: false, error: { code: 'missing_ontology' } });
  });

  it('rejects duplicate binding keys in a ZIP', async () => {
    const otherBinding = BINDING.replace('warehouse', 'warehouse2');
    const result = await readOntologyImportFile(
      new File(
        [
          zipSync({
            'aol.yaml': new TextEncoder().encode(SAMPLE),
            'first.yaml': new TextEncoder().encode(BINDING),
            'second.yaml': new TextEncoder().encode(otherBinding),
          }),
        ],
        'duplicate.zip',
      ),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'invalid_binding',
        issues: ['Binding names must be unique in the ZIP file.'],
      },
    });
  });

  it('rejects invalid YAML syntax with a line number when available', () => {
    const result = parseOntologyImport('classes:\n  Plant: [\n', 'broken.yml');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe('syntax');
    if (result.error.code === 'syntax') {
      expect(result.error.line).toEqual(expect.any(Number));
    }
  });

  it('rejects dangling relationship endpoints with structured details', () => {
    const source = `ontology: demo.sample
version: 1.0.0
displayName: Sample
classes:
  Plant:
    displayName: Plant
relationships:
  owns:
    from: Plant
    to: Missing
    cardinality: one-to-many
`;
    const result = parseOntologyImport(source, 'dangling.yaml');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.code).toBe('schema');
    if (result.error.code === 'schema') {
      expect(result.error.dangling).toEqual({ relation: 'owns', missing: 'Missing' });
    }
  });

  it('detects draft content and counts imported entities without inheritance edges', () => {
    expect(hasOntologyDraftContent('')).toBe(false);
    expect(hasOntologyDraftContent(SAMPLE)).toBe(true);
    expect(countOntologyImportStats(SAMPLE)).toEqual({ entityCount: 2, relationCount: 1 });
    const withInheritance = SAMPLE.replace(
      '    displayName: Line\n',
      '    displayName: Line\n    subclassOf: Plant\n',
    );
    expect(countOntologyImportStats(withInheritance)).toEqual({ entityCount: 2, relationCount: 1 });
  });

  it('builds an export file name from ontology id and timestamp', () => {
    const name = buildOntologyExportFileName(
      'demo.sample',
      'nested/file.yaml',
      new Date('2026-09-23T08:09:10Z'),
    );
    expect(name).toMatch(/^demo\.sample-\d{8}-\d{6}\.zip$/);
  });

  it('exports the ontology and every binding at the ZIP root', () => {
    const zip = unzipSync(
      createOntologyZip(SAMPLE, [
        { bindingKey: 'demo.sample.pg', boundOntology: 'demo.sample', content: BINDING },
        {
          bindingKey: 'demo.sample.mysql',
          boundOntology: 'demo.sample',
          content: BINDING.replace('demo.sample.pg', 'demo.sample.mysql'),
        },
      ]),
    );

    expect(Object.keys(zip).sort()).toEqual([
      'aol.yaml',
      'demo.sample.mysql.aol.binding.yaml',
      'demo.sample.pg.aol.binding.yaml',
    ]);
    expect(new TextDecoder().decode(zip['aol.yaml'])).toBe(SAMPLE);
  });

  it('writes the custom-view list into the ZIP only when views are given', () => {
    const withViews = unzipSync(createOntologyZip(SAMPLE, [], VIEWS));
    const withoutViews = unzipSync(createOntologyZip(SAMPLE, []));

    expect(Object.keys(withViews).sort()).toEqual(['aol.yaml', 'views.yaml']);
    expect(Object.keys(withoutViews)).toEqual(['aol.yaml']);
  });

  it('reads the view list of a ZIP without treating it as an ontology or a binding', async () => {
    const result = await readOntologyImportFile(
      new File(
        [
          zipSync({
            'aol.yaml': new TextEncoder().encode(SAMPLE),
            'views.yaml': new TextEncoder().encode(VIEWS_YAML),
          }),
        ],
        'views.zip',
      ),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.kind).toBe('ontology');
    expect(result.bindings).toEqual([]);
    // The entry without an id and the repeated id are dropped.
    expect(result.views).toEqual([
      { id: 'v1', name: 'Line view', code: 'line', entityNames: ['Plant', 'Line'] },
    ]);
    expect(result.viewsIgnored).toBeUndefined();
  });

  it('keeps importing when the view list cannot be read', async () => {
    const result = await readOntologyImportFile(
      new File(
        [
          zipSync({
            'aol.yaml': new TextEncoder().encode(SAMPLE),
            'views.yaml': new TextEncoder().encode('views: ['),
          }),
        ],
        'broken-views.zip',
      ),
    );

    expect(result).toMatchObject({ ok: true, kind: 'ontology', views: [], viewsIgnored: true });
  });

  it('rejects a standalone view list', async () => {
    const result = await readOntologyImportFile(new File([VIEWS_YAML], 'views.yaml'));
    expect(result).toEqual({ ok: false, error: { code: 'invalid_format', fileName: 'views.yaml' } });
  });

  it('leaves views undefined for a ZIP without a view list', async () => {
    const result = await readOntologyImportFile(
      new File([zipSync({ 'aol.yaml': new TextEncoder().encode(SAMPLE) })], 'plain.zip'),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.views).toBeUndefined();
      expect(result.viewsIgnored).toBeUndefined();
    }
  });

  it('round-trips views with their timestamps through an export', async () => {
    const views = [
      {
        id: 'v1',
        name: 'Line view',
        code: 'line',
        entityNames: ['Plant'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ];
    const result = await readOntologyImportFile(new File([new Uint8Array(createOntologyZip(SAMPLE, [], views))], 'round.zip'));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.views).toEqual(views);
    }
  });
});
