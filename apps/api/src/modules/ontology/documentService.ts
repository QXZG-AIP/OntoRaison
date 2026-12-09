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
  BindingRecord,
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
import { getHeadOntologyVersion, recordOntologyVersion } from './versionService.js';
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

  const now = new Date();
  const doc = await requireStore().ontologies.insert({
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

  return toDetail(doc);
}

export async function updateOntologyDocument(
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

  if (input.recordVersion) {
    await recordSnapshotIfChanged(existing.id, input.content, products, input.actorId);
  }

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
  binding: { content: string; id?: string; expectedRevision?: number } | null;
  /** Who recorded this version. Omitted means `manual` (the editor). */
  source?: OntologyVersionSource;
};

export type SaveOntologyWithBindingResult = {
  ontology: OntologyDetail;
  version?: OntologyVersionDetail;
  binding: TOntologyBinding | null;
};

/**
 * Saves a draft (or publishes it) together with the binding captured at that
 * moment.
 *
 * The binding is re-validated against the new content, stamped with the
 * ontology version and written in the same call; a publish additionally
 * freezes that binding into the version row, so agents read the ontology and
 * binding that actually shipped together.
 *
 * The storage port has no cross-repository transaction: the binding is written
 * after the ontology CAS succeeds and before the version append. A crash in
 * between leaves an unversioned save — the same window the non-transactional
 * mongo fallback this replaces had — and never a version pointing at a missing
 * binding.
 */
export async function saveOntologyWithBinding(
  id: string,
  input: SaveOntologyWithBindingInput,
  publish: boolean,
): Promise<SaveOntologyWithBindingResult> {
  const parsed = requireValidContent(input.content);
  const bindingInput = input.binding;
  const normalizedContent = bindingInput
    ? expandEmptyRelationshipJoinColumns(bindingInput.content)
    : null;
  const validated = bindingInput
    ? await validateBindingForOntology(
        normalizedContent ?? bindingInput.content,
        parsed.metadata.ontologyKey,
        input.content,
      )
    : null;
  const metadata = validated
    ? {
        bindingKey: validated.bindingKey,
        boundOntology: validated.boundOntology,
        boundOntologyVersion: validated.boundOntologyVersion,
        description: validated.description,
      }
    : null;
  const snapshotContent = bindingInput
    ? yaml.dump({
        ...(yaml.load(normalizedContent ?? bindingInput.content) as Record<string, unknown>),
        boundOntologyVersion: parsed.metadata.version,
      })
    : null;

  const store = requireStore();
  const current: BindingRecord | null = bindingInput
    ? bindingInput.id
      ? await store.bindings.findById(id, bindingInput.id)
      : ((await store.bindings.list(id))[0] ?? null)
    : null;
  if (bindingInput?.id ? current?.revision !== bindingInput.expectedRevision : current !== null) {
    throw new OntologyDocumentError(
      'Binding has been modified by another user.',
      409,
      'REVISION_CONFLICT',
    );
  }

  const ontology = await updateOntologyDocument(id, { ...input, recordVersion: false });
  let savedBinding: TOntologyBinding | null = null;
  if (metadata && snapshotContent !== null) {
    const patch = {
      ...metadata,
      boundOntologyVersion: ontology.version,
      content: snapshotContent,
      updatedBy: input.actorId,
    };
    const written = current
      ? await store.bindings.update(current.id, { ...patch, revision: current.revision + 1 })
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

  if (!publish) {
    return { ontology, binding: savedBinding };
  }
  const version = await recordOntologyVersion({
    ontologyId: id,
    content: ontology.content,
    products: ontology.products,
    actorId: input.actorId,
    source: input.source ?? 'manual',
    publishedVersion: ontology.version,
    bindingSnapshot: savedBinding && validated?.hasBindings
      ? {
          bindingKey: savedBinding.bindingKey,
          content: savedBinding.content,
          sourceBindingId: savedBinding.id,
          sourceBindingRevision: savedBinding.revision,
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

/** Pin the current ontology content as the version agents should use. */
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

  const snapshotContent = contentChanged ? input.content : existing.content;
  await expandStoredRelationshipJoins(existing.id, parsed.metadata.version, input.actorId);
  const pinned = await recordSnapshotIfChanged(
    existing.id,
    snapshotContent,
    products,
    input.actorId,
    true,
  );

  const fields: Record<string, unknown> = {
    appliedVersionNumber: pinned.versionNumber,
    ...(input.actorId === undefined ? {} : { updatedBy: input.actorId }),
  };
  if (contentChanged) {
    Object.assign(fields, {
      displayName: parsed.metadata.displayName,
      ontologyKey: parsed.metadata.ontologyKey,
      version: parsed.metadata.version,
      description: parsed.metadata.description,
      content: input.content,
      contentBytes: Buffer.byteLength(input.content, 'utf8'),
      stats: parsed.stats,
      products,
    });
  }
  return commitOntologyRevision(existing.id, input.expectedRevision, fields, contentChanged);
}

/**
 * Writes the snapshot before the document so a crash never leaves a pin
 * pointing at a missing version. Reuses the head when it already matches,
 * which keeps a retried save or apply from creating a duplicate version.
 */
async function recordSnapshotIfChanged(
  ontologyId: string,
  content: string,
  products: OntologyProductGroup[],
  actorId: string | undefined,
  normalizeBindingSnapshot = false,
): Promise<{ versionNumber: number }> {
  const head = await getHeadOntologyVersion(ontologyId);
  if (head && sameSnapshot(content, products, head.content, head.products)) {
    if (normalizeBindingSnapshot && head.bindingSnapshot) {
      const bindingContent = expandEmptyRelationshipJoinColumns(head.bindingSnapshot.content);
      if (bindingContent !== head.bindingSnapshot.content) {
        return recordOntologyVersion({
          ontologyId, content, products, actorId,
          bindingSnapshot: { ...head.bindingSnapshot, content: bindingContent },
        });
      }
    }
    return { versionNumber: head.versionNumber };
  }
  const recorded = await recordOntologyVersion({
    ontologyId,
    content,
    products,
    source: 'manual',
    actorId,
  });
  return { versionNumber: recorded.versionNumber };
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
