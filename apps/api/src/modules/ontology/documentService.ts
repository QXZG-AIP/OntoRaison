import { randomBytes } from 'node:crypto';
import type {
  OntologyProductGroup,
  OntologySource,
  OntologyVersionSource,
  TOntologyBinding,
} from '@ontology/shared';
import yaml from 'js-yaml';
import { StorageNotInitializedError } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type {
  OntologyListRecord,
  OntologyPatch,
  OntologyRecord,
  Storage,
} from '../../storage/ports.js';
import {
  expandStoredRelationshipJoins,
  toBinding,
  validateBindingForOntology,
} from '../binding/service.js';
import { expandEmptyRelationshipJoinColumns } from '../binding/validate.js';
import { allocateVersionNumber, getHeadOntologyVersion, recordOntologyVersion } from './versionService.js';
import type { OntologyVersionDetail } from './versionService.js';
import {
  createEmptyOntologyYaml,
  deriveOntologyModuleName,
  parseAndValidateOntologyContent,
  slugifyOntologyValue,
} from './validate.js';

export type OntologyErrorCode =
  | 'NOT_CONFIGURED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'INVALID_CONTENT'
  | 'REVISION_CONFLICT'
  | 'CONFLICT'
  | 'WRITE_FAILED';

export class OntologyDocumentError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: OntologyErrorCode,
  ) {
    super(message);
    this.name = 'OntologyDocumentError';
  }
}

export type OntologyListItem = {
  id: string;
  slug: string;
  displayName: string;
  ontologyKey: string;
  version: string;
  description: string;
  revision: number;
  appliedVersionNumber: number | null;
  stats: {
    classCount: number;
    relationshipCount: number;
  };
  source: OntologySource;
  productCount: number;
  createdAt: string;
  updatedAt: string;
};

export type OntologyDetail = OntologyListItem & {
  content: string;
  contentBytes: number;
  products: OntologyProductGroup[];
  createdBy?: string;
  updatedBy?: string;
};

export type CreateOntologyInput = {
  content?: string;
  bindingContent?: string;
  slug?: string;
  displayName?: string;
  source?: OntologySource;
  actorId?: string;
};

export type UpdateOntologyInput = {
  content: string;
  expectedRevision: number;
  products?: OntologyProductGroup[];
  actorId?: string;
  recordVersion?: boolean;
};

const ONTOLOGY_PRODUCT_THUMBNAIL_MAX_CHARS = 300_000;

function normalizeProducts(
  products: OntologyProductGroup[] | undefined,
  classNames: Set<string>,
): OntologyProductGroup[] {
  if (!Array.isArray(products)) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: OntologyProductGroup[] = [];
  for (const raw of products) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const id = String(raw.id ?? '').trim();
    const name = String(raw.name ?? '').trim();
    const code = String(raw.code ?? '').trim();
    if (!id || !name || !code || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const entityNames = Array.isArray(raw.entityNames)
      ? [...new Set(raw.entityNames.map((item) => String(item ?? '').trim()).filter(Boolean))].filter(
          (entityName) => classNames.has(entityName),
        )
      : [];
    let thumbnail = typeof raw.thumbnail === 'string' ? raw.thumbnail : '';
    if (thumbnail.length > ONTOLOGY_PRODUCT_THUMBNAIL_MAX_CHARS) {
      thumbnail = '';
    }
    const createdAt =
      typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString();
    const updatedAt =
      typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;
    normalized.push({
      id,
      name,
      code,
      entityNames,
      ...(thumbnail ? { thumbnail } : {}),
      createdAt,
      updatedAt,
    });
  }
  return normalized;
}

/** Replaces the old model-registry guard so the REST error body stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new OntologyDocumentError(
        'Ontology model is not registered. Ensure createModels() ran at startup.',
        500,
        'NOT_CONFIGURED',
      );
    }
    throw error;
  }
}

function toIso(value?: Date | string | null): string {
  if (!value) {
    return new Date(0).toISOString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

function createOntologyId(): string {
  return `ont_${randomBytes(8).toString('hex')}`;
}

/**
 * Display names are unique among live ontologies, for create and rename alike.
 * `excludeId` is the ontology being renamed: it may keep its own name, and a
 * legacy duplicate pair must stay saveable as long as neither side renames.
 */
