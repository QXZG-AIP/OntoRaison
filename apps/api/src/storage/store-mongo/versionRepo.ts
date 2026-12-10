import type { Model } from 'mongoose';
import type { IOntologyVersion } from '@ontology/shared';
import type {
  VersionInsert,
  VersionMetaRecord,
  VersionRecord,
  VersionRepo,
} from '../ports.js';
import { asMongoUnique, toVersionMeta, toVersionRecord, type RawDoc } from './records.js';

const META_FIELDS = {
  versionNumber: 1, source: 1, createdAt: 1, changeDescription: 1, publishedVersion: 1,
  content: { $cond: [{ $ifNull: ['$publishedVersion', false] }, '$$REMOVE', '$content'] },
};

export function createVersionRepo(model: Model<IOntologyVersion>): VersionRepo {
  return {
    async listMeta(ontologyId: string): Promise<VersionMetaRecord[]> {
      const docs = await model.aggregate<RawDoc>([
        { $match: { ontologyId } },
        { $sort: { versionNumber: -1 } },
        { $project: META_FIELDS },
      ]);
      const out: VersionMetaRecord[] = [];
      for (const doc of docs) {
        const meta = toVersionMeta(doc);
        if (meta) {
          out.push(meta);
        }
      }
      return out;
    },

    async head(ontologyId: string): Promise<VersionRecord | null> {
      const doc = await model
        .findOne({ ontologyId })
        .sort({ versionNumber: -1 })
        .lean<RawDoc>();
      return toVersionRecord(doc);
    },

    async get(ontologyId: string, versionNumber: number): Promise<VersionRecord | null> {
      const doc = await model.findOne({ ontologyId, versionNumber }).lean<RawDoc>();
      return toVersionRecord(doc);
    },

    async maxVersionNumber(ontologyId: string): Promise<number> {
      const doc = await model
        .findOne({ ontologyId }, { versionNumber: 1 })
        .sort({ versionNumber: -1 })
        .lean<RawDoc>();
      return doc === null ? 0 : Number(doc.versionNumber);
    },

    async append(record: VersionInsert): Promise<VersionRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toVersionRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Append returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'ontologyId+versionNumber');
      }
    },
  };
}
