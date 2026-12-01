import type { Model } from 'mongoose';
import type { IDatasource } from '@ontology/shared';
import type {
  DatasourceInsert,
  DatasourcePatch,
  DatasourceRecord,
  DatasourceRepo,
} from '../ports.js';
import { asMongoUnique, toDatasourceRecord, toSetUnset, type RawDoc } from './records.js';

export function createDatasourceRepo(model: Model<IDatasource>): DatasourceRepo {
  return {
    async listAllIds(): Promise<string[]> {
      // Mirrors `Model.find({}, { id: 1 })`: no sort, the caller only needs the
      // numeric maximum of the `data-source-NNN` pattern.
      const docs = await model.find({}, { id: 1 }).lean<RawDoc[]>();
      return docs.map((doc) => String(doc.id));
    },

    async list(): Promise<DatasourceRecord[]> {
      const docs = await model.find({}).sort({ id: 1 }).lean<RawDoc[]>();
      const out: DatasourceRecord[] = [];
      for (const doc of docs) {
        const record = toDatasourceRecord(doc);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<DatasourceRecord | null> {
      const doc = await model.findOne({ id }).lean<RawDoc>();
      return toDatasourceRecord(doc);
    },

    async findByName(name: string, exceptId?: string): Promise<DatasourceRecord | null> {
      const filter: Record<string, unknown> = { name };
      if (exceptId !== undefined) {
        filter.id = { $ne: exceptId };
      }
      const doc = await model.findOne(filter).lean<RawDoc>();
      return toDatasourceRecord(doc);
    },

    async insert(record: DatasourceInsert): Promise<DatasourceRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toDatasourceRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'name');
      }
    },

    async update(id: string, patch: DatasourcePatch): Promise<DatasourceRecord | null> {
      const doc = await model
        .findOneAndUpdate({ id }, toSetUnset(patch), { new: true })
        .lean<RawDoc>();
      return toDatasourceRecord(doc);
    },

    async markTestResult(id: string, status: string, lastCheckedAt: Date): Promise<void> {
      await model.updateOne({ id }, { $set: { status, lastCheckedAt } });
    },

    async remove(id: string): Promise<boolean> {
      const result = await model.deleteOne({ id });
      return result.deletedCount > 0;
    },
  };
}
