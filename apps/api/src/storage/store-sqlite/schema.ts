import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Tables mirror the mongo collections one-to-one. Nested documents (`stats`,
 * `products`, `connection`) live in JSON text columns: every reader goes
 * through the repository mappers, and the list query needs `products` while
 * never touching `content`.
 */
export const DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS ontologies(
    id TEXT PRIMARY KEY, slug TEXT NOT NULL, display_name TEXT NOT NULL, ontology_key TEXT NOT NULL,
    version TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', content TEXT NOT NULL,
    content_bytes INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1, applied_version_number INTEGER,
    stats TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'manual', products TEXT NOT NULL DEFAULT '[]',
    deleted_at TEXT, created_by TEXT, updated_by TEXT, tenant_id TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_ontologies_slug ON ontologies(slug) WHERE deleted_at IS NULL',
  'CREATE INDEX IF NOT EXISTS ix_ontologies_updated_at ON ontologies(updated_at DESC)',
  `CREATE TABLE IF NOT EXISTS ontology_versions(
    id TEXT PRIMARY KEY, ontology_id TEXT NOT NULL, version_number INTEGER NOT NULL,
    change_description TEXT, published_version TEXT, content TEXT NOT NULL, products TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual', binding_snapshot TEXT,
    created_by TEXT, created_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_versions_ontology_number ON ontology_versions(ontology_id, version_number)',
  'CREATE TABLE IF NOT EXISTS ontology_version_counters(k TEXT PRIMARY KEY, seq INTEGER NOT NULL)',
  `CREATE TABLE IF NOT EXISTS ontology_bindings(
    id TEXT PRIMARY KEY, ontology_id TEXT NOT NULL, binding_key TEXT NOT NULL, bound_ontology TEXT NOT NULL,
    bound_ontology_version TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', content TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1, deleted_at TEXT, created_by TEXT, updated_by TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_bindings_key ON ontology_bindings(ontology_id, binding_key) WHERE deleted_at IS NULL',
  `CREATE TABLE IF NOT EXISTS datasources(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, dbtype TEXT NOT NULL,
    connection TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'untested', last_checked_at TEXT,
    tenant_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_datasources_name ON datasources(name)',
  `CREATE TABLE IF NOT EXISTS ontology_confirmations(
    id TEXT PRIMARY KEY, ontology_id TEXT NOT NULL, unit_id TEXT NOT NULL,
    anchor TEXT NOT NULL, statement TEXT NOT NULL, impact TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'inferred', worth TEXT NOT NULL,
    user_quote TEXT, confirmed_at TEXT, source_session TEXT, revision INTEGER NOT NULL DEFAULT 0,
    orphaned_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_confirmations_ontology_unit ON ontology_confirmations(ontology_id, unit_id)',
  'CREATE INDEX IF NOT EXISTS ix_confirmations_ontology ON ontology_confirmations(ontology_id)',
  `CREATE TABLE IF NOT EXISTS ontology_analyses(
    id TEXT PRIMARY KEY, ontology_id TEXT NOT NULL, title TEXT NOT NULL, question TEXT NOT NULL DEFAULT '',
    ontology_version_number INTEGER NOT NULL, binding_id TEXT, datasource_name TEXT NOT NULL,
    sql_json TEXT NOT NULL, result_json TEXT NOT NULL, created_by TEXT, deleted_at TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_analyses_ontology_title ON ontology_analyses(ontology_id, title) WHERE deleted_at IS NULL',
  'CREATE INDEX IF NOT EXISTS ix_analyses_ontology ON ontology_analyses(ontology_id)',
];

/**
 * Columns added after a database file was first created. `CREATE TABLE IF NOT
 * EXISTS` leaves an existing file alone, so publishing (version snapshots)
 * would otherwise fail on every store opened before these fields existed.
 */
const ADDED_COLUMNS: readonly { table: string; column: string; type: string }[] = [
  { table: 'ontology_versions', column: 'published_version', type: 'TEXT' },
  { table: 'ontology_versions', column: 'change_description', type: 'TEXT' },
  { table: 'ontology_versions', column: 'binding_snapshot', type: 'TEXT' },
];

function addMissingColumns(db: DatabaseSync): void {
  for (const { table, column, type } of ADDED_COLUMNS) {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name?: unknown }[];
    if (!rows.some((row) => row.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }
}

/**
 * Opens a file-backed database with the pragmas writers need, then applies the
 * schema. `busy_timeout` is what makes a concurrent writer wait instead of
 * failing with SQLITE_BUSY.
 */
export function openSqliteDb(file: string): DatabaseSync {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');
  for (const statement of DDL) {
    db.exec(statement);
  }
  addMissingColumns(db);
  return db;
}

/**
 * Single entry point for handing out monotonic version numbers.
 *
 * Three binds of the same floor: the insert branch must honour the floor too,
 * or a missing counter row restarts numbering at 1 and collides with versions
 * already stored — the exact case mongo's `$max` before `$inc` protects.
 */
export function allocateSequence(db: DatabaseSync, key: string, floor: number): number {
  const row = db
    .prepare(
      `INSERT INTO ontology_version_counters(k, seq) VALUES(?, ? + 1)
       ON CONFLICT(k) DO UPDATE SET seq = max(seq, ?) + 1
       RETURNING seq`,
    )
    .get(key, floor, floor);
  if (!row) {
    throw new Error(`Unable to allocate a version number for ${key}.`);
  }
  return Number(row.seq);
}
