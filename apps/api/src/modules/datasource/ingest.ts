import { mkdir, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { REPO_ROOT } from '../../storage/config.js';
import type { Request, RequestHandler } from 'express';
import {
  CSV_IMPORT_MAX_BYTES,
  CsvImportError,
  parseCsvImport,
  writeCsvImport,
} from '@ontology/shared/csvSqlite';
import { DatasourceError } from './types.js';
import { createDatasource } from './service.js';
import type { DatasourceInput } from './types.js';

/**
 * POST /datasources/import — turn an uploaded CSV into a read-only SQLite
 * datasource.
 *
 * The product lands in the existing `datasources` registry (`dbtype: 'sqlite'`),
 * so every probe/query path the platform already has applies unchanged. The file
 * is written to a temporary name and renamed into place, mirroring the practice
 * fixtures, so a crash never registers a half-written datasource.
 */

const ALLOWED_EXTENSIONS = ['.csv', '.txt'];

function csvError(res: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof CsvImportError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  if (error instanceof DatasourceError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  const message = error instanceof Error ? error.message : 'CSV import failed.';
  res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

function sqliteDatasourceRoot(): string {
  // Same rule `modules/datasource/sqlite.ts` uses: resolved from the repo root
  // (the API's own directory is three levels up from it), not from cwd.
  const configured = process.env.SQLITE_DATASOURCE_ROOT?.trim();
  return configured ? path.resolve(configured) : path.resolve(REPO_ROOT, 'data/datasources');
}

export function createCsvImportHandler(): RequestHandler {
  return async (req: Request, res) => {
    try {
      const raw = req.body;
      // Preserve support for hosts that already parsed text/csv as a string.
      const body =
        Buffer.isBuffer(raw)
          ? raw
          : typeof raw === 'string' && raw.length > 0
            ? Buffer.from(raw, 'utf8')
            : undefined;
      if (body === undefined) {
        throw new CsvImportError(
          'Send the CSV file as the request body with content-type text/csv.',
          400,
          'CSV_EMPTY',
        );
      }
      if (body.length > CSV_IMPORT_MAX_BYTES) {
        throw new CsvImportError(
          `The file exceeds the ${Math.round(CSV_IMPORT_MAX_BYTES / 1024 / 1024)} MiB limit.`,
          413,
          'CSV_TOO_LARGE',
        );
      }
      let fileName = String(req.headers['x-file-name'] ?? 'import.csv');
      try {
        fileName = decodeURIComponent(fileName);
      } catch {
        throw new CsvImportError('Invalid file name encoding.', 400, 'CSV_INVALID_FILENAME');
      }
      let content: string;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(body);
      } catch {
        throw new CsvImportError('Please save the CSV as UTF-8.', 400, 'CSV_INVALID_ENCODING');
      }
      const extension = path.extname(fileName).toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(extension)) {
        throw new CsvImportError(
          `Only ${ALLOWED_EXTENSIONS.join(' / ')} files are supported; save the sheet as CSV first.`,
          400,
          'CSV_UNSUPPORTED_EXTENSION',
        );
      }

      const plan = parseCsvImport({ fileName, content });

      const root = sqliteDatasourceRoot();
      const importsDir = path.join(root, 'imports');
      await mkdir(importsDir, { recursive: true });
      const stem = `${plan.table}-${Date.now()}-${randomBytes(3).toString('hex')}`;
      const finalFile = path.join(importsDir, `${stem}.sqlite`);
      const tempFile = path.join(importsDir, `.${stem}.writing`);

      try {
        writeCsvImport(plan, tempFile);
        await rename(tempFile, finalFile);
      } catch (error) {
        await rm(tempFile, { force: true }).catch(() => undefined);
        throw error;
      }
      if (!existsSync(finalFile)) {
        throw new CsvImportError('The imported database file did not land.', 500, 'CSV_WRITE_FAILED');
      }

      // The registered connection path is relative to the datasource root, which
      // is exactly what `resolveSqliteDatasourcePath` accepts.
      const relativeDatabase = path.relative(root, finalFile);
      const name = plan.table;
      const input: DatasourceInput = {
        name,
        description: `Imported from ${fileName} (${plan.rows.length} rows).`,
        dbtype: 'sqlite',
        connection: { database: relativeDatabase },
      };
      try {
        const datasource = await createDatasource(input).catch((error) => {
          if (!(error instanceof DatasourceError) || error.code !== 'CONFLICT') throw error;
          return createDatasource({ ...input, name: stem });
        });
        res.status(201).json({
          datasource,
          table: plan.table,
          rowCount: plan.rows.length,
          columnCount: plan.columns.length,
          skippedRows: plan.skippedRows,
        });
      } catch (error) {
        // Do not leave a registered-name collision pointing at an orphan file.
        await rm(finalFile, { force: true }).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      csvError(res, error);
    }
  };
}