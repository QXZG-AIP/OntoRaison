import { Schema } from 'mongoose';
import type { IAnalysisRecord, AnalysisResultSummary } from '@ontology/shared';

const statementSummarySchema = new Schema(
  {
    sql: { type: String, required: true },
    rowCount: { type: Number, required: true },
    columns: { type: [String], default: [] },
    sample: { type: [Schema.Types.Mixed], default: [] },
    truncated: { type: Boolean, default: false },
  },
  { _id: false },
);

const resultSchema = new Schema(
  {
    statements: { type: [statementSummarySchema], default: [] },
  },
  { _id: false },
) as Schema<AnalysisResultSummary>;

const analysisSchema = new Schema<IAnalysisRecord>(
  {
    id: { type: String, required: true, unique: true, index: true },
    ontologyId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    question: { type: String, trim: true, default: '' },
    ontologyVersionNumber: { type: Number, required: true, min: 1 },
    bindingId: { type: String, default: null },
    datasourceName: { type: String, required: true },
    sql: { type: [String], required: true },
    result: { type: resultSchema, required: true },
    createdBy: { type: String },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'ontology_analyses' },
);

analysisSchema.index(
  { ontologyId: 1, title: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export default analysisSchema;