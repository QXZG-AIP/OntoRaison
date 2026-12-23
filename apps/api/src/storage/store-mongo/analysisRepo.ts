import type { Model } from 'mongoose';
import type { IAnalysisRecord } from '@ontology/shared';
import type {
  AnalysisInsert,
  AnalysisPatch,
  AnalysisRecord,
  AnalysisRepo,
} from '../ports.js';
import { asMongoUnique, toAnalysisRecord, toSetUnset, type RawDoc } from './records.js';

export function createAnalysisRepo(model: Model<IAnalysisRecord>): AnalysisRepo {
  return {
    async listByOntology(ontologyId: string, opts?: { search?: string }): Promise<AnalysisRecord[]> {
      const search = opts?.search?.trim();
      const filter: Record<string, unknown> = { ontologyId, deletedAt: null };
      if (search) {
        const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
          { title: { $regex: literal, $options: 'i' } },
          { question: { $regex: literal, $options: 'i' } },
        ];
      }
      const docs = await model
        .find(filter)
        .sort({ createdAt: -1 })
        .lean<RawDoc[]>();
      const out: AnalysisRecord[] = [];
      for (const doc of docs) {
        const record = toAnalysisRecord(doc);
        if (record) {
          out.push(record);
        }
      }
      return out;
    },

    async findById(ontologyId: string, analysisId: string): Promise<AnalysisRecord | null> {
      const doc = await model
        .findOne({ ontologyId, id: analysisId, deletedAt: null })
        .lean<RawDoc>();
      return toAnalysisRecord(doc);
    },

    async insert(record: AnalysisInsert): Promise<AnalysisRecord> {
      try {
        const created = await model.create({ ...record });
        const mapped = toAnalysisRecord(created.toObject());
        if (!mapped) {
          throw new Error(`Insert returned no row for ${record.id}.`);
        }
        return mapped;
      } catch (error) {
        asMongoUnique(error, 'title');
      }
    },

    async update(
      ontologyId: string,
      analysisId: string,
      patch: AnalysisPatch,
    ): Promise<AnalysisRecord | null> {
      const doc = await model
        .findOneAndUpdate(
          { ontologyId, id: analysisId, deletedAt: null },
          toSetUnset(patch),
          { new: true },
        )
        .lean<RawDoc>();
      return toAnalysisRecord(doc);
    },

    async softDelete(ontologyId: string, analysisId: string, deletedAt: Date): Promise<boolean> {
      const result = await model.updateOne(
        { ontologyId, id: analysisId, deletedAt: null },
        { $set: { deletedAt } },
      );
      return result.modifiedCount > 0;
    },
  };
}