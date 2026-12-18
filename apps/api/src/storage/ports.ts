import type {
  DatasourceConnection,
  DatasourceDbType,
  DatasourceStatus,
  IAnalysisRecord,
  OntologyProductGroup,
  OntologySource,
  OntologyStats,
  OntologyVersionSource,
  TCaliberAnchor,
  TCaliberStatus,
  TCaliberWorth,
} from '@ontology/shared';

/** Which storage implementation is active. `sqlite` is the open-source default. */
export type StorageDriver = 'sqlite' | 'mongo';

/**
 * A storable ontology. Dates are `Date` in every driver; the SQLite adapter
 * owns ISO-string conversion and JSON columns.
 */
export type OntologyRecord = {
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
  appliedVersionNumber: number | null;
  stats: OntologyStats;
  source: OntologySource;
  products: OntologyProductGroup[];
  deletedAt: Date | null;
  createdBy?: string;
  updatedBy?: string;
  tenantId?: string;
  createdAt: Date;
  updatedAt: Date;
};

/** List rows never carry `content`: the workspace list must stay cheap to fetch. */
export type OntologyListRecord = Omit<OntologyRecord, 'content'>;

export type OntologyPatch = Partial<Omit<OntologyRecord, 'id' | 'createdAt'>>;

/** Insert input omits timestamps so the store can prove it writes them. */
export type OntologyInsert = Omit<OntologyRecord, 'createdAt' | 'updatedAt'> &
  Partial<Pick<OntologyRecord, 'createdAt' | 'updatedAt'>>;

/**
 * Immutable copy of the binding that was saved together with a published
 * version. `null` means the version was intentionally published unbound.
 */
export type VersionBindingSnapshot = {
  bindingKey: string;
  content: string;
  sourceBindingId?: string;
  sourceBindingRevision?: number;
};

export type VersionRecord = {
  id: string;
  ontologyId: string;
  versionNumber: number;
  /** `ontology.version` at publish time; only publish writes it. */
  publishedVersion?: string;
  changeDescription?: string;
  content: string;
  products: OntologyProductGroup[];
  source: OntologyVersionSource;
  bindingSnapshot?: VersionBindingSnapshot | null;
  createdBy?: string;
  createdAt: Date;
};

export type VersionMetaRecord = Pick<VersionRecord, 'versionNumber' | 'source' | 'createdAt' | 'changeDescription' | 'publishedVersion'> & {
  /** Only needed for snapshots that did not record the YAML version separately. */
  content?: string;
};

export type VersionInsert = Omit<VersionRecord, 'createdAt'> &
  Partial<Pick<VersionRecord, 'createdAt'>>;

