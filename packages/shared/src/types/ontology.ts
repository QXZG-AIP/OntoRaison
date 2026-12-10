export const ONTOLOGY_SOURCES = ['manual', 'import', 'migrated-file'] as const;

export type OntologySource = (typeof ONTOLOGY_SOURCES)[number];

export const ONTOLOGY_VERSION_SOURCES = ['manual', 'agent', 'import'] as const;

export type OntologyVersionSource = (typeof ONTOLOGY_VERSION_SOURCES)[number];

export type OntologyStats = {
  classCount: number;
  relationshipCount: number;
};

export type OntologyProductGroup = {
  id: string;
  name: string;
  code: string;
  entityNames: string[];
  thumbnail?: string;
  createdAt: string;
  updatedAt: string;
};

/** Stored ontology shape. Persistence details live in the API storage drivers. */
export type IOntology = {
  id: string;
  slug: string;
  displayName: string;
  ontologyKey: string;
  version: string;
  description: string;
  content: string;
  contentBytes: number;
  revision: number;
  /** Version pinned for instantiation. Agents read the latest saved snapshot. */
  appliedVersionNumber?: number | null;
  stats: OntologyStats;
  source: OntologySource;
  products: OntologyProductGroup[];
  deletedAt?: Date | null;
  createdBy?: string;
  updatedBy?: string;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export type IOntologyVersion = {
  id: string;
  ontologyId: string;
  versionNumber: number;
  publishedVersion?: string;
  changeDescription?: string;
  content: string;
  products: OntologyProductGroup[];
  source: OntologyVersionSource;
  createdBy?: string;
  createdAt?: Date;
  /** Optional immutable binding snapshot. Undefined means this version is intentionally unbound. */
  bindingSnapshot?: {
    bindingKey: string;
    content: string;
    sourceBindingId?: string;
    sourceBindingRevision?: number;
  } | null;
}