async function requireAvailableDisplayName(
  displayName: string,
  excludeId?: string,
): Promise<void> {
  const requested = displayName.trim();
  if (!requested) {
    return;
  }
  if (await requireStore().ontologies.displayNameTaken(requested, excludeId)) {
    throw new OntologyDocumentError(
      `An ontology named “${requested}” already exists.`,
      409,
      'CONFLICT',
    );
  }
}

function requireValidContent(content: string) {
  const parsed = parseAndValidateOntologyContent(content);
  // U6: errors block persistence; warnings stay non-blocking, so the gate is
  // errorCount — issues may legitimately contain warning wordings. issues are
  // errors-first, making issues[0] the first error.
  if (parsed.errorCount > 0) {
    throw new OntologyDocumentError(parsed.issues[0], 400, 'INVALID_CONTENT');
  }
  return parsed;
}

function toListItem(record: OntologyListRecord): OntologyListItem {
  const products = Array.isArray(record.products) ? record.products : [];
  return {
    id: record.id,
    slug: record.slug,
    displayName: record.displayName,
    ontologyKey: record.ontologyKey,
    version: record.version,
    description: record.description ?? '',
    revision: record.revision,
    appliedVersionNumber:
      typeof record.appliedVersionNumber === 'number' ? record.appliedVersionNumber : null,
    stats: {
      classCount: record.stats?.classCount ?? 0,
      relationshipCount: record.stats?.relationshipCount ?? 0,
    },
    source: record.source,
    productCount: products.length,
    createdAt: toIso(record.createdAt),
    updatedAt: toIso(record.updatedAt),
  };
}

function toDetail(record: OntologyRecord): OntologyDetail {
  return {
    ...toListItem(record),
    content: record.content,
    contentBytes: record.contentBytes,
    products: Array.isArray(record.products) ? record.products : [],
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
  };
}

async function allocateUniqueSlug(baseSlug: string): Promise<string> {
  const normalized = slugifyOntologyValue(baseSlug, 'new-ontology');
  let candidate = normalized;
  let index = 2;
  while (await requireStore().ontologies.slugTaken(candidate)) {
    candidate = `${normalized}-${index}`;
    index += 1;
    if (index > 1000) {
      throw new OntologyDocumentError(
        `Unable to allocate a unique slug from “${normalized}”.`,
        409,
        'CONFLICT',
      );
    }
  }
  return candidate;
}

export function withOntologyKey(content: string, ontologyKey: string): string {
  // Dump the scalar through js-yaml so numeric-looking keys (e.g. "2.2") stay strings.
  const line = yaml.dump({ ontology: ontologyKey }, { lineWidth: -1 }).trimEnd();
  if (/^ontology:\s*.+$/m.test(content)) {
    return content.replace(/^ontology:\s*.+$/m, line);
  }
  return `${line}\n${content}`;
}

export async function listOntologyDocuments(): Promise<OntologyListItem[]> {
  const docs = await requireStore().ontologies.list();
  return docs.map((doc) => toListItem(doc));
}

export async function getOntologyDocument(id: string): Promise<OntologyDetail> {
  const doc = await requireStore().ontologies.findById(id);
  if (!doc) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  return toDetail(doc);
}

export type OntologyRevision = {
  id: string;
  revision: number;
  bindingRevision: number;
};

/** Revision only, so the editor can poll without loading the YAML body. */
export async function getOntologyRevision(id: string): Promise<OntologyRevision> {
  const store = requireStore();
  const revision = await store.ontologies.revisionOf(id);
  if (revision === null) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  const bindings = await store.bindings.list(id);
  const bindingRevision = bindings.reduce((max, binding) => Math.max(max, binding.revision), 0);
  return { id, revision, bindingRevision };
}

