import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dropMongoDatabase, mongoSuiteUri } from './mongoSuite.testutil.js';
import { UniqueViolationError } from './errors.js';
import type {
  AnalysisInsert,
  BindingInsert,
  ConfirmationInsert,
  DatasourceInsert,
  OntologyInsert,
  OntologyProductGroup,
  Storage,
  VersionInsert,
} from './ports.js';
import { createSqliteStore } from './store-sqlite/index.js';

/**
 * One assertion set, run against every storage driver. This is the machine
 * proof that the open-source SQLite default behaves like the mongo deployment
 * the private product runs on — a case may only be added here if both drivers
 * can satisfy it unchanged.
 */

const CONTRACT_CONTENT = 'ontology: contract\n';

function product(over: Partial<OntologyProductGroup> = {}): OntologyProductGroup {
  return {
    id: 'p1',
    name: 'Product',
    code: 'P1',
    entityNames: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function ontology(over: Partial<OntologyInsert> = {}): OntologyInsert {
  return {
    id: 'ont_1',
    slug: 's-1',
    displayName: 'Contract',
    ontologyKey: 'contract',
    version: '1.0.0',
    description: '',
    content: CONTRACT_CONTENT,
    contentBytes: Buffer.byteLength(CONTRACT_CONTENT, 'utf8'),
    revision: 1,
    appliedVersionNumber: null,
    stats: { classCount: 0, relationshipCount: 0 },
    source: 'manual',
    products: [],
    deletedAt: null,
    ...over,
  };
}

function version(over: Partial<VersionInsert> = {}): VersionInsert {
  return {
    id: `ov_${over.versionNumber ?? 1}`,
    ontologyId: 'ont_1',
    versionNumber: 1,
    content: CONTRACT_CONTENT,
    products: [],
    source: 'manual',
    ...over,
  };
}

function binding(over: Partial<BindingInsert> = {}): BindingInsert {
  return {
    id: 'bind_1',
    ontologyId: 'ont_1',
    bindingKey: 'bk',
    boundOntology: 'contract',
    boundOntologyVersion: '',
    description: '',
    content: 'binding: bk\n',
    revision: 1,
    deletedAt: null,
    ...over,
  };
}

function datasource(over: Partial<DatasourceInsert> = {}): DatasourceInsert {
  return {
    id: 'data-source-001',
    name: 'DS',
    dbtype: 'postgresql',
    connection: { host: 'h1', port: '5432', database: 'd1' },
    status: 'untested',
    lastCheckedAt: null,
    ...over,
  };
}

function confirmation(over: Partial<ConfirmationInsert> = {}): ConfirmationInsert {
  return {
    id: 'ont_1:u1',
    ontologyId: 'ont_1',
    unitId: 'u1',
    anchor: { kind: 'class', ref: 'Order' },
    statement: '订单指已支付订单',
    impact: '',
    fingerprint: 'abcd1234abcd1234',
    status: 'inferred',
    worth: { uncertainty: 0.5, impactVisibility: 0.5, reuse: 0.5, tier: 'medium' },
    revision: 1,
    confirmedAt: null,
    orphanedAt: null,
    ...over,
  };
}

function analysis(over: Partial<AnalysisInsert> = {}): AnalysisInsert {
  return {
    id: 'an_1',
    ontologyId: 'ont_1',
    title: '渠道复盘',
    question: '上月哪个渠道没达标',
    ontologyVersionNumber: 1,
    bindingId: null,
    datasourceName: 'DS',
    sql: ['SELECT 1 AS one'],
    result: { statements: [{ sql: 'SELECT 1 AS one', rowCount: 1, columns: ['one'], sample: [{ one: 1 }] }] },
    deletedAt: null,
    ...over,
  };
}

/** 5 ms apart makes `updatedAt` ordering deterministic without a real clock dependency. */
function settle(ms = 5): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function describeStorageContract(
  name: string,
  open: () => Promise<Storage>,
  close: (store: Storage) => Promise<void>,
): void {
  describe(name, () => {
    let store: Storage;

    beforeEach(async () => {
      store = await open();
    });

    afterEach(async () => {
      await close(store);
    });

    it('casUpdate bumps revision only when expectedRevision matches', async () => {
      await store.ontologies.insert(ontology());

      const hit = await store.ontologies.casUpdate('ont_1', 1, { content: 'b' });
      expect(hit?.revision).toBe(2);
      expect(hit?.content).toBe('b');

      const miss = await store.ontologies.casUpdate('ont_1', 1, { content: 'c' });
      expect(miss).toBeNull();
    });

    it('casUpdate with bumpRevision=false keeps revision', async () => {
      await store.ontologies.insert(ontology());

      const pinned = await store.ontologies.casUpdate('ont_1', 1, { appliedVersionNumber: 3 }, false);
      expect(pinned?.revision).toBe(1);
      expect(pinned?.appliedVersionNumber).toBe(3);
    });

    it('sequence allocates max(stored, floor)+1', async () => {
      expect(await store.sequence.allocate('missingRow', 5)).toBe(6);
      expect(await store.sequence.allocate('emptyStore', 0)).toBe(1);
      expect(await store.sequence.allocate('laggingFloor', 6)).toBe(7);
      expect(await store.sequence.allocate('laggingFloor', 2)).toBe(8);
      expect(await store.sequence.allocate('laggingFloor', 20)).toBe(21);
    });

    it('sequence floor comes from maxVersionNumber', async () => {
      for (const versionNumber of [1, 2, 3]) {
        await store.versions.append(version({ versionNumber }));
      }

      expect(await store.versions.maxVersionNumber('ont_1')).toBe(3);
      expect(await store.sequence.allocate('ont_1', 3)).toBe(4);
      expect(await store.versions.maxVersionNumber('no-versions')).toBe(0);
    });

    it('append rejects a duplicated (ontologyId, versionNumber)', async () => {
      await store.versions.append(version());

      await expect(store.versions.append(version({ id: 'ov_other' }))).rejects.toThrowError(
        UniqueViolationError,
      );
    });

    it('slug stays unique among live rows but is reusable after soft delete', async () => {
      await store.ontologies.insert(ontology());
      await expect(store.ontologies.insert(ontology({ id: 'ont_2' }))).rejects.toThrowError(
        UniqueViolationError,
      );

      expect(await store.ontologies.softDelete('ont_1', new Date(), 's-1.deleted.1')).toBe(true);

      const revived = await store.ontologies.insert(ontology({ id: 'ont_3' }));
      expect(revived.slug).toBe('s-1');
    });

    it('displayNameTaken reports live rows only', async () => {
      await store.ontologies.insert(ontology({ displayName: '2' }));

      expect(await store.ontologies.displayNameTaken('2')).toBe(true);
      expect(await store.ontologies.displayNameTaken('3')).toBe(false);

      await store.ontologies.softDelete('ont_1', new Date(), 's-1.deleted.1');
      expect(await store.ontologies.displayNameTaken('2')).toBe(false);
    });

    it('displayNameTaken can exclude the row being renamed', async () => {
      await store.ontologies.insert(ontology({ displayName: '2' }));

      // The row itself never counts as a conflict with its own name.
      expect(await store.ontologies.displayNameTaken('2', 'ont_1')).toBe(false);

      await store.ontologies.insert(ontology({ id: 'ont_2', slug: 's-2', displayName: '2' }));
      expect(await store.ontologies.displayNameTaken('2', 'ont_1')).toBe(true);
      expect(await store.ontologies.displayNameTaken('2', 'ont_2')).toBe(true);
    });

    it('softDelete hides the row from list, findById, revisionOf and writes', async () => {
      await store.ontologies.insert(ontology());
      await store.ontologies.softDelete('ont_1', new Date(), 's-1.deleted.1');

      expect(await store.ontologies.list()).toEqual([]);
      expect(await store.ontologies.findById('ont_1')).toBeNull();
      expect(await store.ontologies.revisionOf('ont_1')).toBeNull();
      expect(await store.ontologies.casUpdate('ont_1', 1, { description: 'x' })).toBeNull();
    });

    it('list is ordered by updatedAt desc and omits content', async () => {
      await store.ontologies.insert(ontology({ id: 'ont_old', slug: 'old' }));
      await store.ontologies.insert(ontology({ id: 'ont_new', slug: 'new' }));
      await settle();
      await store.ontologies.casUpdate('ont_old', 1, { description: 'touched' });

      const rows = await store.ontologies.list();
      expect(rows).toHaveLength(2);
      expect(rows[0]?.id).toBe('ont_old');
      expect('content' in (rows[0] ?? {})).toBe(false);
    });

    it('revisionOf returns only the revision', async () => {
      await store.ontologies.insert(ontology());

      expect(await store.ontologies.revisionOf('ont_1')).toBe(1);
      expect(await store.ontologies.revisionOf('gone')).toBeNull();
    });

    it('binding key is unique per ontology among live rows', async () => {
      await store.bindings.insert(binding({ id: 'bind_1' }));

      const clash = await store.bindings.findClash('ont_1', 'bk');
      expect(clash?.id).toBe('bind_1');
      expect(await store.bindings.findClash('ont_1', 'bk', 'bind_1')).toBeNull();

      await expect(store.bindings.insert(binding({ id: 'bind_2' }))).rejects.toThrowError(
        UniqueViolationError,
      );

      expect(await store.bindings.softDelete('bind_1', new Date())).toBe(true);
      const reused = await store.bindings.insert(binding({ id: 'bind_3' }));
      expect(reused.id).toBe('bind_3');
    });

    it('datasource name is unique and findByName can exclude an id', async () => {
      await store.datasources.insert(datasource());

      expect(await store.datasources.findByName('DS')).not.toBeNull();
      expect(await store.datasources.findByName('DS', 'data-source-001')).toBeNull();
      await expect(
        store.datasources.insert(datasource({ id: 'data-source-002' })),
      ).rejects.toThrowError(UniqueViolationError);
    });

    it('datasource ids keep insertion order as strings', async () => {
      await store.datasources.insert(datasource({ id: 'data-source-999', name: 'A' }));
      await store.datasources.insert(datasource({ id: 'data-source-1000', name: 'B' }));
      await store.datasources.insert(datasource({ id: 'data-source-002', name: 'C' }));

      const expected = ['data-source-002', 'data-source-1000', 'data-source-999'];
      expect((await store.datasources.list()).map((row) => row.id)).toEqual(expected);
      expect((await store.datasources.listAllIds()).sort()).toEqual(expected);
    });

    it('nested connection survives a partial update', async () => {
      await store.datasources.insert(
        datasource({
          connection: { host: 'h1', port: '5432', database: 'd1', username: 'u1', password: 'p1' },
        }),
      );

      await store.datasources.update('data-source-001', { connection: { host: 'h2' } });

      const row = await store.datasources.findById('data-source-001');
      expect(row?.connection.host).toBe('h2');
      expect(row?.connection.database).toBeUndefined();
    });

    it('an explicit undefined clears a nullable column', async () => {
      await store.datasources.insert(datasource({ description: 'written by hand' }));

      await store.datasources.update('data-source-001', { description: undefined });

      const row = await store.datasources.findById('data-source-001');
      expect(row?.description).toBeUndefined();
    });

    it('fields that were never supplied come back undefined, not null', async () => {
      const created = await store.ontologies.insert(ontology());

      expect(created.createdBy).toBeUndefined();
      expect(created.tenantId).toBeUndefined();
      expect(JSON.parse(JSON.stringify(created))).not.toHaveProperty('createdBy');

      const updated = await store.bindings.update(
        (await store.bindings.insert(binding())).id,
        { updatedBy: undefined },
      );
      expect(updated?.updatedBy).toBeUndefined();
    });

    it('markTestResult writes status and lastCheckedAt', async () => {
      await store.datasources.insert(datasource());
      const checkedAt = new Date('2026-11-09T00:00:00.000Z');

      await store.datasources.markTestResult('data-source-001', 'ok', checkedAt);

      const row = await store.datasources.findById('data-source-001');
      expect(row?.status).toBe('ok');
      expect(row?.lastCheckedAt?.getTime()).toBe(checkedAt.getTime());
    });

    it('stores a 251KB content and a 300k-char thumbnail without truncation', async () => {
      const content = 'x'.repeat(256_820);
      const thumbnail = 'y'.repeat(300_000);
      await store.ontologies.insert(
        ontology({
          content,
          contentBytes: Buffer.byteLength(content, 'utf8'),
          products: [product({ thumbnail })],
        }),
      );

      const row = await store.ontologies.findById('ont_1');
      expect(row?.content).toBe(content);
      expect(row?.contentBytes).toBe(256_820);
      expect(row?.products[0]?.thumbnail).toBe(thumbnail);
      expect((await store.ontologies.list())[0]?.products).toHaveLength(1);
    });

    it('timestamps are written by the store', async () => {
      const created = await store.ontologies.insert(ontology());
      expect(created.createdAt instanceof Date).toBe(true);
      expect(created.updatedAt instanceof Date).toBe(true);
      const createdAt = created.updatedAt.getTime();

      await settle();
      const replaced = await store.ontologies.replace('ont_1', { description: 'touched' });
      expect(replaced?.revision).toBe(1);
      const replacedAt = replaced?.updatedAt.getTime() ?? 0;
      expect(replacedAt).toBeGreaterThanOrEqual(createdAt);

      const recorded = await store.versions.append(version());
      expect(recorded.createdAt instanceof Date).toBe(true);
    });

    it('version snapshots survive the round trip', async () => {
      const snapshot = {
        bindingKey: 'bk',
        content: 'binding: bk\n',
        sourceBindingId: 'bind_1',
        sourceBindingRevision: 4,
      };
      await store.versions.append(
        version({ publishedVersion: '1.2.3', bindingSnapshot: snapshot }),
      );

      const head = await store.versions.head('ont_1');
      expect(head?.publishedVersion).toBe('1.2.3');
      expect(head?.bindingSnapshot).toEqual(snapshot);
      expect((await store.versions.listMeta('ont_1'))[0]?.versionNumber).toBe(1);

      const plain = await store.versions.append(version({ id: 'ov_2', versionNumber: 2 }));
      expect(plain.publishedVersion).toBeUndefined();
      expect(plain.bindingSnapshot ?? null).toBeNull();
    });

    it('concurrent casUpdate lets exactly one writer win', async () => {
      await store.ontologies.insert(ontology());

      const results = await Promise.all([
        store.ontologies.casUpdate('ont_1', 1, { description: 'a' }),
        store.ontologies.casUpdate('ont_1', 1, { description: 'b' }),
      ]);

      expect(results.filter((row) => row !== null)).toHaveLength(1);
      expect(await store.ontologies.revisionOf('ont_1')).toBe(2);
    });

    it('binding updateIfRevision only wins when revision matches', async () => {
      const created = await store.bindings.insert(binding());

      const first = await store.bindings.updateIfRevision(created.id, 1, {
        content: 'binding: bk\nx: 1\n',
        revision: 2,
      });
      expect(first?.revision).toBe(2);

      const stale = await store.bindings.updateIfRevision(created.id, 1, {
        content: 'binding: bk\nx: 2\n',
        revision: 2,
      });
      expect(stale).toBeNull();

      const current = await store.bindings.findById('ont_1', created.id);
      expect(current?.revision).toBe(2);
      expect(current?.content).toContain('x: 1');
    });

    it('concurrent binding updateIfRevision lets exactly one writer win', async () => {
      const created = await store.bindings.insert(binding());

      const results = await Promise.all([
        store.bindings.updateIfRevision(created.id, 1, { content: 'a', revision: 2 }),
        store.bindings.updateIfRevision(created.id, 1, { content: 'b', revision: 2 }),
      ]);

      expect(results.filter((row) => row !== null)).toHaveLength(1);
      expect((await store.bindings.findById('ont_1', created.id))?.revision).toBe(2);
    });

    it('confirmation is unique per (ontologyId, unitId) and round-trips its shape', async () => {
      await store.confirmations.insert(confirmation());

      await expect(
        store.confirmations.insert(confirmation({ id: 'ont_1:other' })),
      ).rejects.toThrowError(UniqueViolationError);

      const found = await store.confirmations.findByUnit('ont_1', 'u1');
      expect(found?.anchor).toEqual({ kind: 'class', ref: 'Order' });
      expect(found?.worth.tier).toBe('medium');
      expect(found?.confirmedAt).toBeNull();
    });

    it('orphanMissing only orphans live rows outside the keep list', async () => {
      await store.confirmations.insert(confirmation({ id: 'ont_1:u1', unitId: 'u1' }));
      await store.confirmations.insert(confirmation({ id: 'ont_1:u2', unitId: 'u2' }));
      const orphanedAt = new Date('2026-03-01T00:00:00.000Z');

      expect(await store.confirmations.orphanMissing('ont_1', ['u1'], orphanedAt)).toBe(1);

      // Hiding orphans is the default; the live row comes back first by unitId.
      expect((await store.confirmations.listByOntology('ont_1')).map((row) => row.unitId)).toEqual(
        ['u1'],
      );
      expect((await store.confirmations.listByOntology('ont_1', true)).map((row) => row.unitId))
        .toEqual(['u1', 'u2']);
      expect((await store.confirmations.findByUnit('ont_1', 'u2'))?.orphanedAt).not.toBeNull();

      // An empty keep list orphans everything still live.
      expect(await store.confirmations.orphanMissing('ont_1', [], orphanedAt)).toBe(1);
      expect(await store.confirmations.listByOntology('ont_1')).toEqual([]);
    });

    it('confirmation update bumps updatedAt and can clear the quote', async () => {
      const created = await store.confirmations.insert(confirmation({ userQuote: 'first' }));
      await settle();

      const updated = await store.confirmations.update(created.id, { userQuote: undefined });
      expect(updated?.userQuote).toBeUndefined();
      expect((updated?.updatedAt.getTime() ?? 0)).toBeGreaterThan(created.updatedAt.getTime());
    });

    it('analysis round-trips its inputs and result summary', async () => {
      await store.ontologies.insert(ontology());
      await store.analyses.insert(analysis());

      const found = await store.analyses.findById('ont_1', 'an_1');
      expect(found?.title).toBe('渠道复盘');
      expect(found?.sql).toEqual(['SELECT 1 AS one']);
      expect(found?.result.statements[0].columns).toEqual(['one']);
      expect(found?.result.statements[0].sample).toEqual([{ one: 1 }]);
      expect(found?.deletedAt).toBeNull();

      const listed = await store.analyses.listByOntology('ont_1');
      expect(listed).toHaveLength(1);
    });

    it('preserves truncated when the archived row count equals the sample size', async () => {
      await store.ontologies.insert(ontology());
      const input = analysis();
      const statement = input.result.statements[0];
      input.result.statements[0] = { ...statement, truncated: true };
      await store.analyses.insert(input);

      const found = await store.analyses.findById('ont_1', input.id);
      expect(found?.result.statements[0]).toEqual({ ...statement, truncated: true });
    });

    it('analysis title is unique per ontology among live rows', async () => {
      await store.ontologies.insert(ontology());
      await store.analyses.insert(analysis());

      await expect(
        store.analyses.insert(analysis({ id: 'an_2' })),
      ).rejects.toThrowError(UniqueViolationError);

      // Soft delete frees the title, matching the slug behaviour.
      expect(await store.analyses.softDelete('ont_1', 'an_1', new Date('2026-04-01T00:00:00.000Z'))).toBe(true);
      expect(await store.analyses.findById('ont_1', 'an_1')).toBeNull();
      await store.analyses.insert(analysis({ id: 'an_2' }));
      expect(await store.analyses.findById('ont_1', 'an_2')).not.toBeNull();
    });

    it('analysis list is newest first and the update patch sticks', async () => {
      await store.ontologies.insert(ontology());
      await store.analyses.insert(analysis({ id: 'an_1', title: 'first' }));
      await settle();
      await store.analyses.insert(analysis({ id: 'an_2', title: 'second' }));

      const listed = await store.analyses.listByOntology('ont_1');
      expect(listed.map((row) => row.title)).toEqual(['second', 'first']);

      const updated = await store.analyses.update('ont_1', 'an_2', {
        question: '改成新的问题',
      });
      expect(updated?.question).toBe('改成新的问题');
      expect(await store.analyses.update('ont_1', 'missing', { question: 'x' })).toBeNull();
    });
  });
}

let sqliteDir = '';

async function openSqlite(): Promise<Storage> {
  sqliteDir = await mkdtemp(path.join(os.tmpdir(), 'onto-contract-'));
  return createSqliteStore({ file: path.join(sqliteDir, 'ontology.db') });
}

async function closeSqlite(store: Storage): Promise<void> {
  await store.close();
  await rm(sqliteDir, { recursive: true, force: true });
}

describeStorageContract('sqlite', openSqlite, closeSqlite);

const rawMongoUri = process.env.MONGO_TEST_URI?.trim() ?? '';
// One database per suite: vitest runs spec files in parallel and each mongo
// suite drops its database before a test, so a shared one deletes their rows.
const mongoUri = rawMongoUri === '' ? '' : mongoSuiteUri(rawMongoUri, 'contract');

async function openMongo(): Promise<Storage> {
  await dropMongoDatabase(mongoUri);
  // Not a static import: the sqlite-only run must not load the mongo driver,
  // and the module does not exist until the mongo adapter task lands.
  const { createMongoStore } = await import('./store-mongo/index.js');
  return createMongoStore({ uri: mongoUri });
}

describe.skipIf(mongoUri === '')('mongo contract (MONGO_TEST_URI only)', () => {
  describeStorageContract('mongo', openMongo, async (store) => {
    await store.close();
  });
});
