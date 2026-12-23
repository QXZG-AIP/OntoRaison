import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dropMongoDatabase, mongoSuiteUri } from '../../storage/mongoSuite.testutil.js';
import { initStorage } from '../../storage/index.js';
import {
  applyOntologyVersion,
  createOntologyDocument,
  deleteOntologyDocument,
  listOntologyDocuments,
  OntologyDocumentError,
  saveOntologyWithBinding,
  updateOntologyDocument,
  upsertOntologyFromMigration,
} from './documentService.js';
import { getHeadOntologyVersion, getOntologyVersion, listOntologyVersions } from './versionService.js';
import { createEmptyOntologyYaml } from './validate.js';

/**
 * Service-level checks on the storage ports: what the REST layer is allowed to
 * return. Driver equivalence itself lives in `storage/storage.contract.spec.ts`;
 * this suite is the proof that the services are wired to *either* driver, so it
 * runs on sqlite always and on mongo whenever `MONGO_TEST_URI` is provided.
 */

const content = createEmptyOntologyYaml('Smoke Test');

type Initializer = () => Promise<() => Promise<void>>;

const initSqlite: Initializer = async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-doc-'));
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'ontology.db') });
  return () => rm(dir, { recursive: true, force: true });
};

const rawMongoUri = process.env.MONGO_TEST_URI?.trim() ?? '';
const mongoUri = rawMongoUri === '' ? '' : mongoSuiteUri(rawMongoUri, 'documentservice');

const initMongo: Initializer = async () => {
  await dropMongoDatabase(mongoUri);
  const store = await initStorage({ driver: 'mongo', uri: mongoUri });
  return () => store.close();
};

