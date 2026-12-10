import { Schema } from 'mongoose';
import type { IOntologyVersion, OntologyVersionSource } from '@ontology/shared';
import { ONTOLOGY_VERSION_SOURCES } from '@ontology/shared';

const versionProductSchema = new Schema(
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

const ontologyVersionSchema: Schema<IOntologyVersion> = new Schema<IOntologyVersion>(
  {
    id: { type: String, required: true, unique: true, index: true },
    ontologyId: { type: String, required: true, index: true },
    versionNumber: { type: Number, required: true, min: 1 },
    changeDescription: { type: String, immutable: true },
    publishedVersion: { type: String, immutable: true },
    content: { type: String, required: true },
    products: { type: [versionProductSchema], default: [] },
    source: { type: String, enum: ONTOLOGY_VERSION_SOURCES, default: 'manual' },
    bindingSnapshot: {
      type: new Schema(
        {
          bindingKey: { type: String, required: true, trim: true },
          content: { type: String, required: true },
          sourceBindingId: { type: String },
          sourceBindingRevision: { type: Number, min: 1 },
        },
        { _id: false },
      ),
      default: null,
    },
    createdBy: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'ontology_versions' },
);

ontologyVersionSchema.index({ ontologyId: 1, versionNumber: -1 }, { unique: true });
ontologyVersionSchema.index(
  { ontologyId: 1, publishedVersion: 1 },
  { unique: true, partialFilterExpression: { publishedVersion: { $type: 'string' } } },
);

export default ontologyVersionSchema;