export async function createOntologyDocument(
  input: CreateOntologyInput,
): Promise<OntologyDetail> {
  const initialContent = input.content?.trim()
    ? input.content
    : createEmptyOntologyYaml(input.displayName?.trim() || 'New Ontology');
  const initialParsed = requireValidContent(initialContent);
  // Duplicate names must surface as a name conflict, not fall through to slug
  // allocation (which used to rewrite a numeric key into an invalid float and
  // report a misleading content-validation error).
  await requireAvailableDisplayName(initialParsed.metadata.displayName);
  const baseSlug = slugifyOntologyValue(
    input.slug?.trim() || initialParsed.metadata.ontologyKey || initialParsed.metadata.displayName,
  );
  const slug = await allocateUniqueSlug(baseSlug);
  // The content-side `ontology:` module name must satisfy the AOL moduleName
  // grammar (schema $defs/moduleName), even when the DB slug keeps Unicode —
  // ruling A: slug/displayName semantics stay Unicode-preserving, only the
  // module name written into content is ASCII-derived. A validated
  // metadata key already matches the pattern (the schema enforces it), so it
  // is kept as-is; otherwise the name is derived from the unique slug, which
  // carries allocateUniqueSlug's `-N` collision retry through to the module
  // name ('new-ontology' → slug `new-ontology-2` → key `new.ontology.2`),
  // extending the existing retry semantics instead of needing a second
  // module-key store port.
  const ontologyKey =
    slug === baseSlug && initialParsed.metadata.ontologyKey
      ? initialParsed.metadata.ontologyKey
      : deriveOntologyModuleName(slug);
  const content =
    ontologyKey === initialParsed.metadata.ontologyKey
      ? initialContent
      : withOntologyKey(initialContent, ontologyKey);
  const parsed = requireValidContent(content);

  let preparedBinding: { content: string; metadata: Awaited<ReturnType<typeof validateBindingForOntology>> } | undefined;
  if (input.bindingContent !== undefined) {
    let binding: Record<string, unknown> | null;
    try {
      binding = yaml.load(input.bindingContent) as Record<string, unknown> | null;
    } catch {
      throw new OntologyDocumentError('Binding content must be valid YAML.', 400, 'INVALID_CONTENT');
    }
    if (!binding || binding.boundOntology !== initialParsed.metadata.ontologyKey) {
      throw new OntologyDocumentError('Binding must refer to the ontology being created.', 400, 'INVALID_CONTENT');
    }
    const bindingContent = expandEmptyRelationshipJoinColumns(
      ontologyKey === initialParsed.metadata.ontologyKey
        ? input.bindingContent
        : yaml.dump({ ...binding, boundOntology: ontologyKey }),
    );
    preparedBinding = {
      content: bindingContent,
      metadata: await validateBindingForOntology(bindingContent, ontologyKey, content),
    };
  }

  const store = requireStore();
  const now = new Date();
  const doc = await store.ontologies.insert({
    id: createOntologyId(),
    slug,
    displayName: parsed.metadata.displayName,
    ontologyKey: parsed.metadata.ontologyKey,
    version: parsed.metadata.version,
    description: parsed.metadata.description,
    content,
    contentBytes: Buffer.byteLength(content, 'utf8'),
    revision: 1,
    appliedVersionNumber: null,
    stats: parsed.stats,
    source: input.source ?? (input.content?.trim() ? 'import' : 'manual'),
    products: [],
    deletedAt: null,
    createdBy: input.actorId,
    updatedBy: input.actorId,
    createdAt: now,
    updatedAt: now,
  });

  if (preparedBinding) {
    const { hasBindings: _hasBindings, ...metadata } = preparedBinding.metadata;
    try {
      await store.bindings.insert({
        id: `bind_${randomBytes(8).toString('hex')}`,
        ontologyId: doc.id,
        ...metadata,
        content: preparedBinding.content,
        revision: 1,
        deletedAt: null,
        createdBy: input.actorId,
        updatedBy: input.actorId,
      });
    } catch (error) {
      // The store has no cross-repository transaction. Release the name so the request can be retried.
      await store.ontologies.softDelete(doc.id, new Date(), `${doc.slug}-deleted-${doc.id}`);
      throw error;
    }
  }
  return toDetail(doc);
}

