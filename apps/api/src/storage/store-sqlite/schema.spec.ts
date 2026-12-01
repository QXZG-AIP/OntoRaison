import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openSqliteDb } from './schema.js';
import { createSqliteStore } from './index.js';

const dirs: string[] = [];
const connections: DatabaseSync[] = [];

async function freshFile(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'onto-sqlite-'));
  dirs.push(dir);
  return path.join(dir, 'ontology.db');
}

function track(db: DatabaseSync): DatabaseSync {
  connections.push(db);
  return db;
}

afterEach(async () => {
  for (const db of connections.splice(0)) {
    db.close();
  }
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('sqlite schema', () => {
  it('applies the schema idempotently to the same file', async () => {
    const file = await freshFile();
    track(openSqliteDb(file));

    expect(() => track(openSqliteDb(file))).not.toThrow();
  });

  it('opens with WAL and a busy_timeout that survives concurrent writers', async () => {
    const db = track(openSqliteDb(await freshFile()));

    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal');
    expect(Number(db.prepare('PRAGMA busy_timeout').get()?.timeout)).toBeGreaterThanOrEqual(5000);
  });

  it('creates every collection table and its declared indexes', async () => {
    const db = track(openSqliteDb(await freshFile()));
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','index')")
      .all()
      .map((row) => String(row.name));

    expect(names).toEqual(
      expect.arrayContaining([
        'ontologies',
        'ontology_versions',
        'ontology_version_counters',
        'ontology_bindings',
        'datasources',
        'ux_ontologies_slug',
        'ix_ontologies_updated_at',
        'ux_versions_ontology_number',
        'ux_bindings_key',
        'ux_datasources_name',
      ]),
    );
  });

  it('keeps the ontology slug index partial so a deleted slug is reusable', async () => {
    const db = track(openSqliteDb(await freshFile()));

    const sql = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='ux_ontologies_slug'")
      .get()?.sql;

    expect(String(sql)).toMatch(/WHERE deleted_at IS NULL/i);
  });

  it('reopening the same file keeps stored rows', async () => {
    const file = await freshFile();
    const first = await createSqliteStore({ file });
    await first.ontologies.insert({
      id: 'ont_1',
      slug: 's-1',
      displayName: 'Reopen',
      ontologyKey: 'reopen',
      version: '1.0.0',
      description: '',
      content: 'ontology: reopen\n',
      contentBytes: 17,
      revision: 1,
      appliedVersionNumber: null,
      stats: { classCount: 0, relationshipCount: 0 },
      source: 'manual',
      products: [],
      deletedAt: null,
    });
    await first.close();

    const second = await createSqliteStore({ file });
    expect((await second.ontologies.list()).map((row) => row.id)).toEqual(['ont_1']);
    await second.close();
  });
});