function describeOntologyService(name: string, init: Initializer): void {
  describe(`ontology document service on ${name}`, () => {
    let cleanup: () => Promise<void>;

    beforeEach(async () => {
      cleanup = await init();
    });

    afterEach(async () => {
      await cleanup();
    });

    it('creates an ontology with revision 1 and a slug derived from content', async () => {
      const created = await createOntologyDocument({ content, source: 'manual' });

      expect(created.revision).toBe(1);
      expect(created.slug).toBe('smoke.test');
      expect(created.ontologyKey).toBe('smoke.test');
      expect(created.content).toBe(content);
      expect(created.contentBytes).toBe(Buffer.byteLength(content, 'utf8'));
    });

    it('creates Chinese-named ontologies without 400 and keeps module keys schema-valid', async () => {
      // Ruling A: DB slug/displayName keep Unicode; only the `ontology:`
      // module name inside content is ASCII-derived, so the create flow
      // never 400s on a non-ASCII display name.
      const first = await createOntologyDocument({ displayName: '新建本体' });
      expect(first.displayName).toBe('新建本体');
      expect(first.slug).toBe('new-ontology');
      expect(first.ontologyKey).toBe('new-ontology');
      expect(first.content).toMatch(/^ontology: new-ontology$/m);

      // allocateUniqueSlug's `-N` retry carries through to the module name.
      // The display name differs so the create is not a duplicate-name conflict.
      const second = await createOntologyDocument({
        displayName: 'New Ontology Retry',
        slug: 'new-ontology',
      });
      expect(second.slug).toBe('new-ontology-2');
      expect(second.ontologyKey).toBe('new.ontology.2');
      expect(second.content).toMatch(/^ontology: new\.ontology\.2$/m);

      const unicodeSlug = await createOntologyDocument({ displayName: '车间', slug: '我的本体' });
      expect(unicodeSlug.slug).toBe('我的本体');
      expect(unicodeSlug.content).toMatch(/^ontology: new-ontology$/m);

      // Collision on a non-ASCII slug: the derived module key stays
      // grammar-valid instead of breaking requireValidContent.
      const unicodeSlugAgain = await createOntologyDocument({ displayName: 'X', slug: '我的本体' });
      expect(unicodeSlugAgain.slug).toBe('我的本体-2');
      expect(unicodeSlugAgain.content).toMatch(/^ontology: [A-Za-z_][A-Za-z0-9_.-]*$/m);
    });

    it('rejects an ontology whose name is already taken', async () => {
      await createOntologyDocument({ displayName: '2' });

      await expect(createOntologyDocument({ displayName: '2' })).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'An ontology named “2” already exists.',
      });
    });

    it('does not leave an ontology when an initial binding fails validation', async () => {
      await expect(createOntologyDocument({ content, bindingContent: 'binding: [broken' }))
        .rejects.toMatchObject({ status: 400, code: 'INVALID_CONTENT' });
      expect(await listOntologyDocuments()).toEqual([]);
      await expect(createOntologyDocument({ content })).resolves.toMatchObject({ revision: 1 });
    });

    it('rejects a duplicate name supplied through imported content', async () => {
      await createOntologyDocument({ displayName: 'Demo' });
      const duplicateImport = createEmptyOntologyYaml('Demo');

      await expect(
        createOntologyDocument({ content: duplicateImport, source: 'import' }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'An ontology named “Demo” already exists.',
      });
    });

    it('rejects renaming an ontology to a name already in use', async () => {
      await createOntologyDocument({ displayName: 'Order' });
      const target = await createOntologyDocument({ displayName: 'Product' });

      await expect(
        updateOntologyDocument(target.id, {
          content: createEmptyOntologyYaml('Order'),
          expectedRevision: target.revision,
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'An ontology named “Order” already exists.',
      });
    });

    it('allows renaming to an unused name and saving the current name', async () => {
      await createOntologyDocument({ displayName: 'Order' });
      const target = await createOntologyDocument({ displayName: 'Product' });

      const renamed = await updateOntologyDocument(target.id, {
        content: createEmptyOntologyYaml('Customer'),
        expectedRevision: target.revision,
      });
      expect(renamed.displayName).toBe('Customer');
      expect(renamed.ontologyKey).toBe('customer');

      // Saving again with the unchanged name must not conflict with itself.
      const saved = await updateOntologyDocument(target.id, {
        content: createEmptyOntologyYaml('Customer'),
        expectedRevision: renamed.revision,
      });
      expect(saved.displayName).toBe('Customer');
    });

    it('keeps a legacy duplicate name saveable until it is renamed', async () => {
      const first = await createOntologyDocument({ displayName: 'Order' });
      // Pre-fix rows could share a name; the migration path still inserts them.
      await upsertOntologyFromMigration({
        slug: 'legacy-order',
        content: createEmptyOntologyYaml('Order'),
      });

      const saved = await updateOntologyDocument(first.id, {
        content: first.content,
        expectedRevision: first.revision,
      });
      expect(saved.displayName).toBe('Order');
    });

    it('rejects applying content that renames onto an existing name', async () => {
      await createOntologyDocument({ displayName: 'Order' });
      const target = await createOntologyDocument({ displayName: 'Product' });

      await expect(
        applyOntologyVersion(target.id, {
          content: createEmptyOntologyYaml('Order'),
          expectedRevision: target.revision,
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        message: 'An ontology named “Order” already exists.',
      });
    });

    it('rejects a stale expectedRevision with REVISION_CONFLICT', async () => {
      const created = await createOntologyDocument({ content });

      await updateOntologyDocument(created.id, { content, expectedRevision: 99 }).then(
        () => expect.fail('expected a revision conflict'),
        (error: unknown) => {
          expect(error).toBeInstanceOf(OntologyDocumentError);
          if (error instanceof OntologyDocumentError) {
            expect(error.status).toBe(409);
            expect(error.code).toBe('REVISION_CONFLICT');
          }
        },
      );
    });

    it('apply pins appliedVersionNumber without bumping revision when content is unchanged', async () => {
      const created = await createOntologyDocument({ content });
      const updated = await updateOntologyDocument(created.id, {
        content,
        expectedRevision: 1,
        recordVersion: true,
      });

      expect(updated.revision).toBe(2);

      const applied = await applyOntologyVersion(created.id, {
        content,
        expectedRevision: 2,
      });

      expect(applied.appliedVersionNumber).toBe(1);
      expect(applied.revision).toBe(2);
    });

    it('records every successful legacy update, including a same-semver edit with recordVersion false', async () => {
      const created = await createOntologyDocument({ content });
      const first = await saveOntologyWithBinding(created.id, {
        expectedRevision: 1, binding: null, content, source: 'agent',
      });
      const updatedContent = content + '# edited through PUT\n';
      const updated = await updateOntologyDocument(created.id, {
        expectedRevision: first.ontology.revision, content: updatedContent, recordVersion: false,
      });
      expect(updated.revision).toBe(3);
      await expect(updateOntologyDocument(created.id, {
        content, expectedRevision: first.ontology.revision,
      })).rejects.toMatchObject({ status: 409 });
      const history = await listOntologyVersions(created.id);
      expect(history.versions.map(({ versionNumber, yamlVersion }) => [versionNumber, yamlVersion]))
        .toEqual([[2, '1.0.0'], [1, '1.0.0']]);
      expect(history.versions[0]).not.toHaveProperty('content');
      expect(history.head).toMatchObject({ versionNumber: 2, source: 'manual', content: updatedContent });
      expect((await getOntologyVersion(created.id, 1))?.content).toBe(content);
    });

    it('publishing without a binding records a version with no snapshot', async () => {
      const created = await createOntologyDocument({ content });
      const result = await saveOntologyWithBinding(
        created.id,
        { content, expectedRevision: created.revision, binding: null },
      );

      expect(result.binding).toBeNull();
      expect(result.version?.versionNumber).toBe(1);
      expect(result.version?.bindingSnapshot ?? null).toBeNull();
      expect(result.ontology.revision).toBe(created.revision + 1);

      const head = await getHeadOntologyVersion(created.id);
      expect(head?.bindingSnapshot ?? null).toBeNull();
    });

    it('rejects an empty binding before it can publish a snapshot', async () => {
      const created = await createOntologyDocument({ content });
      const bindingContent = [
        'binding: smoke.pg',
        'boundOntology: smoke.test',
        'boundOntologyVersion: 1.0.0',
        'datasources: {}',
        'classBindings: {}',
        'relationshipBindings: {}',
      ].join('\n');

      await expect(saveOntologyWithBinding(
        created.id,
        { content, expectedRevision: created.revision, binding: { content: bindingContent } },
      )).rejects.toMatchObject({ status: 400, code: 'INVALID_CONTENT' });

      expect(await getHeadOntologyVersion(created.id)).toBeNull();
    });

    it.each([undefined, null, '', '   '])('saves an agent version with no description (%j)', async (changeDescription) => {
      const created = await createOntologyDocument({ content });
      const { version } = await saveOntologyWithBinding(created.id, {
        content, binding: null, expectedRevision: created.revision, source: 'agent', changeDescription,
      });
      expect(version.changeDescription).toBeUndefined();
      expect(await getHeadOntologyVersion(created.id)).toMatchObject({ versionNumber: 1, source: 'agent' });
    });

    it('returns the supplied version description in history after a later save', async () => {
      const created = await createOntologyDocument({ content });
      const input = { content, binding: null, expectedRevision: created.revision, source: 'agent' as const };
      const result = await saveOntologyWithBinding(created.id, { ...input, changeDescription: '  Add order metrics  ' });
      expect(result.version.changeDescription).toBe('Add order metrics');
      expect((await listOntologyVersions(created.id)).versions[0].changeDescription).toBe('Add order metrics');

      const manual = await saveOntologyWithBinding(created.id, {
        content: content.replace('1.0.0', '1.0.1'), binding: null, expectedRevision: result.ontology.revision,
      });
      expect(manual.version).toMatchObject({ versionNumber: 2, yamlVersion: '1.0.1' });
      expect((await getHeadOntologyVersion(created.id))?.versionNumber).toBe(2);
      expect((await getOntologyVersion(created.id, 1))?.changeDescription).toBe('Add order metrics');
    });

    it('keeps an explicit author and clears a description', async () => {
      const created = await createOntologyDocument({ content, actorId: 'user-1' });
      expect(created.createdBy).toBe('user-1');
      expect(created.updatedBy).toBe('user-1');

      const edited = await updateOntologyDocument(created.id, {
        content,
        expectedRevision: 1,
      });

      expect(edited.updatedBy).toBe('user-1');
      expect(edited.description).toBe('');
    });

    it('delete renames the slug so it can be reused', async () => {
      const created = await createOntologyDocument({ content });
      await deleteOntologyDocument(created.id);

      const again = await createOntologyDocument({ content });

      expect(again.id).not.toBe(created.id);
      expect(again.slug).toBe(created.slug);
      expect(again.revision).toBe(1);
    });
  });
}

describeOntologyService('sqlite', initSqlite);

if (mongoUri !== '') {
  describeOntologyService('mongo', initMongo);
}
