/**
 * Core AOL model types.
 *
 * Field semantics mirror the Python reference dataclasses
 * ($PY/src/aol_validator/model.py); snake_case → camelCase.
 * Python `Optional[str] = None` maps to `?: string`; Python defaults
 * (e.g. cardinality 'many-to-many', instantiable true) are guaranteed by the
 * parser assignment logic, so they are required at the interface level.
 */

/**
 * Tracks where an entity was defined in the source file.
 *
 * Line numbers are 1-indexed; column is 0-indexed.
 * A value of -1 means unknown.
 */
export interface SourceLocation {
  filePath: string;
  line: number;
  column: number;
  endLine: number;
  /** The YAML/JSON key that led to this node. */
  key: string;
}

/**
 * A single property constraint block (used in classes, relationships,
 * and nested array items).
 */
export interface PropertyConstraint {
  /** Datatype keyword (schema guarantees). */
  typeRef?: string;
  required: boolean;
  minVal?: number;
  maxVal?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  values?: unknown[];
  /** Recursive for array items. */
  items?: PropertyConstraint;
  unique: boolean;
  minCount?: number;
  maxCount?: number;
  default?: unknown;
  description?: string;
  location?: SourceLocation;
}

/** Function definition with displayName, description, and Markdown definition. */
export interface FunctionDef {
  name: string;
  displayName: string;
  description: string;
  definition: string;
  location?: SourceLocation;
}

/** Top-level standard definition with displayName, description, and Markdown rules. */
export interface StandardDef {
  name: string;
  displayName: string;
  description: string;
  definition: string;
  labels: string[];
  location?: SourceLocation;
}

/** Top-level named individual: class type ref plus optional value map. */
export interface IndividualDef {
  name: string;
  typeRef: string;
  displayName?: string;
  description?: string;
  aliases: string[];
  labels: string[];
  properties: Record<string, unknown>;
  location?: SourceLocation;
}

/** Top-level metric definition: text fields, structured references, and standard refs. */
export interface MetricDef {
  name: string;
  displayName: string;
  description: string;
  guidance: string;
  facts: string[];
  dimensions: string[];
  timeDimensions: string[];
  derivedFrom: string[];
  judgedBy: string[];
  aliases: string[];
  labels: string[];
  location?: SourceLocation;
}

/** A single import entry (either short-string or full object form). */
export interface ImportDef {
  module: string;
  version?: string;
  alias?: string;
  url?: string;
  location?: SourceLocation;
}

/** A class definition with properties and functions. */
export interface ClassDef {
  name: string;
  instantiable: boolean;
  instantiableExplicit: boolean;
  description?: string;
  displayName?: string;
  aliases: string[];
  labels: string[];
  properties: Record<string, PropertyConstraint>;
  functions: Record<string, FunctionDef>;
  location?: SourceLocation;
}

/** A relationship (object property) definition. */
export interface RelationshipDef {
  name: string;
  fromClass: string;
  toClass: string;
  cardinality: string;
  description?: string;
  displayName?: string;
  labels: string[];
  properties: Record<string, PropertyConstraint>;
  location?: SourceLocation;
}

/** Top-level parsed AOL document. */
export interface AolDocument {
  ontology: string;
  version?: string;
  /** AOL core spec version the file targets (advisory; schema checks format only). */
  aolVersion?: string;
  description?: string;
  displayName?: string;
  imports: ImportDef[];
  classes: Record<string, ClassDef>;
  relationships: Record<string, RelationshipDef>;
  metrics: Record<string, MetricDef>;
  standards: Record<string, StandardDef>;
  individuals: Record<string, IndividualDef>;
  location?: SourceLocation;
  rawData: Record<string, unknown>;
}
