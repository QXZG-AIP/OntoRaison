import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import {
  createOntologyDocument,
  getOntologyDocument,
  saveOntologyWithBinding,
} from './documentService.js';
import { getOntologyVersionAgainst } from './versionService.js';

/**
 * Version diff is a read path, so it only needs the sqlite store — the drivers
 * were proven equivalent by `storage.contract.spec.ts`.
 */
const V1 = `ontology: plant
version: 1.0.0
displayName: Plant
classes:
  Line:
    displayName: 产线
    properties:
      code: { type: string }
`;

const V2 = `ontology: plant
version: 1.0.1
displayName: Plant
classes:
  Line:
    displayName: 产线
    properties:
      code: { type: string }
      site: { type: string, required: true }
  Station:
    displayName: 工位
    properties:
      name: { type: string }
`;

/** Same YAML content as V1, only re-serialized with different formatting. */
const V1_FORMATTED_DIFFERENTLY = `ontology: plant\n\n\nversion: 1.0.0\ndisplayName: Plant\n\nclasses:\n\n  Line:\n\n    displayName: 产线\n\n    properties:\n\n      code:\n\n        type: string\n`;

describe('getOntologyVersionAgainst', () => {
  let cleanup: () => Promise<void>;
  let datasourceRoot: string;
  let ontologyId: string;

  beforeEach(async () => {
    const dir = await mkdtemp(path.join(realpathSync(os.tmpdir()), 'onto-diff-'));
    await initStorage({ driver: 'sqlite', file: path.join(dir, 'ontology.db') });
    cleanup = () => rm(dir, { recursive: true, force: true });
    datasourceRoot = path.join(realpathSync(os.tmpdir()), 'onto-diff-datasources');
    await mkdir(datasourceRoot, { recursive: true });
    process.env.SQLITE_DATASOURCE_ROOT = datasourceRoot;
    const created = await createOntologyDocument({ content: V1, source: 'manual' });
    ontologyId = created.id;
  });

  afterEach(async () => {
    await cleanup();
    await rm(datasourceRoot, { recursive: true, force: true });
    delete process.env.SQLITE_DATASOURCE_ROOT;
  });

  async function save(content: string): Promise<number> {
    const current = await getOntologyDocument(ontologyId);
    const saved = await saveOntologyWithBinding(ontologyId, {
      content,
      expectedRevision: current.revision,
      binding: null,
      changeDescription: `save ${content.slice(0, 12)}`,
      source: 'agent',
    });
    return saved.version!.versionNumber;
  }

  it('returns both sides with their metadata', async () => {
    const first = await save(V1);
    const second = await save(V2);
    const diff = await getOntologyVersionAgainst(ontologyId, second, first);

    expect(diff.version.versionNumber).toBe(second);
    expect(diff.against.versionNumber).toBe(first);
    expect(diff.ontology.version).toContain('site');
    expect(diff.ontology.against).not.toContain('site');
    expect(diff.binding.version).toBe('');
    expect(diff.binding.against).toBe('');
  });

  it('treats formatting-only differences as unchanged', async () => {
    const first = await save(V1);
    const second = await save(V1_FORMATTED_DIFFERENTLY);
    const diff = await getOntologyVersionAgainst(ontologyId, second, first);

    expect(diff.ontology.version).toBe(diff.ontology.against);
    // The normalized shape is canonical, so it differs from the raw source too.
    expect(diff.ontology.version).not.toBe(V1_FORMATTED_DIFFERENTLY);
  });

  it('diffs the binding snapshot alongside the ontology', async () => {
    // The binding references a registered datasource by name and column checks
    // open it for real, so the fixture writes a genuine SQLite file inside the
    // datasource root the API resolves.
    const file = path.join(datasourceRoot, 'plant.sqlite');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE line(code TEXT PRIMARY KEY)');
    db.close();

    await getStore().datasources.insert({
      id: 'data-source-001',
      name: 'plant',
      dbtype: 'sqlite',
      connection: { database: 'plant.sqlite' },
      status: 'untested',
      lastCheckedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const current = await getOntologyDocument(ontologyId);
    const saved = await saveOntologyWithBinding(ontologyId, {
      content: V1,
      expectedRevision: current.revision,
      binding: {
        content: `binding: plant-v1
boundOntology: plant
boundOntologyVersion: 1.0.0
datasources: { plant: { type: rdbms, connection: plant, tables: { line: { columns: { code: { type: string } } } } } }
classBindings:
  Line:
    source: plant.tables.line
    keys: { primary: [code] }
    mappings: { code: code }
`,
      },
      changeDescription: 'bind line',
      source: 'manual',
    });

    const diff = await getOntologyVersionAgainst(ontologyId, saved.version!.versionNumber, 1);
    expect(diff.binding.version).toContain('plant-v1');
  });

  it('names the missing side in its error', async () => {
    await expect(getOntologyVersionAgainst(ontologyId, 99, 1)).rejects.toMatchObject({ message: expect.stringMatching(/version 99/i), status: 404, code: 'NOT_FOUND' });
  });
});