async function writeOntologyContent(
  id: string,
  input: UpdateOntologyInput,
): Promise<OntologyDetail> {
  if (typeof input.content !== 'string') {
    throw new OntologyDocumentError('Ontology content is required.', 400, 'INVALID_INPUT');
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new OntologyDocumentError(
      'expectedRevision must be a positive integer.',
      400,
      'INVALID_INPUT',
    );
  }

  const existing = await requireStore().ontologies.findById(id);
  if (!existing) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  if (existing.revision !== input.expectedRevision) {
    throw new OntologyDocumentError(
      'Ontology has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }

  const parsed = requireValidContent(input.content);
  // A rename (the editor rewrites `displayName`) obeys the same uniqueness rule
  // as create. A save that keeps the current name is never a conflict with
  // itself, which also keeps pre-fix duplicate rows editable until renamed.
  if (parsed.metadata.displayName.trim() !== existing.displayName.trim()) {
    await requireAvailableDisplayName(parsed.metadata.displayName, existing.id);
  }
  const definedClassNames = new Set(parsed.classNames);
  const products =
    input.products !== undefined
      ? normalizeProducts(input.products, definedClassNames)
      : Array.isArray(existing.products) && existing.products.length > 0
        ? normalizeProducts(existing.products, definedClassNames)
        : [];

  return commitOntologyRevision(existing.id, input.expectedRevision, {
    displayName: parsed.metadata.displayName,
    ontologyKey: parsed.metadata.ontologyKey,
    version: parsed.metadata.version,
    description: parsed.metadata.description,
    content: input.content,
    contentBytes: Buffer.byteLength(input.content, 'utf8'),
    stats: parsed.stats,
    products,
    // Only claim an author when one is known: the pre-port `$set` dropped an
    // undefined `updatedBy`, so an unknown actor must leave the old author alone.
    ...(input.actorId === undefined ? {} : { updatedBy: input.actorId }),
  });
}

export type SaveOntologyWithBindingInput = UpdateOntologyInput & {
  binding?: { content: string; id?: string; expectedRevision?: number } | null;
  /** Who recorded this version. Omitted means `manual` (the editor). */
  source?: OntologyVersionSource;
  changeDescription?: string | null;
};

export type SaveOntologyWithBindingResult = {
  ontology: OntologyDetail;
  version: OntologyVersionDetail;
  binding: TOntologyBinding | null;
};

/** Compatibility PUT accepts unchanged semantic version labels and always creates a revision snapshot. */
export async function updateOntologyDocument(id: string, input: SaveOntologyWithBindingInput) {
  const saved = await saveVersion(id, input, false);
  return saved.ontology;
}

export function saveOntologyWithBinding(id: string, input: SaveOntologyWithBindingInput) {
  return saveVersion(id, { ...input, binding: input.binding ?? null }, true);
}

/**
 * Saves a version together with the binding captured at that moment.
 *
 * The binding is re-validated against the new content, stamped with the
 * ontology version and frozen into the version row used by agents.
 *
 * The storage port has no cross-repository transaction: the binding is written
 * after the ontology CAS succeeds and before the version append. A crash in
 * between leaves an unversioned save — the same window the non-transactional
 * mongo fallback this replaces had — and never a version pointing at a missing
 * binding.
 */
async function saveVersion(
  id: string,
  input: SaveOntologyWithBindingInput,
  recordPublishedVersion: boolean,
): Promise<SaveOntologyWithBindingResult> {
  const description = input.changeDescription;
  if (description != null && typeof description !== 'string') {
    throw new OntologyDocumentError('changeDescription must be text.', 400, 'INVALID_INPUT');
  }
  const changeDescription = description?.trim() || undefined;
  const parsed = requireValidContent(input.content);
  const bindingInput = input.binding;
  // A content-only PUT carries the last saved binding forward. An independently
  // edited live binding must not silently become part of the new snapshot.
  const inherited = bindingInput === undefined
    ? (await getHeadOntologyVersion(id))?.bindingSnapshot ?? null
    : null;
  const bindingContent = bindingInput
    ? expandEmptyRelationshipJoinColumns(bindingInput.content)
    : inherited?.content;
  const stampVersion = (content: string) => yaml.dump({
    ...(yaml.load(content) as Record<string, unknown>),
    boundOntologyVersion: parsed.metadata.version,
  });
  // Explicit submissions must pass the normal version checks. A carried
  // snapshot is validated against the new ontology after updating its label.
  const candidate = inherited ? stampVersion(inherited.content) : bindingContent;
  const validated = candidate !== undefined
    ? await validateBindingForOntology(candidate, parsed.metadata.ontologyKey, input.content)
    : null;
  const snapshotContent = bindingInput && candidate !== undefined ? stampVersion(candidate) : candidate;

  const store = requireStore();
  const current = bindingInput?.id ? await store.bindings.findById(id, bindingInput.id) : null;
  const conflictingBinding = bindingInput && !bindingInput.id && validated
    ? await store.bindings.findClash(id, validated.bindingKey)
    : null;
  if (conflictingBinding || (bindingInput?.id && (!current || current.revision !== bindingInput.expectedRevision))) {
    throw new OntologyDocumentError(
      'Binding has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }

  // Reserve the number before advancing the revision. A later accepted edit may
  // finish first on another worker; its version must still be the newer one.
  const reservedVersionNumber = await allocateVersionNumber(id);
  const ontology = await writeOntologyContent(id, input);
  let savedBinding: TOntologyBinding | null = null;
  if (bindingInput && validated && snapshotContent !== undefined) {
    const patch = {
      bindingKey: validated.bindingKey,
      boundOntology: validated.boundOntology,
      description: validated.description,
      boundOntologyVersion: ontology.version,
      content: snapshotContent,
      updatedBy: input.actorId,
    };
    const written = current
      ? await store.bindings.updateIfRevision(current.id, current.revision, { ...patch, revision: current.revision + 1 })
      : await store.bindings.insert({
          id: `bind_${randomBytes(8).toString('hex')}`,
          ontologyId: id,
          ...patch,
          revision: 1,
          deletedAt: null,
          createdBy: input.actorId,
        });
    if (!written) {
      throw new OntologyDocumentError(
        'Binding has been modified by another user.',
        409,
        'REVISION_CONFLICT',
      );
    }
    savedBinding = toBinding(written);
  }

  const version = await recordOntologyVersion({
    ontologyId: id,
    content: ontology.content,
    products: ontology.products,
    actorId: input.actorId,
    source: input.source ?? 'manual',
    publishedVersion: recordPublishedVersion ? ontology.version : undefined,
    reservedVersionNumber,
    changeDescription,
    bindingSnapshot: validated?.hasBindings && snapshotContent !== undefined
      ? {
          bindingKey: validated.bindingKey,
          content: snapshotContent,
          sourceBindingId: savedBinding?.id ?? inherited?.sourceBindingId,
          sourceBindingRevision: savedBinding?.revision ?? inherited?.sourceBindingRevision,
        }
      : null,
  });
  return { ontology, version, binding: savedBinding };
}

function sameSnapshot(
  content: string,
  products: OntologyProductGroup[],
  otherContent: string,
  otherProducts: OntologyProductGroup[],
): boolean {
  return content === otherContent && JSON.stringify(products) === JSON.stringify(otherProducts);
}

/** Pin the latest saved version for instantiation without creating another version. */
export async function applyOntologyVersion(
  id: string,
  input: UpdateOntologyInput,
): Promise<OntologyDetail> {
  if (typeof input.content !== 'string') {
    throw new OntologyDocumentError('Ontology content is required.', 400, 'INVALID_INPUT');
  }
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new OntologyDocumentError(
      'expectedRevision must be a positive integer.',
      400,
      'INVALID_INPUT',
    );
  }

  const existing = await requireStore().ontologies.findById(id);
  if (!existing) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  if (existing.revision !== input.expectedRevision) {
    throw new OntologyDocumentError(
      'Ontology has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }

  const parsed = requireValidContent(input.content);
  const definedClassNames = new Set(parsed.classNames);
  const currentProducts = normalizeProducts(existing.products, definedClassNames);
  const products =
    input.products !== undefined
      ? normalizeProducts(input.products, definedClassNames)
      : currentProducts;
  const contentChanged =
    existing.content !== input.content || JSON.stringify(currentProducts) !== JSON.stringify(products);
  // Applying new content can also rename; guard it like the explicit rename.
  if (contentChanged && parsed.metadata.displayName.trim() !== existing.displayName.trim()) {
    await requireAvailableDisplayName(parsed.metadata.displayName, existing.id);
  }

  const head = await getHeadOntologyVersion(id);
  if (!head || !sameSnapshot(input.content, products, head.content, head.products)) {
    throw new OntologyDocumentError('Save a version before applying it.', 409, 'CONFLICT');
  }
  await expandStoredRelationshipJoins(id, parsed.metadata.version, input.actorId);
  return commitOntologyRevision(id, input.expectedRevision, {
    appliedVersionNumber: head.versionNumber,
    ...(input.actorId === undefined ? {} : { updatedBy: input.actorId }),
  }, false);
}

/** One conditional write: the document changes only if nobody bumped the revision meanwhile. */
async function commitOntologyRevision(
  id: string,
  expectedRevision: number,
  fields: OntologyPatch,
  bumpRevision = true,
): Promise<OntologyDetail> {
  const updated = await requireStore().ontologies.casUpdate(
    id,
    expectedRevision,
    fields,
    bumpRevision,
  );
  if (!updated) {
    const exists = await requireStore().ontologies.findById(id);
    if (!exists) {
      throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
    }
    throw new OntologyDocumentError(
      'Ontology has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }
  return toDetail(updated);
}

export async function deleteOntologyDocument(id: string): Promise<{ deleted: true }> {
  const existing = await requireStore().ontologies.findById(id);
  if (!existing) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  await requireStore().ontologies.softDelete(
    id,
    new Date(),
    `${existing.slug}.deleted.${Date.now()}`,
  );
  return { deleted: true };
}

export async function upsertOntologyFromMigration(params: {
  slug: string;
  content: string;
  source?: OntologySource;
}): Promise<'created' | 'updated' | 'skipped'> {
  const store = requireStore().ontologies;
  const parsed = requireValidContent(params.content);
  const slug = slugifyOntologyValue(params.slug);
  const existing = await store.findBySlug(slug);
  if (!existing) {
    await store.insert({
      id: createOntologyId(),
      slug,
      displayName: parsed.metadata.displayName,
      ontologyKey: parsed.metadata.ontologyKey,
      version: parsed.metadata.version,
      description: parsed.metadata.description,
      content: params.content,
      contentBytes: Buffer.byteLength(params.content, 'utf8'),
      revision: 1,
      appliedVersionNumber: null,
      stats: parsed.stats,
      source: params.source ?? 'migrated-file',
      products: [],
      deletedAt: null,
    });
    return 'created';
  }

  if (existing.content === params.content) {
    return 'skipped';
  }

  const updated = await store.replace(existing.id, {
    displayName: parsed.metadata.displayName,
    ontologyKey: parsed.metadata.ontologyKey,
    version: parsed.metadata.version,
    description: parsed.metadata.description,
    content: params.content,
    contentBytes: Buffer.byteLength(params.content, 'utf8'),
    stats: parsed.stats,
    revision: existing.revision + 1,
    source: params.source ?? existing.source,
  });
  if (!updated) {
    throw new OntologyDocumentError('Ontology not found.', 404, 'NOT_FOUND');
  }
  return 'updated';
}