export type BindingRecord = {
  id: string;
  ontologyId: string;
  bindingKey: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description: string;
  content: string;
  revision: number;
  deletedAt: Date | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type BindingPatch = Partial<Omit<BindingRecord, 'id' | 'createdAt'>>;

export type BindingInsert = Omit<BindingRecord, 'createdAt' | 'updatedAt'> &
  Partial<Pick<BindingRecord, 'createdAt' | 'updatedAt'>>;

export type DatasourceRecord = {
  id: string;
  name: string;
  description?: string;
  dbtype: DatasourceDbType;
  connection: DatasourceConnection;
  status: DatasourceStatus;
  lastCheckedAt: Date | null;
  tenantId?: string;
  createdAt: Date;
  updatedAt: Date;
};

/** `connection` is always replaced as a whole object, never merged field by field. */
export type DatasourcePatch = Partial<Omit<DatasourceRecord, 'id' | 'createdAt'>>;

export type DatasourceInsert = Omit<DatasourceRecord, 'createdAt' | 'updatedAt'> &
  Partial<Pick<DatasourceRecord, 'createdAt' | 'updatedAt'>>;

export type OntologyRepo = {
  /** Live rows only, newest first, without `content`. */
  list(): Promise<OntologyListRecord[]>;
  findById(id: string): Promise<OntologyRecord | null>;
  findBySlug(slug: string): Promise<OntologyRecord | null>;
  slugTaken(slug: string): Promise<boolean>;
  /**
   * Live rows only; the display name is compared exactly as stored.
   * `excludeId` skips the ontology being renamed so it never conflicts with itself.
   */
  displayNameTaken(displayName: string, excludeId?: string): Promise<boolean>;
  revisionOf(id: string): Promise<number | null>;
  /** Throws UniqueViolationError on an id or live-slug collision. */
  insert(record: OntologyInsert): Promise<OntologyRecord>;
  /**
   * One conditional write: the row changes only if `revision` still equals
   * `expectedRevision`. `null` means the row is gone or someone bumped it.
   */
  casUpdate(
    id: string,
    expectedRevision: number,
    patch: OntologyPatch,
    bumpRevision?: boolean,
  ): Promise<OntologyRecord | null>;
  /** Unconditional write; does not bump revision by itself. */
  replace(id: string, patch: OntologyPatch): Promise<OntologyRecord | null>;
  softDelete(id: string, deletedAt: Date, renamedSlug: string): Promise<boolean>;
};

export type VersionRepo = {
  /** Newest first; metadata only, so callers never load every version body. */
  listMeta(ontologyId: string): Promise<VersionMetaRecord[]>;
  head(ontologyId: string): Promise<VersionRecord | null>;
  get(ontologyId: string, versionNumber: number): Promise<VersionRecord | null>;
  /** Highest stored number, or 0 when the ontology has no versions. */
  maxVersionNumber(ontologyId: string): Promise<number>;
  /** Throws UniqueViolationError on an (ontologyId, versionNumber) collision. */
  append(record: VersionInsert): Promise<VersionRecord>;
};

/** Atomic sequence allocator backing monotonic version numbers. */
export type Sequence = {
  allocate(key: string, floor: number): Promise<number>;
};

export type BindingRepo = {
  list(ontologyId: string): Promise<BindingRecord[]>;
  findById(ontologyId: string, bindingId: string): Promise<BindingRecord | null>;
  findClash(
    ontologyId: string,
    bindingKey: string,
    exceptId?: string,
  ): Promise<{ id: string } | null>;
  insert(record: BindingInsert): Promise<BindingRecord>;
  update(bindingId: string, patch: BindingPatch): Promise<BindingRecord | null>;
  /** Conditional write: null when the row is gone or revision changed. */
  updateIfRevision(
    bindingId: string,
    expectedRevision: number,
    patch: BindingPatch,
  ): Promise<BindingRecord | null>;
  softDelete(bindingId: string, deletedAt: Date): Promise<boolean>;
};

export type DatasourceRepo = {
  /** Every id in storage order; backs the `data-source-NNN` sequence. */
  listAllIds(): Promise<string[]>;
  /** Ordered by id as a string, which keeps the existing ordering quirk. */
  list(): Promise<DatasourceRecord[]>;
  findById(id: string): Promise<DatasourceRecord | null>;
  findByName(name: string, exceptId?: string): Promise<DatasourceRecord | null>;
  insert(record: DatasourceInsert): Promise<DatasourceRecord>;
  update(id: string, patch: DatasourcePatch): Promise<DatasourceRecord | null>;
  markTestResult(id: string, status: string, lastCheckedAt: Date): Promise<void>;
  remove(id: string): Promise<boolean>;
};

export type ConfirmationRecord = {
  id: string; // `${ontologyId}:${unitId}`
  ontologyId: string;
  unitId: string; // 稳定锚点 id
  anchor: TCaliberAnchor;
  statement: string;
  impact: string;
  fingerprint: string; // 内容指纹
  status: TCaliberStatus;
  worth: TCaliberWorth;
  userQuote?: string;
  confirmedAt: Date | null;
  sourceSession?: string | null;
  revision: number;
  orphanedAt: Date | null; // 非空=已进入历史/孤儿池
  createdAt: Date;
  updatedAt: Date;
};

export type ConfirmationPatch = Partial<
  Omit<ConfirmationRecord, 'id' | 'ontologyId' | 'unitId' | 'createdAt'>
>;

export type ConfirmationInsert = Omit<ConfirmationRecord, 'createdAt' | 'updatedAt'> &
  Partial<Pick<ConfirmationRecord, 'createdAt' | 'updatedAt'>>;

export type ConfirmationRepo = {
  /** 某本体下记录，默认只返回活跃（非孤儿）行，按 unitId 升序。 */
  listByOntology(ontologyId: string, includeOrphaned?: boolean): Promise<ConfirmationRecord[]>;
  findById(id: string): Promise<ConfirmationRecord | null>;
  /** 按 (ontologyId, unitId) 定位，含孤儿行。 */
  findByUnit(ontologyId: string, unitId: string): Promise<ConfirmationRecord | null>;
  insert(record: ConfirmationInsert): Promise<ConfirmationRecord>;
  update(id: string, patch: ConfirmationPatch): Promise<ConfirmationRecord | null>;
  /** 把该本体下活跃、且 unitId 不在 keepUnitIds 中的记录标记为孤儿；返回受影响条数。 */
  orphanMissing(ontologyId: string, keepUnitIds: string[], orphanedAt: Date): Promise<number>;
};

export type AnalysisInsert = Omit<IAnalysisRecord, 'createdAt' | 'updatedAt'> &
  Partial<Pick<IAnalysisRecord, 'createdAt' | 'updatedAt'>>;

export type AnalysisPatch = Partial<Omit<IAnalysisRecord, 'id' | 'ontologyId' | 'createdAt'>>;

export type AnalysisRecord = IAnalysisRecord;

export type AnalysisRepo = {
  /** Live rows only, newest first. */
  listByOntology(ontologyId: string, opts?: { search?: string }): Promise<AnalysisRecord[]>;
  findById(ontologyId: string, analysisId: string): Promise<AnalysisRecord | null>;
  /** Throws UniqueViolationError when (ontologyId, title) is already live. */
  insert(record: AnalysisInsert): Promise<AnalysisRecord>;
  /** Unconditional patch; null when the row is gone or soft-deleted. */
  update(ontologyId: string, analysisId: string, patch: AnalysisPatch): Promise<AnalysisRecord | null>;
  softDelete(ontologyId: string, analysisId: string, deletedAt: Date): Promise<boolean>;
};

export type Storage = {
  readonly driver: StorageDriver;
  ontologies: OntologyRepo;
  versions: VersionRepo;
  sequence: Sequence;
  bindings: BindingRepo;
  datasources: DatasourceRepo;
  confirmations: ConfirmationRepo;
  analyses: AnalysisRepo;
  close(): Promise<void>;
};
