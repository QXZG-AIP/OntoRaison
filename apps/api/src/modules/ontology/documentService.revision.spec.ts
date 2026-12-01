import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import { createOntologyDocument, getOntologyRevision } from './documentService.js';
import { createEmptyOntologyYaml } from './validate.js';

let cleanup: () => Promise<void>;

beforeEach(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-revision-'));
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'ontology.db') });
  cleanup = () => rm(dir, { recursive: true, force: true });
});

afterEach(async () => {
  await cleanup();
});

async function insertBinding(ontologyId: string, id: string, revision: number) {
  await getStore().bindings.insert({
    id,
    ontologyId,
    bindingKey: id,
    boundOntology: 'test',
    boundOntologyVersion: '1.0.0',
    description: '',
    content: 'binding: test\n',
    revision,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe('getOntologyRevision', () => {
  it('returns bindingRevision 0 when there is no binding', async () => {
    const created = await createOntologyDocument({ content: createEmptyOntologyYaml('Test') });
    await expect(getOntologyRevision(created.id)).resolves.toEqual({
      id: created.id,
      revision: 1,
      bindingRevision: 0,
    });
  });

  it('returns the maximum binding revision', async () => {
    const created = await createOntologyDocument({ content: createEmptyOntologyYaml('Test') });
    await insertBinding(created.id, 'b1', 2);
    await insertBinding(created.id, 'b2', 7);
    await expect(getOntologyRevision(created.id)).resolves.toMatchObject({ bindingRevision: 7 });
  });

  it('ignores soft-deleted bindings', async () => {
    const created = await createOntologyDocument({ content: createEmptyOntologyYaml('Test') });
    await insertBinding(created.id, 'b1', 5);
    await getStore().bindings.softDelete('b1', new Date());
    await expect(getOntologyRevision(created.id)).resolves.toMatchObject({ bindingRevision: 0 });
  });
});
