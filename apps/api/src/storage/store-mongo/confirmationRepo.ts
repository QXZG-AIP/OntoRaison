import type { Model } from 'mongoose';
import type { ICaliberConfirmation } from '@ontology/shared';
import type {
  ConfirmationInsert,
  ConfirmationPatch,
  ConfirmationRecord,
  ConfirmationRepo,
} from '../ports.js';
import { asMongoUnique, toConfirmationRecord, toSetUnset, type RawDoc } from './records.js';

export function createConfirmationRepo(model: Model<ICaliberConfirmation>): ConfirmationRepo {
  return {
    async listByOntology(
      ontologyId: string,
      includeOrphaned = false,
    ): Promise<ConfirmationRecord[]> {
      const filter: Record<string, unknown> = { ontologyId };
      if (!includeOrphaned) {
        // `null` matches both an explicit null and a missing field, so a row is
        // live until something writes `orphanedAt`.
        filter.orphanedAt = null;
      }
      const docs = await model.find(filter).sort({ unitId: 1 }).lean<RawDoc[]>();
      const out: ConfirmationRecord[] = [];
      for (const doc of docs) {
        const record = toConfirmationRecord(doc);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<ConfirmationRecord | null> {
      const doc = await model.findOne({ id }).lean<RawDoc>();
      return toConfirmationRecord(doc);
    },

    async findByUnit(ontologyId: string, unitId: string): Promise<ConfirmationRecord | null> {
      const doc = await model.findOne({ ontologyId, unitId }).lean<RawDoc>();
      return toConfirmationRecord(doc);
    },

    async insert(record: ConfirmationInsert): Promise<ConfirmationRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toConfirmationRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'unitId');
      }
    },

    async update(id: string, patch: ConfirmationPatch): Promise<ConfirmationRecord | null> {
      const doc = await model
        .findOneAndUpdate({ id }, toSetUnset(patch), { new: true })
        .lean<RawDoc>();
      return toConfirmationRecord(doc);
    },

    async orphanMissing(
      ontologyId: string,
      keepUnitIds: string[],
      orphanedAt: Date,
    ): Promise<number> {
      const filter: Record<string, unknown> = { ontologyId, orphanedAt: null };
      // An empty keep list means "no unit survived this sync", so every live row
      // is orphaned — `$nin: []` would instead match nothing.
      if (keepUnitIds.length > 0) {
        filter.unitId = { $nin: keepUnitIds };
      }
      const result = await model.updateMany(filter, { $set: { orphanedAt } });
      return result.modifiedCount;
    },
  };
}
