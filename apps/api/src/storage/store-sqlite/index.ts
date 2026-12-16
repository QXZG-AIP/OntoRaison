import type { Storage } from '../ports.js';
import { allocateSequence, openSqliteDb } from './schema.js';
import { createOntologyRepo } from './ontologyRepo.js';
import { createVersionRepo } from './versionRepo.js';
import { createBindingRepo } from './bindingRepo.js';
import { createDatasourceRepo } from './datasourceRepo.js';
import { createConfirmationRepo } from './confirmationRepo.js';
import { createAnalysisRepo } from './analysisRepo.js';

export type SqliteConfig = {
  /** Path to the database file; the parent directory is created if missing. */
  file: string;
};

export async function createSqliteStore(config: SqliteConfig): Promise<Storage> {
  const db = openSqliteDb(config.file);
  return {
    driver: 'sqlite',
    ontologies: createOntologyRepo(db),
    versions: createVersionRepo(db),
    sequence: {
      allocate: async (key: string, floor: number): Promise<number> =>
        allocateSequence(db, key, floor),
    },
    bindings: createBindingRepo(db),
    datasources: createDatasourceRepo(db),
    confirmations: createConfirmationRepo(db),
    analyses: createAnalysisRepo(db),
    close: async (): Promise<void> => {
      db.close();
    },
  };
}
