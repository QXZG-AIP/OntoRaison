import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { CsvImportError, parseCsvImport } from '@ontology/shared/csvSqlite';
import { redactSecrets, type AolDbClient } from './client.js';

/**
 * `aol-db import <file.csv>` — turn a CSV into a read-only SQLite datasource.
 *
 * The upload goes through the platform's `POST /datasources/import` — the same
 * endpoint the editor uses — so the SQLite file is always written by the API
 * process into **its own** datasource root. Writing the file locally instead
 * would land it in the CLI's guess of the root, which diverges from the API's
 * under project installs (`--data-dir`), leaving a registered datasource that
 * cannot be opened. Parsing is still validated client-side first so obvious
 * CSV errors fail before any upload.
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
    content = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(filePath));
  } catch (error) {
    return {
      ok: false,
      code: 'FILE_NOT_READABLE',
      message: error instanceof Error ? redactSecrets(error.message) : 'Could not read the file.',
    };
  }

  const fileName = path.basename(filePath);
  try {
    // Client-side pre-validation: catch obvious CSV errors before uploading.
    parseCsvImport({ fileName, content });
  } catch (error) {
    const code = error instanceof CsvImportError ? error.code : 'CSV_PARSE_FAILED';
    return {
      ok: false,
      code,
      message: error instanceof Error ? error.message : 'Could not parse the CSV.',
    };
  }

  try {
    const result = (await client.uploadCsv(fileName, content)) as {
      datasource: { id: string; name: string };
      table: string;
      rowCount: number;
      columnCount: number;
      skippedRows: number;
    };
    return {
      ok: true,
      datasourceId: result.datasource.id,
      datasourceName: result.datasource.name,
      table: result.table,
      rowCount: result.rowCount,
      columnCount: result.columnCount,
      skippedRows: result.skippedRows,
    };
  } catch (error) {
    return {
      ok: false,
      code: 'IMPORT_REGISTRATION_FAILED',
      message: error instanceof Error ? redactSecrets(error.message) : 'Registration failed.',
    };
  }
}