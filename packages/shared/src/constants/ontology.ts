/** Shared AOL + ontology API types (migrated from librechat-data-provider). */

export const ONTOLOGY_PRIMITIVE_TYPES = [
  'string', 'integer', 'number', 'boolean', 'float', 'double',
  'date', 'datetime', 'enum', 'object', 'array',
] as const;

export type OntologyPrimitiveType = (typeof ONTOLOGY_PRIMITIVE_TYPES)[number];
export const ONTOLOGY_PRIMITIVE_TYPE_SET: ReadonlySet<string> = new Set(ONTOLOGY_PRIMITIVE_TYPES);

export const ONTOLOGY_CARDINALITIES = [
  'one-to-one', 'one-to-many', 'many-to-one', 'many-to-many',
] as const;

export type OntologyCardinality = (typeof ONTOLOGY_CARDINALITIES)[number];
export const ONTOLOGY_CARDINALITY_SET: ReadonlySet<string> = new Set(ONTOLOGY_CARDINALITIES);

export type TOntologySource = 'manual' | 'import' | 'migrated-file';

export interface TOntologyStats {
  classCount: number;
  relationshipCount: number;
}

export interface TOntologyProduct {
  id: string;
  name: string;
  code: string;
  entityNames: string[];
  thumbnail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TOntologyListItem {
  id: string;
  slug: string;
  displayName: string;
  ontologyKey: string;
  version: string;
  description: string;
  revision: number;
  /** Pinned version agents should read. Null until Apply is used. */
  appliedVersionNumber: number | null;
  stats: TOntologyStats;
  source: TOntologySource;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TOntologyDetail extends TOntologyListItem {
  content: string;
  contentBytes: number;
  products: TOntologyProduct[];
  createdBy?: string;
  updatedBy?: string;
}

export interface TOntologyListResponse {
  ontologies: TOntologyListItem[];
}

export interface TOntologyResponse {
  ontology: TOntologyDetail;
}

export interface TCreateOntologyVariables {
  content?: string;
  bindingContent?: string;
  slug?: string;
  displayName?: string;
  source?: TOntologySource;
}

export interface TUpdateOntologyVariables {
  id: string;
  content: string;
  expectedRevision: number;
  products?: TOntologyProduct[];
  binding?: { content: string; id?: string; expectedRevision?: number } | null;
  changeDescription?: string;
  source?: TOntologyVersionSource;
  /** @deprecated Every successful update saves a version. */
  recordVersion?: boolean;
}

export type TOntologyVersionSource = 'manual' | 'agent' | 'import';

export interface TOntologyVersionListItem {
  changeDescription?: string;
  /** Top-level version from the saved YAML. Null for an unreadable legacy document. */
  yamlVersion: string | null;
  versionNumber: number;
  source: TOntologyVersionSource;
  createdAt: string;
}

export interface TOntologyVersionDetail extends TOntologyVersionListItem {
  content: string;
  products: TOntologyProduct[];
  /** Null means this published ontology version deliberately has no data binding. */
  bindingSnapshot: {
    bindingKey: string;
    content: string;
    sourceBindingId?: string;
    sourceBindingRevision?: number;
  } | null;
}

export interface TOntologyVersionListResponse {
  versions: TOntologyVersionListItem[];
  head: TOntologyVersionDetail | null;
}

export interface TOntologyVersionResponse {
  version: TOntologyVersionDetail;
}

/** One side of a saved-version diff. */
export interface TOntologyDiffSide {
  versionNumber: number;
  changeDescription?: string;
  createdAt: string;
}

/**
 * Two saved versions side by side, normalized by the API so formatting-only
 * differences never show up as content changes.
 */
export interface TOntologyVersionDiff {
  version: TOntologyDiffSide;
  against: TOntologyDiffSide;
  /** An empty `binding` means that version was published without a binding. */
  ontology: { version: string; against: string };
  binding: { version: string; against: string };
}

export interface TOntologyVersionDiffResponse {
  diff: TOntologyVersionDiff;
}

export interface TOntologyBinding {
  id: string;
  ontologyId: string;
  bindingKey: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description: string;
  content: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface TOntologyBindingListResponse {
  bindings: TOntologyBinding[];
}

export interface TOntologyBindingResponse {
  binding: TOntologyBinding;
}

export interface TCreateOntologyBindingVariables {
  ontologyId: string;
  content: string;
}

export interface TUpdateOntologyBindingVariables {
  ontologyId: string;
  bindingId: string;
  content: string;
  expectedRevision: number;
}

export interface TDeleteOntologyBindingVariables {
  ontologyId: string;
  bindingId: string;
}

export interface TOntologyFileEntry {
  path: string;
  name: string;
  extension: string;
  size: number;
  modifiedAt: string;
}
export interface TOntologyFilesResponse {
  rootName: string;
  files: TOntologyFileEntry[];
}
export interface TOntologyFileContent {
  path: string;
  name: string;
  extension: string;
  size: number;
  modifiedAt: string;
  mimeType: string;
  content: string;
}
export interface TUpdateOntologyFileVariables {
  path: string;
  content: string;
  expectedModifiedAt: string;
}
