import { execFile } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { REPO_ROOT, resolveSqliteFile } from '../../storage/config.js';
import { toQueryResult, type DbObjectName, type DbTableColumn, type QueryResultSet } from './dialects.js';
import { DatasourceError } from './types.js';

function isWithin(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' &&
    !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function outsideRoot(): DatasourceError {
  return new DatasourceError('SQLite file must be inside the API data/datasources directory or SQLITE_DATASOURCE_ROOT.', 400, 'INVALID_INPUT');
}

export function resolveSqliteDatasourceRoot(): string {
  return path.resolve(REPO_ROOT, process.env.SQLITE_DATASOURCE_ROOT?.trim() || 'data/datasources');
}

export function resolveSqliteDatasourcePath(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new DatasourceError('SQLite database file path is required.', 400, 'INVALID_INPUT');
  }
  const root = resolveSqliteDatasourceRoot();
  const file = path.resolve(root, value.trim());
  if (!isWithin(root, file)) {
    throw outsideRoot();
  }
  return file;
}

function existingSqliteFile(value: string): string {
  const file = resolveSqliteDatasourcePath(value);
  let realRoot: string;
  let realFile: string;
  try {
    realRoot = realpathSync(resolveSqliteDatasourceRoot());
    realFile = realpathSync(file);
  } catch {
    throw new DatasourceError('SQLite database file does not exist or cannot be read by the API.', 400, 'INVALID_INPUT');
  }
  if (!isWithin(realRoot, realFile)) {
    throw outsideRoot();
  }
  const fileStat = statSync(realFile);
  if (!fileStat.isFile()) {
    throw new DatasourceError('SQLite database path must point to a regular file.', 400, 'INVALID_INPUT');
  }
  const storageStat = statSync(resolveSqliteFile(process.env), { throwIfNoEntry: false });
  if (storageStat && fileStat.dev === storageStat.dev && fileStat.ino === storageStat.ino) {
    throw new DatasourceError('The platform storage database cannot be used as a datasource.', 400, 'INVALID_INPUT');
  }
  return realFile;
}

function withSqlite<T>(file: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(existingSqliteFile(file), { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    return read(db);
  } finally {
    db.close();
  }
}

export function sqliteTest(file: string): void {
  withSqlite(file, (db) => db.prepare('SELECT count(*) FROM sqlite_schema').get());
}

export function sqliteNamespace(namespace: string | undefined): string {
  if (namespace && namespace.toLowerCase() !== 'main') {
    throw new DatasourceError('SQLite datasources support the main schema.', 400, 'INVALID_INPUT');
  }
  return 'main';
}

function objects(db: DatabaseSync, kind: 'table' | 'view'): DbObjectName[] {
  return db.prepare(
    "SELECT 'main' AS namespace, name FROM sqlite_schema WHERE type = ? AND name NOT GLOB 'sqlite_*' ORDER BY name",
  ).all(kind).map((row) => ({ namespace: String(row.namespace), name: String(row.name) }));
}

function columns(db: DatabaseSync, name: string): DbTableColumn[] {
  const rows = db.prepare(
    'SELECT name, type, pk, "notnull" AS required FROM pragma_table_xinfo(?, ?) WHERE hidden <> 1 ORDER BY cid',
  ).all(name, 'main');
  const primaryCount = rows.filter((row) => Number(row.pk) > 0).length;
  return rows.map((row) => {
    const type = String(row.type).toLowerCase();
    const primary = Number(row.pk) > 0;
    const rowId = primary && primaryCount === 1 && type === 'integer';
    return { name: String(row.name), type, primary, nullable: !row.required && !rowId };
  });
}

export function sqliteObjects(file: string, kind: 'table' | 'view', namespace?: string): DbObjectName[] {
  sqliteNamespace(namespace);
  return withSqlite(file, (db) => objects(db, kind));
}

export function sqliteColumns(file: string, object: string, namespace?: string): DbTableColumn[] {
  sqliteNamespace(namespace);
  return withSqlite(file, (db) => columns(db, object));
}

export function sqliteSchema(file: string) {
  return withSqlite(file, (db) => objects(db, 'table').map(({ name }) => ({
    name, columns: columns(db, name).map(({ name: column, type, primary }) => ({ name: column, type, primary })),
  })));
}

// Keep arbitrary SQL off the API event loop. A child can be stopped even while
// SQLite is executing native code. Use stdin so SQL stays out of argv.
const QUERY_PROGRAM = `
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { file, sql, limit } = JSON.parse(readFileSync(0, 'utf8'));
const db = new DatabaseSync(file, { readOnly: true });
try {
  db.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON');
  const statement = db.prepare(sql);
  const declared = statement.columns?.().map(({name, type}) => ({name, type: type?.toLowerCase() ?? ''}));
  statement.setReadBigInts(true);
  const rows = [];
  for (const row of statement.iterate()) {
    rows.push(row);
    if (rows.length > limit) break;
  }
  const columns = declared ?? Object.keys(rows[0] ?? {}).map((name) => ({name, type: ''}));
  const safeValue = (_, value) => {
    if (typeof value === 'bigint') {
      const number = Number(value);
      return Number.isSafeInteger(number) ? number : value.toString();
    }
    return value instanceof Uint8Array ? Buffer.from(value).toString('base64') : value;
  };
  process.stdout.write(JSON.stringify({columns, rows}, safeValue));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
`;

export function sqliteQuery(
  file: string,
  sql: string,
  opts: { limit: number; timeoutMs: number; namespace?: string },
): Promise<QueryResultSet> {
  sqliteNamespace(opts.namespace);
  const input = JSON.stringify({ file: existingSqliteFile(file), sql, limit: opts.limit });
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ['-e', QUERY_PROGRAM], {
      timeout: opts.timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    }, (error, stdout, stderr) => {
      if (error) {
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          reject(new Error('SQLite query results are too large. Use a smaller limit or select fewer columns.'));
        } else {
          reject(new Error(error.killed ? 'SQLite query timed out.' : (stderr.trim() || 'SQLite query failed.')));
        }
        return;
      }
      try {
        const { columns: metadata, rows } = JSON.parse(stdout) as Pick<QueryResultSet, 'columns' | 'rows'>;
        resolve(toQueryResult(metadata, rows, opts.limit));
      } catch (cause) {
        reject(cause);
      }
    });
    child.stdin?.on('error', () => { /* The exit callback reports a startup failure. */ });
    child.stdin?.end(input);
  });
}
