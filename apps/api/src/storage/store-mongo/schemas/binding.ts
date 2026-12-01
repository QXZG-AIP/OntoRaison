import { Schema } from 'mongoose';
import type { IOntologyBinding } from '@ontology/shared';

const ontologyBindingSchema: Schema<IOntologyBinding> = new Schema<IOntologyBinding>(
  {
    id: { type: String, required: true, unique: true, index: true },
    ontologyId: { type: String, required: true, index: true },
    bindingKey: { type: String, required: true, trim: true },
    boundOntology: { type: String, required: true, trim: true },
    boundOntologyVersion: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    content: { type: String, required: true },
    revision: { type: Number, required: true, default: 1, min: 1 },
    deletedAt: { type: Date, default: null, index: true },
    createdBy: { type: String },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: 'ontology_bindings' },
);

ontologyBindingSchema.index(
  { ontologyId: 1, bindingKey: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export default ontologyBindingSchema;
