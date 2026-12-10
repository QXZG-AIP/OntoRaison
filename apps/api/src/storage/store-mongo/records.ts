import {
  DATASOURCE_DB_TYPES,
  DATASOURCE_STATUSES,
  ONTOLOGY_SOURCES,
  ONTOLOGY_VERSION_SOURCES,
} from '@ontology/shared';
import type {
  DatasourceConnection,
  DatasourceDbType,
  DatasourceStatus,
  OntologyProductGroup,
  OntologySource,
  OntologyStats,
  OntologyVersionSource,
} from '@ontology/shared';
import { UniqueViolationError, isUniqueViolation } from '../errors.js';
import type {
  BindingRecord,
  DatasourceRecord,
  OntologyListRecord,
  OntologyRecord,
  VersionBindingSnapshot,
  VersionMetaRecord,
  VersionRecord,
} from '../ports.js';

/** A `.lean()` document or a `toObject()` result: the mappers read by key. */
export type RawDoc = Record<string, unknown>;

/**
 * The one place an untyped Mongo document becomes key-addressable. Anything
 * that is not an object maps to `null`, which every record mapper reads as
 * "no row", so no caller can be handed a value it cannot use.
 */
function asRaw(doc: unknown): RawDoc | null {
  return typeof doc === 'object' && doc !== null ? (doc as RawDoc) : null;
}

/** Mongo reports collisions as code 11000; the ports speak one error type. */
export function asMongoUnique(error: unknown, field: string): never {
  if (isUniqueViolation(error)) {
    throw new UniqueViolationError(
      field,
      error instanceof Error ? error.message : `Unique violation on ${field}`,
    );
  }
  throw error;
}

/**
 * Splits a patch into `$set` (defined values) and `$unset` (explicit undefined).
 *
 * "Key absent" stays untouched and "key present with undefined" clears the field:
 * that is what `existing.description = undefined; doc.save()` did before the
 * storage ports existed, and the document API still relies on it when a user
 * empties a description. mongoose strips undefined from `$set` on its own, so
 * without an explicit `$unset` a clear would silently keep the old value.
 */
export function toSetUnset(
  patch: Readonly<Record<string, unknown>>,
): { $set: RawDoc; $unset?: RawDoc } {
  const $set: RawDoc = {};
  const $unset: RawDoc = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      $unset[key] = '';
    } else {
      $set[key] = value;
    }
  }
  return Object.keys($unset).length > 0 ? { $set, $unset } : { $set };
}

function toDate(value: unknown): Date {
  const date = value instanceof Date ? value : new Date(String(value ?? ''));
  // Rows written before timestamps existed, or by external tooling, must not turn
  // a read into a 500; the pre-port mappers fell back to a default date too.
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function toNullableDate(value: unknown): Date | null {
  return value instanceof Date ? value : null;
}

/**
 * Stored snapshots are written by this service; a malformed one (no key or no
 * content) is dropped rather than surfaced as a half-typed version.
 */
function toBindingSnapshot(value: unknown): VersionBindingSnapshot | null {
  const raw = asRaw(value);
  if (!raw) {
    return null;
  }
  const bindingKey = optionalString(raw, 'bindingKey');
  const content = optionalString(raw, 'content');
  if (!bindingKey || content === undefined) {
    return null;
  }
  const sourceBindingRevision = raw.sourceBindingRevision;
  return {
    bindingKey,
    content,
    sourceBindingId: optionalString(raw, 'sourceBindingId'),
    sourceBindingRevision:
      typeof sourceBindingRevision === 'number' ? sourceBindingRevision : undefined,
  };
}

function optionalString(doc: RawDoc, key: string): string | undefined {
  const value = doc[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Enum columns hold values this service wrote itself: accept only a declared
 * value and surface corruption loudly instead of coercing it. Membership is
 * checked at runtime, so the narrowing below carries no unchecked risk.
 */
function requireEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value === 'string' && allowed.some((item) => item === value)) {
    return value as T;
  }
  throw new Error(`Stored ${field} "${String(value)}" is not one of ${allowed.join(', ')}.`);
}

function toStats(value: unknown): OntologyStats {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('classCount' in value) ||
    !('relationshipCount' in value)
  ) {
    return { classCount: 0, relationshipCount: 0 };
  }
  return {
    classCount: Number(value.classCount) || 0,
    relationshipCount: Number(value.relationshipCount) || 0,
  };
}

function toProducts(value: unknown): OntologyProductGroup[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: OntologyProductGroup[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null || !('id' in item)) {
      continue;
    }
    out.push({
      id: String(item.id),
      name: String(item.name ?? ''),
      code: String(item.code ?? ''),
      entityNames: Array.isArray(item.entityNames) ? item.entityNames.map(String) : [],
      ...(typeof item.thumbnail === 'string' && item.thumbnail ? { thumbnail: item.thumbnail } : {}),
      createdAt: String(item.createdAt ?? ''),
      updatedAt: String(item.updatedAt ?? ''),
    });
  }
  return out;
}

