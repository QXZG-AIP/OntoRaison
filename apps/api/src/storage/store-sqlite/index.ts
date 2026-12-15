import type { AuditRecord, AuditSummary, Storage } from '../ports.js';
import { allocateSequence, openSqliteDb } from './schema.js';
import { createOntologyRepo } from './ontologyRepo.js';
import { createVersionRepo } from './versionRepo.js';
import { createBindingRepo } from './bindingRepo.js';
import { createDatasourceRepo } from './datasourceRepo.js';
import { createConfirmationRepo } from './confirmationRepo.js';

export type SqliteConfig = {
  /** Path to the database file; the parent directory is created if missing. */
  file: string;
};

export async function createSqliteStore(config: SqliteConfig): Promise<Storage> {
  const db = openSqliteDb(config.file);
  return {
    driver: 'sqlite',
    audits: {
      async put(r) {
        db.prepare(`INSERT INTO numeric_audits(owner,id,title,createdAt,source,count,payload)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO NOTHING`)
          .run(r.owner, r.id, r.title, r.createdAt, r.source, r.count, r.payload);
      },
      async list(owner) {
        return db.prepare(`SELECT id,title,createdAt,source,count FROM numeric_audits
          WHERE owner=? ORDER BY createdAt DESC LIMIT 100`).all(owner) as AuditSummary[];
      },
      async get(owner, id) {
        return db.prepare('SELECT * FROM numeric_audits WHERE owner=? AND id=?')
          .get(owner, id) as AuditRecord | undefined ?? null;
      },
    },
    ontologies: createOntologyRepo(db),
    versions: createVersionRepo(db),
    sequence: {
      allocate: async (key: string, floor: number): Promise<number> =>
        allocateSequence(db, key, floor),
    },
    bindings: createBindingRepo(db),
    datasources: createDatasourceRepo(db),
    confirmations: createConfirmationRepo(db),
    close: async (): Promise<void> => {
      db.close();
    },
  };
}
