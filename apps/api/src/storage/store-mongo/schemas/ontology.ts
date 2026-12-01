import { Schema } from 'mongoose';
import type { IOntology } from '@ontology/shared';
import { ONTOLOGY_SOURCES } from '@ontology/shared';

const statsSchema = new Schema(
  {
    classCount: { type: Number, default: 0, min: 0 },
    relationshipCount: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const productSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    entityNames: { type: [String], default: [] },
    thumbnail: { type: String, default: '' },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { _id: false },
);

const ontologySchema: Schema<IOntology> = new Schema<IOntology>(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    ontologyKey: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    version: {
      type: String,
      required: true,
      trim: true,
      default: '1.0.0',
    },
    description: {
      type: String,
      trim: true,
    },
    content: {
      type: String,
      required: true,
    },
    contentBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    revision: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    appliedVersionNumber: {
      type: Number,
      default: null,
    },
    stats: {
      type: statsSchema,
      required: true,
      default: () => ({ classCount: 0, relationshipCount: 0 }),
    },
    source: {
      type: String,
      enum: ONTOLOGY_SOURCES,
      default: 'manual',
    },
    products: {
      type: [productSchema],
      default: [],
    },
    deletedAt: {
      type: Date,
      default: null,
      index: true,
    },
    createdBy: {
      type: String,
      index: true,
    },
    updatedBy: {
      type: String,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true, collection: 'ontologies' },
);

ontologySchema.index(
  { slug: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export default ontologySchema;
