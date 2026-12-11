import { Schema } from 'mongoose';
import type { ICaliberConfirmation } from '@ontology/shared';
import {
  CALIBER_ANCHOR_FIELDS,
  CALIBER_ANCHOR_KINDS,
  CALIBER_ITEM_KINDS,
  CALIBER_STATUSES,
  CALIBER_TIERS,
} from '@ontology/shared';

const anchorSchema = new Schema(
  {
    kind: { type: String, enum: CALIBER_ANCHOR_KINDS, required: true },
    ref: { type: String, trim: true, default: '' },
    item: { type: String, trim: true, default: null },
    itemKind: { type: String, enum: CALIBER_ITEM_KINDS, default: null },
    field: { type: String, enum: CALIBER_ANCHOR_FIELDS, default: null },
  },
  { _id: false },
);

const worthSchema = new Schema(
  {
    uncertainty: { type: Number, default: 0.5 },
    impactVisibility: { type: Number, default: 0.5 },
    reuse: { type: Number, default: 0.5 },
    // 与 normalizeWorth 的派生保持一致：三因子缺省 0.5 → 0.5*0.5*0.5=0.125 → low。
    tier: { type: String, enum: CALIBER_TIERS, default: 'low' },
  },
  { _id: false },
);

const confirmationSchema: Schema<ICaliberConfirmation> = new Schema<ICaliberConfirmation>(
  {
    id: { type: String, required: true, unique: true, index: true },
    ontologyId: { type: String, required: true, index: true },
    // unitId 是稳定锚点 id，内容指纹才是身份；两者合起来唯一。
    unitId: { type: String, required: true, trim: true },
    anchor: { type: anchorSchema, required: true },
    statement: { type: String, required: true, default: '' },
    impact: { type: String, default: '' },
    fingerprint: { type: String, required: true },
    status: { type: String, enum: CALIBER_STATUSES, default: 'inferred' },
    worth: { type: worthSchema, required: true },
    userQuote: { type: String },
    confirmedAt: { type: Date, default: null },
    sourceSession: { type: String, default: null },
    revision: { type: Number, required: true, default: 0 },
    orphanedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: 'ontology_confirmations' },
);

confirmationSchema.index(
  { ontologyId: 1, unitId: 1 },
  { unique: true, name: 'ux_confirmations_ontology_unit' },
);

export default confirmationSchema;