const CONNECTION_KEYS = ['host', 'port', 'database', 'username', 'password', 'authSource', 'uri'];

function toConnection(value: unknown): DatasourceConnection {
  const raw = asRaw(value);
  if (!raw) {
    return {};
  }
  const out: DatasourceConnection = {};
  for (const key of CONNECTION_KEYS) {
    const item = raw[key];
    if (typeof item === 'string') {
      if (key === 'host') out.host = item;
      if (key === 'port') out.port = item;
      if (key === 'database') out.database = item;
      if (key === 'username') out.username = item;
      if (key === 'password') out.password = item;
      if (key === 'authSource') out.authSource = item;
      if (key === 'uri') out.uri = item;
    }
  }
  return out;
}

function baseFields(doc: RawDoc) {
  return {
    id: String(doc.id),
    createdBy: optionalString(doc, 'createdBy'),
    updatedBy: optionalString(doc, 'updatedBy'),
    tenantId: optionalString(doc, 'tenantId'),
    createdAt: toDate(doc.createdAt),
    updatedAt: toDate(doc.updatedAt),
  };
}

export function toOntologyRecord(doc: unknown): OntologyRecord | null {
  const raw = asRaw(doc);
  if (!raw) {
    return null;
  }
  return {
    ...baseFields(raw),
    slug: String(raw.slug),
    displayName: String(raw.displayName),
    ontologyKey: String(raw.ontologyKey),
    version: String(raw.version),
    description: String(raw.description ?? ''),
    content: String(raw.content),
    contentBytes: Number(raw.contentBytes),
    revision: Number(raw.revision),
    appliedVersionNumber:
      typeof raw.appliedVersionNumber === 'number' ? raw.appliedVersionNumber : null,
    stats: toStats(raw.stats),
    source: requireEnum<OntologySource>(raw.source ?? 'manual', ONTOLOGY_SOURCES, 'source'),
    products: toProducts(raw.products),
    deletedAt: toNullableDate(raw.deletedAt),
  };
}

export function toOntologyListRecord(doc: unknown): OntologyListRecord | null {
  const record = toOntologyRecord(doc);
  if (!record) {
    return null;
  }
  const { content: _content, ...withoutContent } = record;
  return withoutContent;
}

export function toVersionRecord(doc: unknown): VersionRecord | null {
  const raw = asRaw(doc);
  if (!raw) {
    return null;
  }
  return {
    id: String(raw.id),
    ontologyId: String(raw.ontologyId),
    versionNumber: Number(raw.versionNumber),
    changeDescription: optionalString(raw, 'changeDescription'),
    publishedVersion: optionalString(raw, 'publishedVersion'),
    content: String(raw.content),
    products: toProducts(raw.products),
    source: requireEnum<OntologyVersionSource>(
      raw.source ?? 'manual',
      ONTOLOGY_VERSION_SOURCES,
      'source',
    ),
    bindingSnapshot: toBindingSnapshot(raw.bindingSnapshot),
    createdBy: optionalString(raw, 'createdBy'),
    createdAt: toDate(raw.createdAt),
  };
}

export function toVersionMeta(doc: unknown): VersionMetaRecord | null {
  const raw = asRaw(doc);
  if (!raw) {
    return null;
  }
  return {
    versionNumber: Number(raw.versionNumber),
    publishedVersion: optionalString(raw, 'publishedVersion'),
    content: optionalString(raw, 'content'),
    changeDescription: optionalString(raw, 'changeDescription'),
    source: requireEnum<OntologyVersionSource>(
      raw.source ?? 'manual',
      ONTOLOGY_VERSION_SOURCES,
      'source',
    ),
    createdAt: toDate(raw.createdAt),
  };
}

export function toBindingRecord(doc: unknown): BindingRecord | null {
  const raw = asRaw(doc);
  if (!raw) {
    return null;
  }
  return {
    ...baseFields(raw),
    ontologyId: String(raw.ontologyId),
    bindingKey: String(raw.bindingKey),
    boundOntology: String(raw.boundOntology),
    boundOntologyVersion: String(raw.boundOntologyVersion ?? ''),
    description: String(raw.description ?? ''),
    content: String(raw.content),
    revision: Number(raw.revision),
    deletedAt: toNullableDate(raw.deletedAt),
  };
}

export function toDatasourceRecord(doc: unknown): DatasourceRecord | null {
  const raw = asRaw(doc);
  if (!raw) {
    return null;
  }
  return {
    ...baseFields(raw),
    name: String(raw.name),
    description: optionalString(raw, 'description'),
    dbtype: requireEnum<DatasourceDbType>(raw.dbtype, DATASOURCE_DB_TYPES, 'dbtype'),
    connection: toConnection(raw.connection),
    status: requireEnum<DatasourceStatus>(raw.status ?? 'untested', DATASOURCE_STATUSES, 'status'),
    lastCheckedAt: toNullableDate(raw.lastCheckedAt),
  };
}
