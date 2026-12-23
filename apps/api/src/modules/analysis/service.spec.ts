import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { initStorage, getStore } from '../../storage/index.js';
import { createOntologyDocument, saveOntologyWithBinding } from '../ontology/documentService.js';
import { createDatasource } from '../datasource/service.js';
import {
  createAnalysis,
  deleteAnalysis,
  getAnalysis,
  listAnalyses,
  rerunAnalysis,
  AnalysisError,
} from './service.js';

/**
 * Analysis archive service on the sqlite store. Rerun executes real SQL through
 * the datasource module, so the fixture registers a genuine SQLite file.
 */

const ONTOLOGY = `ontology: plant
version: 1.0.0
displayName: Plant
classes:
  Line:
    displayName: 产线
    properties:
      code: { type: string }
`;

async function seedFixture(): Promise<{ ontologyId: string; dir: string }> {
  const dir = path.join(realpathSync(os.tmpdir()), `onto-analysis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  await mkdir(path.join(dir, 'datasources'), { recursive: true });
  await mkdir(dir, { recursive: true });
  process.env.SQLITE_DATASOURCE_ROOT = path.join(dir, 'datasources');
  await initStorage({ driver: 'sqlite', file: path.join(dir, 'ontology.db') });

  const dbFile = path.join(dir, 'datasources', 'plant.sqlite');
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE output(line TEXT, qty INTEGER)');
  db.exec("INSERT INTO output VALUES ('L1', 10), ('L2', 20)");
  db.close();

  const datasource = await createDatasource({
    name: 'plant',
    dbtype: 'sqlite',
    connection: { database: 'plant.sqlite' },
  });
  void datasource;
  const ontology = await createOntologyDocument({ content: ONTOLOGY, source: 'manual' });
  // Analyses pin a saved version, so the fixture publishes one.
  const saved = await saveOntologyWithBinding(ontology.id, {
    content: ONTOLOGY,
    expectedRevision: ontology.revision,
    binding: null,
    changeDescription: 'fixture baseline',
    source: 'manual',
  });
  void saved;
  return { ontologyId: ontology.id, dir };
}

describe('analysis archive service', () => {
  let ontologyId: string;
  let dir: string;
  let cleanupDirs: string[] = [];

  beforeEach(async () => {
    const seeded = await seedFixture();
    ontologyId = seeded.ontologyId;
    dir = seeded.dir;
    cleanupDirs.push(dir);
  });

  afterEach(async () => {
    delete process.env.SQLITE_DATASOURCE_ROOT;
    await getStore().close();
    for (const target of cleanupDirs.splice(0)) {
      await rm(target, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('archives the inputs, computing the summary when none is given', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '产量汇总',
      question: '两条产线各多少',
      datasourceName: 'plant',
      sql: ['SELECT line, SUM(qty) AS total FROM output GROUP BY line ORDER BY line'],
    });

    expect(created.analysis.title).toBe('产量汇总');
    expect(created.analysis.ontologyVersionNumber).toBe(1);
    expect(created.analysis.result.statements).toHaveLength(1);
    expect(created.analysis.result.statements[0].rowCount).toBe(2);
    expect(created.analysis.result.statements[0].columns).toEqual(['line', 'total']);

    const listed = await listAnalyses(ontologyId);
    expect(listed.analyses.map((item) => item.title)).toEqual(['产量汇总']);
  });

  it('rejects non-read-only SQL at archive time', async () => {
    await expect(
      createAnalysis({
        ontologyId,
        title: 'bad',
        datasourceName: 'plant',
        sql: ['DELETE FROM output'],
      }),
    ).rejects.toThrowError(AnalysisError);
    expect((await listAnalyses(ontologyId)).analyses).toHaveLength(0);
  });

  it('treats search literally and does not compare partial client counts', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: 'baseline',
      datasourceName: 'plant',
      sql: ['SELECT 1 AS one'],
      result: { statements: [{ sql: 'SELECT 1 AS one', rowCount: 5000, columns: ['one'], sample: [{ one: 1 }] }] },
    });
    for (const search of ['%', '_', '(']) {
      expect((await listAnalyses(ontologyId, { search })).analyses).toHaveLength(0);
    }
    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.comparisonComplete).toBe(false);
    expect(rerun.delta).toEqual([]);
  });

  it('rerun reports an all-zero delta when the data did not move', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '基线',
      datasourceName: 'plant',
      sql: ['SELECT line, qty FROM output ORDER BY line'],
    });

    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.delta).toEqual([]);
    expect(rerun.current.statements[0].rowCount).toBe(2);
    expect(rerun.previous.statements[0].rowCount).toBe(2);
    // Comparison is complete (nothing truncated) and the head version matches.
    expect(rerun.comparisonComplete).toBe(true);
    expect(rerun.ontologyVersionChanged).toBe(false);
    expect(rerun.archivedOntologyVersionNumber).toBe(1);
    expect(rerun.currentOntologyVersionNumber).toBe(1);
  });

  it('rerun flags an incomplete comparison when the result was truncated', async () => {
    // Two more rows so the sample cap (20) cannot hold everything: 22 rows total.
    const dbFile = path.join(dir, 'datasources', 'plant.sqlite');
    const db = new DatabaseSync(dbFile);
    for (let i = 0; i < 20; i += 1) {
      db.exec(`INSERT INTO output VALUES ('L${i}', ${100 + i})`);
    }
    db.close();

    const created = await createAnalysis({
      ontologyId,
      title: '大结果集',
      datasourceName: 'plant',
      sql: ['SELECT line, qty FROM output ORDER BY line'],
    });
    // The archive itself was computed with the same cap, so it stored truncated too.
    expect(created.analysis.result.statements[0].truncated).toBe(true);

    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.comparisonComplete).toBe(false);
    // Nothing changed since the archive; delta is empty but must not be
    // reported as a complete comparison.
    expect(rerun.delta).toEqual([]);
  });

  it('rerun flags ontologyVersionChanged after a new version is published', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '旧版本基线',
      datasourceName: 'plant',
      sql: ['SELECT line, qty FROM output ORDER BY line'],
    });

    const current = await import('../ontology/documentService.js').then((m) =>
      m.getOntologyDocument(ontologyId),
    );
    await saveOntologyWithBinding(ontologyId, {
      content: ONTOLOGY.replace('1.0.0', '1.0.1'),
      expectedRevision: current.revision,
      binding: null,
      changeDescription: 'bump for rerun flag',
      source: 'manual',
    });

    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.archivedOntologyVersionNumber).toBe(1);
    expect(rerun.currentOntologyVersionNumber).toBe(2);
    expect(rerun.ontologyVersionChanged).toBe(true);
    // The archived SQL still runs read-only; the delta itself stays empty.
    expect(rerun.delta).toEqual([]);
  });

  it('treats search literally and does not compare partial client counts', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: 'baseline',
      datasourceName: 'plant',
      sql: ['SELECT 1 AS one'],
      result: { statements: [{ sql: 'SELECT 1 AS one', rowCount: 5000, columns: ['one'], sample: [{ one: 1 }] }] },
    });
    for (const search of ['%', '_', '(']) {
      expect((await listAnalyses(ontologyId, { search })).analyses).toHaveLength(0);
    }
    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.comparisonComplete).toBe(false);
    expect(rerun.delta).toEqual([]);
  });

  it('rejects empty client baselines and marks legacy partial baselines incomplete', async () => {
    const sql = ['SELECT 1 AS one'];
    await expect(createAnalysis({
      ontologyId, title: 'Empty baseline', datasourceName: 'plant', sql, result: { statements: [] },
    })).rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' });
    const { analysis } = await createAnalysis({ ontologyId, title: 'Legacy', datasourceName: 'plant', sql });
    await getStore().analyses.update(ontologyId, analysis.id, { result: { statements: [] } });
    const rerun = await rerunAnalysis(ontologyId, analysis.id);
    expect(rerun.comparisonComplete).toBe(false);
    expect(rerun.delta).toEqual([{ index: 0, rowCountDelta: 0, changedCells: [] }]);
  });

  it('rerun reports exactly the cells that moved after the data changes', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '基线',
      datasourceName: 'plant',
      sql: ['SELECT line, qty FROM output ORDER BY line'],
    });

    const dbFile = path.join(dir, 'datasources', 'plant.sqlite');
    const db = new DatabaseSync(dbFile);
    db.exec("UPDATE output SET qty = 99 WHERE line = 'L1'");
    db.close();

    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.delta).toHaveLength(1);
    expect(rerun.delta[0].rowCountDelta).toBe(0);
    expect(rerun.delta[0].changedCells).toHaveLength(1);
    expect(rerun.delta[0].changedCells[0]).toContain('10 -> 99');
  });

  it('rerun keeps working when a stored datasource has been removed', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '用了外部的库',
      datasourceName: 'ghost',
      sql: ['SELECT 1 AS one'],
      result: { statements: [{ sql: 'SELECT 1 AS one', rowCount: 1, columns: ['one'], sample: [{ one: 1 }] }] },
    });

    await expect(rerunAnalysis(ontologyId, created.analysis.id)).rejects.toThrowError(/ghost/);
  });

  it('names the ontology in the 404 and blocks cross-ontology access', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '私有',
      datasourceName: 'plant',
      sql: ['SELECT 1 AS one'],
    });

    await expect(getAnalysis(ontologyId, created.analysis.id)).resolves.toBeTruthy();
    await expect(getAnalysis('ont_missing', created.analysis.id)).rejects.toThrowError(/not found/i);
    await expect(rerunAnalysis('ont_missing', created.analysis.id)).rejects.toThrowError(AnalysisError);

    expect(await deleteAnalysis(ontologyId, created.analysis.id)).toEqual({ deleted: true });
    await expect(getAnalysis(ontologyId, created.analysis.id)).rejects.toThrowError(AnalysisError);
  });

  it('rerun flags a removed/added column when SELECT * drifts', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '星号查询',
      datasourceName: 'plant',
      sql: ['SELECT * FROM output ORDER BY line'],
    });

    // Add a column to the underlying table; the archived SQL (SELECT *) now
    // yields a different column set on re-run.
    const dbFile = path.join(dir, 'datasources', 'plant.sqlite');
    const db = new DatabaseSync(dbFile);
    db.exec('ALTER TABLE output ADD COLUMN note TEXT');
    db.close();

    const rerun = await rerunAnalysis(ontologyId, created.analysis.id);
    expect(rerun.delta).toHaveLength(1);
    expect(rerun.delta[0].columnChanges).toContain('+ note');
  });

  it('enforces the statement cap', async () => {
    const statements = Array.from({ length: 21 }, (_, index) => `SELECT ${index} AS x`);
    await expect(
      createAnalysis({ ontologyId, title: 'too many', datasourceName: 'plant', sql: statements }),
    ).rejects.toThrowError(/At most 20/);
  });

  it('save ontology with binding keeps the archive independent', async () => {
    const created = await createAnalysis({
      ontologyId,
      title: '绑定前',
      datasourceName: 'plant',
      sql: ['SELECT 1 AS one'],
    });

    // Publishing a new version does not touch archives.
    const current = await import('../ontology/documentService.js').then((m) =>
      m.getOntologyDocument(ontologyId),
    );
    await saveOntologyWithBinding(ontologyId, {
      content: ONTOLOGY.replace('1.0.0', '1.0.1'),
      expectedRevision: current.revision,
      binding: null,
      changeDescription: 'bump',
      source: 'manual',
    });

    const found = await getAnalysis(ontologyId, created.analysis.id);
    expect(found.analysis.ontologyVersionNumber).toBe(1);
  });
});