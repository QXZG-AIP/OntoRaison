import type { Model } from 'mongoose';
import type { IOntologyBinding } from '@ontology/shared';
import type { BindingInsert, BindingPatch, BindingRecord, BindingRepo } from '../ports.js';
import { asMongoUnique, toBindingRecord, toSetUnset, type RawDoc } from './records.js';

const LIVE = { deletedAt: null };

export function createBindingRepo(model: Model<IOntologyBinding>): BindingRepo {
  return {
    async list(ontologyId: string): Promise<BindingRecord[]> {
      const docs = await model
        .find({ ...LIVE, ontologyId })
        .sort({ createdAt: 1 })
        .lean<RawDoc[]>();
      const out: BindingRecord[] = [];
      for (const doc of docs) {
        const record = toBindingRecord(doc);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(ontologyId: string, bindingId: string): Promise<BindingRecord | null> {
      const doc = await model
        .findOne({ ...LIVE, id: bindingId, ontologyId })
        .lean<RawDoc>();
      return toBindingRecord(doc);
    },

    async findClash(
      ontologyId: string,
      bindingKey: string,
      exceptId?: string,
    ): Promise<{ id: string } | null> {
      const filter: Record<string, unknown> = { ...LIVE, ontologyId, bindingKey };
      if (exceptId !== undefined) {
        filter.id = { $ne: exceptId };
      }
      const doc = await model.findOne(filter, { id: 1 }).lean<RawDoc>();
      return doc ? { id: String(doc.id) } : null;
    },

    async insert(record: BindingInsert): Promise<BindingRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toBindingRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'ontologyId+bindingKey');
      }
    },

    async update(bindingId: string, patch: BindingPatch): Promise<BindingRecord | null> {
      const doc = await model
        .findOneAndUpdate({ id: bindingId }, toSetUnset(patch), { new: true })
        .lean<RawDoc>();
      return toBindingRecord(doc);
    },

    async updateIfRevision(
      bindingId: string,
      expectedRevision: number,
      patch: BindingPatch,
    ): Promise<BindingRecord | null> {
      const doc = await model
        .findOneAndUpdate(
          { id: bindingId, revision: expectedRevision },
          toSetUnset(patch),
          { new: true },
        )
        .lean<RawDoc>();
      return toBindingRecord(doc);
    },

    async softDelete(bindingId: string, deletedAt: Date): Promise<boolean> {
      const result = await model.updateOne({ id: bindingId }, { $set: { deletedAt } });
      return result.modifiedCount > 0;
    },
  };
}
