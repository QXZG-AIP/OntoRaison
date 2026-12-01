import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import { expandStoredRelationshipJoins } from './service.js';

const CONTENT = `binding: perf
boundOntology: perf
boundOntologyVersion: '1'
datasources:
  ds: { connection: perf }
relationshipBindings:
  R:
    source: { datasource: ds.tables.a, keys: [id], joinOn: [] }
    target: { datasource: ds.tables.b, keys: [id], joinOn: [] }
`;

let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'expand-'));
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'ontology.db') });
});

afterEach(async () => {
  await getStore().close();
  await rm(dir, { recursive: true, force: true });
});

function insertBinding() {
  return getStore().bindings.insert({
    id: 'bind_1',
    ontologyId: 'ont_1',
    bindingKey: 'bk',
    boundOntology: 'perf',
    boundOntologyVersion: '1',
    description: '',
    content: CONTENT,
    revision: 1,
    deletedAt: null,
  });
}

describe('expandStoredRelationshipJoins', () => {
  it('expands empty joinOn and bumps revision', async () => {
    const created = await insertBinding();

    await expandStoredRelationshipJoins('ont_1', '1');

    const updated = await getStore().bindings.findById('ont_1', created.id);
    expect(updated?.revision).toBe(2);
    expect(updated?.content).toContain('joinOn:');
  });

  it('surfaces a revision conflict instead of overwriting', async () => {
    await insertBinding();
    const spy = vi
      .spyOn(getStore().bindings, 'updateIfRevision')
      .mockResolvedValue(null);

    await expect(expandStoredRelationshipJoins('ont_1', '1')).rejects.toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
    });

    spy.mockRestore();
  });
});
