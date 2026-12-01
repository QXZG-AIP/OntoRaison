import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { planRegistration, seedPracticeDatabase } from './practice-database.mjs';

const cases = [
  ['ecom-channel-review', 'orders', 1440],
  ['assembly-line-sim', 'station_shift_stats', 200],
];

for (const [name, table, count] of cases) {
  test(`${name} creates a fresh SQLite fixture and can reseed it`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ontology-case-'));
    t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
    const file = path.join(dir, 'examples', name + '.sqlite');
    const source = fileURLToPath(new URL('./' + name + '/', import.meta.url));
    for (const run of [1, 2]) {
      seedPracticeDatabase(file, source);
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        assert.equal(db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total, count, `run ${run}`);
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      } finally {
        db.close();
      }
    }
  });
}

test('migrates the previous bundled connection in place and protects custom same-name connections', () => {
  const legacy = { database: 'ecom_sim', port: 55433 };
  const target = { connection: { database: 'examples/ecom-channel-review.sqlite' } };
  const old = { dbtype: 'postgresql', connection: { host: '127.0.0.1', ...legacy } };
  assert.equal(planRegistration(undefined, target, legacy), 'create');
  assert.equal(planRegistration({ ...target, dbtype: 'sqlite' }, target, legacy), 'reuse');
  assert.equal(planRegistration(old, target, legacy), 'migrate');
  assert.equal(planRegistration({ ...old, connection: { ...old.connection, host: 'warehouse' } }, target, legacy), 'conflict');
  assert.equal(planRegistration({ dbtype: 'sqlite', connection: { database: 'custom.sqlite' } }, target, legacy), 'conflict');
});
