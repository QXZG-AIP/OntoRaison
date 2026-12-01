import { Schema } from 'mongoose';
import type { IDatasource } from '@ontology/shared';
import { DATASOURCE_DB_TYPES, DATASOURCE_STATUSES } from '@ontology/shared';

const connectionSchema = new Schema(
  {
    host: { type: String, trim: true },
    port: { type: String, trim: true },
    database: { type: String, trim: true },
    schema: { type: String, trim: true },
    username: { type: String },
    password: { type: String },
    authSource: { type: String, trim: true },
    uri: { type: String },
  },
  { _id: false },
);

const datasourceSchema: Schema<IDatasource> = new Schema<IDatasource>(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    dbtype: {
      type: String,
      required: true,
      enum: DATASOURCE_DB_TYPES,
    },
    connection: {
      type: connectionSchema,
      required: true,
    },
    status: {
      type: String,
      enum: DATASOURCE_STATUSES,
      default: 'untested',
    },
    lastCheckedAt: {
      type: Date,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true, collection: 'datasources' },
);

// Declared once. The field used to carry `index: true` as well, and two
// declarations of the same key make mongoose warn and make Mongo reject the
// unique variant — so the lookup index and the unique index are one index.
datasourceSchema.index({ name: 1 }, { unique: true, name: 'ux_datasources_name' });

export default datasourceSchema;
