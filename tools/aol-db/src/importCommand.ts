import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CsvImportError, parseCsvImport, writeCsvImport } from '@ontology/shared/csvSqlite';
import { redactSecrets, type AolDbClient } from './client.js';

/**
 * `aol-db import <file.csv>` — turn a CSV into a read-only SQLite datasource.
 *
 * Parsing, type inference and the SQLite write come from `@ontology/shared`, the
 * exact code the API upload endpoint runs, so CLI and API produce the same
 * database for the same file. The file is written under a temporary name and
 * renamed into place; registration goes through the platform endpoint the
 * editor already uses. A failed registration removes the file again, so no
 * orphan datasource is left behind.
 */

export type ImportOutcome =
  | {
      ok: true;
      datasourceId: string;
      datasourceName: string;
      table: string;
      rowCount: number;
      columnCount: number;
      skippedRows: number;
    }
  | { ok: false; code: string; message: string };

/** Mirrors the API's rule: the datasource root, resolved from the repo root. */
export function csvDatasourceRoot(env: NodeJS.ProcessEnv): string {
  const configured = env.SQLITE_DATASOURCE_ROOT?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  // tools/aol-db/src/importCommand.ts → repo root is three levels up.
  const here = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(here), '../../..', 'data/datasources');
}

export async function runCsvImport(
  filePath: string,
  client: AolDbClient,
  env: NodeJS.ProcessEnv,
): Promise<ImportOutcome> {
  const extension = path.extname(filePath).toLowerCase();
  if (extension !== '.csv' && extension !== '.txt') {
    return {
      ok: false,
      code: 'USAGE',
      message: 'import supports .csv / .txt files; save the sheet as CSV first',
    };
  }
  let content: string;
  try {
    content = await readFile(filePath, 'utf8');
  } catch (error) {
    return {
      ok: false,
      code: 'FILE_NOT_READABLE',
      message: error instanceof Error ? redactSecrets(error.message) : 'Could not read the file.',
    };
  }

  const fileName = path.basename(filePath);
  let plan: ReturnType<typeof parseCsvImport>;
  try {
    plan = parseCsvImport({ fileName, content });
  } catch (error) {
    const code = error instanceof CsvImportError ? error.code : 'CSV_PARSE_FAILED';
    return {
      ok: false,
      code,
      message: error instanceof Error ? error.message : 'Could not parse the CSV.',
    };
  }

  const root = csvDatasourceRoot(env);
  const importsDir = path.join(root, 'imports');
  await mkdir(importsDir, { recursive: true });
  const stem = `${plan.table}-${Date.now()}`;
  const finalFile = path.join(importsDir, `${stem}.sqlite`);
  const tempFile = path.join(importsDir, `.${stem}.writing`);

  try {
    writeCsvImport(plan, tempFile);
    await rename(tempFile, finalFile);
  } catch (error) {
    await rm(tempFile, { force: true }).catch(() => undefined);
    return {
      ok: false,
      code: 'CSV_WRITE_FAILED',
      message: error instanceof Error ? error.message : 'Could not write the SQLite file.',
    };
  }

  const relativeDatabase = path.relative(root, finalFile);
  try {
    const datasource = await client.createDatasource({
      name: plan.table,
      description: `Imported from ${fileName} (${plan.rows.length} rows).`,
      dbtype: 'sqlite',
      connection: { database: relativeDatabase },
    });
    return {
      ok: true,
      datasourceId: datasource.id,
      datasourceName: datasource.name,
      table: plan.table,
      rowCount: plan.rows.length,
      columnCount: plan.columns.length,
      skippedRows: plan.skippedRows,
    };
  } catch (error) {
    await rm(finalFile, { force: true }).catch(() => undefined);
    return {
      ok: false,
      code: 'IMPORT_REGISTRATION_FAILED',
      message: error instanceof Error ? redactSecrets(error.message) : 'Registration failed.',
    };
  }
}