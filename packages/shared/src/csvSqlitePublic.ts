/**
 * Node-only re-export of the CSV import module.
 *
 * The web bundle imports `@ontology/shared` (the root barrel) and must never
 * pull `node:sqlite`, so `csvSqlite.ts` stays out of the barrel. Node callers
 * (API ingest, aol-db CLI) import through this file — or directly from
 * `@ontology/shared/csvSqlite` — and get identical types.
 */
export {
  CSV_IMPORT_MAX_BYTES,
  CSV_IMPORT_MAX_COLUMNS,
  CSV_IMPORT_MAX_ROWS,
  CsvImportError,
  csvTableName,
  parseCsvImport,
  splitCsvLine,
  writeCsvImport,
} from './csvSqlite.js';
export type { CsvImportInput, CsvImportPlan } from './csvSqlite.js';
