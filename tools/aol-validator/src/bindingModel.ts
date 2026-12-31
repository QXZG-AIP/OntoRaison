/**
 * Data model for AOL binding documents (.aol.binding.yaml / .aol.binding.json).
 *
 * TypeScript port of $PY/src/aol_validator/binding_model.py; snake_case
 * dataclass fields become camelCase interface fields. Python `None` maps to
 * `undefined` for optional fields (absent) and to `null` where the schema
 * distinguishes an explicit exclusion (class-binding `mappings` values).
 */

import type { AolDocument, SourceLocation } from './model.js';

// ── Keys definition ──────────────────────────────────────────────────────────

/**
 * Instance key definitions (primary key, display name, incremental column).
 *
 * `primary` is always normalised to `string[]` — the schema accepts both a
 * single string and an array.
 */
export interface KeysDef {
  primary: string[];
  display?: string;
  incremental?: string;
  location?: SourceLocation;
}

// ── Column definition ────────────────────────────────────────────────────────

/** Metadata for a single database column. */
export interface ColumnDef {
  /** AOL datatype keyword (string, integer, …). */
  type?: string;
  description?: string;
  location?: SourceLocation;
}

// ── Resource definitions (tables / views / queries) ──────────────────────────

/** A database table or view definition. */
export interface ResourceDef {
  name: string;
  description?: string;
  keys?: KeysDef;
  columns: Record<string, ColumnDef>;
  location?: SourceLocation;
}

/** A named SQL query definition (ResourceDef plus a mandatory `sql`). */
export interface QueryDef extends ResourceDef {
  sql: string;
}

// ── Datasource definition ────────────────────────────────────────────────────

/** A single data source definition. */
export interface DatasourceDef {
  name: string;
  type: string;
  description?: string;
  /** This platform's registered datasource name (`aol-db connections`). */
  connection?: string;
  tables: Record<string, ResourceDef>;
  views: Record<string, ResourceDef>;
  queries: Record<string, QueryDef>;
  location?: SourceLocation;
}

// ── Class binding definition ─────────────────────────────────────────────────

/** Mapping from an AOL class to a datasource resource. */
export interface ClassBindingDef {
  className: string;
  /** Dot-path: `<datasource>.<type>.<name>`. */
  source: string;
  description?: string;
  keys?: KeysDef;
  /** key = AOL property, value = DB column (`null` = explicit exclusion). */
  mappings: Record<string, string | null>;
  location?: SourceLocation;
}

// ── Relationship binding definitions ─────────────────────────────────────────

/** Source or target side of a relationship binding. */
export interface SourceTargetDef {
  className: string;
  /** Dot-path: `<datasource>.<type>.<name>`. */
  datasource: string;
  keys: string[];
  joinOn: string[];
  /** target-only: source column value → individual name. */
  toValueMap?: Record<string, string>;
  /** source-only: source column value → individual name. */
  fromValueMap?: Record<string, string>;
  location?: SourceLocation;
}

/** M2M bridge (join table) for relationship bindings. */
export interface BridgeDef {
  /** Dot-path: `<datasource>.<type>.<name>`. */
  datasource: string;
  sourceJoinOn: string[];
  targetJoinOn: string[];
  location?: SourceLocation;
}

/**
 * Edge-property column mappings for a relationship binding (A-type: the
 * datasource must be one of the topology resources — bridge/source/target —
 * so no joinOn exists; B-type edge tables are deferred).
 */
export interface PropsDef {
  /** Dot-path: `<datasource>.<type>.<name>`. */
  datasource: string;
  /** Edge property name → column. */
  mappings: Record<string, string>;
  location?: SourceLocation;
}

/**
 * Relationship binding: how to create edges between class instances.
 *
 * Uses `source`/`target`/`bridge`; `bridge` is optional and only present
 * for many-to-many relationships via a join table.
 */
export interface RelationshipBindingDef {
  relationshipName: string;
  source?: SourceTargetDef;
  target?: SourceTargetDef;
  bridge?: BridgeDef;
  props?: PropsDef;
  location?: SourceLocation;
}

// ── Ontology resolution (consumed by the cross-reference rules) ──────────────

/** Ontology files resolved for a binding document. */
export interface OntologyResolution {
  doc: AolDocument | null;
  nameMatches: AolDocument[];
}

// ── Top-level document ───────────────────────────────────────────────────────

/** Top-level parsed AOL binding document. */
export interface BindingDocument {
  binding: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description?: string;
  datasources: Record<string, DatasourceDef>;
  classBindings: Record<string, ClassBindingDef>;
  relationshipBindings: Record<string, RelationshipBindingDef>;
  location?: SourceLocation;
  rawData: Record<string, unknown>;
  ontologyResolution?: OntologyResolution | null;
}
