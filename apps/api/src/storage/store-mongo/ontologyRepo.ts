import type { Model } from 'mongoose';
import type { IOntology } from '@ontology/shared';
import type {
  OntologyInsert,
  OntologyListRecord,
  OntologyPatch,
  OntologyRecord,
  OntologyRepo,
} from '../ports.js';
import {
  asMongoUnique,
  toOntologyListRecord,
  toOntologyRecord,
  toSetUnset,
  type RawDoc,
} from './records.js';

/** Live rows only — mirrors every existing `{ deletedAt: null }` filter. */
const LIVE = { deletedAt: null };

export function createOntologyRepo(model: Model<IOntology>): OntologyRepo {
  return {
    async list(): Promise<OntologyListRecord[]> {
      const docs = await model
        .find(LIVE, { content: 0 })
        .sort({ updatedAt: -1 })
        .lean<RawDoc[]>();
      const out: OntologyListRecord[] = [];
      for (const doc of docs) {
        const record = toOntologyListRecord(doc);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(id: string): Promise<OntologyRecord | null> {
      const doc = await model.findOne({ ...LIVE, id }).lean<RawDoc>();
      return toOntologyRecord(doc);
    },

    async findBySlug(slug: string): Promise<OntologyRecord | null> {
      const doc = await model.findOne({ ...LIVE, slug }).lean<RawDoc>();
      return toOntologyRecord(doc);
    },

    async slugTaken(slug: string): Promise<boolean> {
      const doc = await model.findOne({ ...LIVE, slug }, { id: 1 }).lean<RawDoc>();
      return doc !== null;
    },

    async displayNameTaken(displayName: string, excludeId?: string): Promise<boolean> {
      const filter =
        excludeId === undefined
          ? { ...LIVE, displayName }
          : { ...LIVE, displayName, id: { $ne: excludeId } };
      const doc = await model.findOne(filter, { id: 1 }).lean<RawDoc>();
      return doc !== null;
    },

    async revisionOf(id: string): Promise<number | null> {
      const doc = await model.findOne({ ...LIVE, id }, { id: 1, revision: 1 }).lean<RawDoc>();
      return doc === null ? null : Number(doc.revision);
    },

    async insert(record: OntologyInsert): Promise<OntologyRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toOntologyRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'slug');
      }
    },

    async casUpdate(
      id: string,
      expectedRevision: number,
      patch: OntologyPatch,
      bumpRevision = true,
    ): Promise<OntologyRecord | null> {
      const update = bumpRevision
        ? { ...toSetUnset(patch), $inc: { revision: 1 } }
        : toSetUnset(patch);
      const doc = await model
        .findOneAndUpdate({ ...LIVE, id, revision: expectedRevision }, update, { new: true })
        .lean<RawDoc>();
      return toOntologyRecord(doc);
    },

    async replace(id: string, patch: OntologyPatch): Promise<OntologyRecord | null> {
      const doc = await model
        .findOneAndUpdate({ ...LIVE, id }, toSetUnset(patch), { new: true })
        .lean<RawDoc>();
      return toOntologyRecord(doc);
    },

    async softDelete(id: string, deletedAt: Date, renamedSlug: string): Promise<boolean> {
      const doc = await model
        .findOneAndUpdate(
          { ...LIVE, id },
          { $set: { deletedAt, slug: renamedSlug } },
          { new: true },
        )
        .lean<RawDoc>();
      return doc !== null;
    },
  };
}
