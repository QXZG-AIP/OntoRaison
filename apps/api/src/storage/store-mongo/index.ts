import mongoose, { type Schema } from 'mongoose';
import { isUniqueViolation } from '../errors.js';
import type { AuditRecord, Sequence, Storage } from '../ports.js';
import ontologySchema from './schemas/ontology.js';
import ontologyVersionSchema from './schemas/version.js';
import ontologyBindingSchema from './schemas/binding.js';
import datasourceSchema from './schemas/datasource.js';
import confirmationSchema from './schemas/confirmation.js';
import { createOntologyRepo } from './ontologyRepo.js';
import { createVersionRepo } from './versionRepo.js';
import { createBindingRepo } from './bindingRepo.js';
import { createDatasourceRepo } from './datasourceRepo.js';
import { createConfirmationRepo } from './confirmationRepo.js';

export type MongoConfig = {
  uri: string;
};

type VersionCounter = { _id: string; seq: number };

/**
 * Hands out version numbers with an atomic `$inc`. The `$max` first lifts the
 * counter to the highest stored version, so documents written before the
 * counter existed keep their numbers. `$max` never lowers it, so a stale read
 * is harmless.
 */
function createSequence(connection: mongoose.Connection): Sequence {
  const counters = connection.collection<VersionCounter>('ontology_version_counters');
  return {
    async allocate(key: string, floor: number): Promise<number> {
      try {
        await counters.updateOne({ _id: key }, { $max: { seq: floor } }, { upsert: true });
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        await counters.updateOne({ _id: key }, { $max: { seq: floor } });
      }
      const next = await counters.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { returnDocument: 'after' },
      );
      if (!next) {
        throw new Error(`Unable to allocate a version number for ${key}.`);
      }
      return next.seq;
    },
  };
}

/**
 * Awaiting index creation is what makes the sqlite/mongo contract equivalent
 * observable from the first write, but an index that cannot be built must never
 * block boot the way it never did before: mongoose used to report it as a
 * background warning only. Both shapes happen on real deployments — a collection
 * whose existing index carries different options, and a unique index over rows
 * that already violate it (`E11000 ... when attempting to build indexes`).
 * Warn and continue: the service layer still pre-checks those constraints, which
 * is exactly today's behaviour. A failing *connection* still aborts startup.
 */
async function createIndexesQuietly(
  name: string,
  model: { createIndexes(): Promise<unknown> },
): Promise<void> {
  try {
    await model.createIndexes();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `[ontology-platform] starting without the declared indexes on ${name}: ${message}`,
    );
  }
}

function ensureModel(name: string, schema: Schema): void {
  if (!mongoose.models[name]) {
    mongoose.model(name, schema);
  }
}

export async function createMongoStore(config: MongoConfig): Promise<Storage> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.uri);
  if (!mongoose.connection.db) {
    throw new Error(`Mongo connected without a database: ${config.uri}`);
  }

  ensureModel('Ontology', ontologySchema);
  ensureModel('OntologyVersion', ontologyVersionSchema);
  ensureModel('OntologyBinding', ontologyBindingSchema);
  ensureModel('Datasource', datasourceSchema);
  ensureModel('CaliberConfirmation', confirmationSchema);
  const ontologies = mongoose.models.Ontology;
  const versions = mongoose.models.OntologyVersion;
  const bindings = mongoose.models.OntologyBinding;
  const datasources = mongoose.models.Datasource;
  const confirmations = mongoose.models.CaliberConfirmation;
  // autoIndex builds indexes in the background, so a write issued right after
  // connect could land before a unique index exists and be accepted. Await
  // creation so uniqueness is enforced from the first statement, like SQLite.
  await Promise.all([
    createIndexesQuietly('ontologies', ontologies),
    createIndexesQuietly('ontology_versions', versions),
    createIndexesQuietly('ontology_bindings', bindings),
    createIndexesQuietly('datasources', datasources),
    createIndexesQuietly('ontology_confirmations', confirmations),
  ]);

  const audits = mongoose.connection.collection<AuditRecord & { _id: string }>('ontology_numeric_audits');
  await audits.createIndex({ owner: 1, createdAt: -1 });
  return {
    driver: 'mongo',
    audits: {
      async put(record) {
        const _id = record.owner + ':' + record.id;
        await audits.updateOne({ _id }, { $setOnInsert: { _id, ...record } }, { upsert: true });
      },
      async list(owner) {
        return audits.find({ owner }, { projection: { _id: 0, owner: 0, payload: 0 } })
          .sort({ createdAt: -1 }).limit(100).toArray();
      },
      async get(owner, id) {
        return audits.findOne({ _id: owner + ':' + id, owner }, { projection: { _id: 0 } });
      },
    },
    ontologies: createOntologyRepo(ontologies),
    versions: createVersionRepo(versions),
    sequence: createSequence(mongoose.connection),
    bindings: createBindingRepo(bindings),
    datasources: createDatasourceRepo(datasources),
    confirmations: createConfirmationRepo(confirmations),
    close: async (): Promise<void> => {
      await mongoose.disconnect();
    },
  };
}
