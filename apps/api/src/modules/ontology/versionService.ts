import { randomBytes } from 'node:crypto';
import yaml from 'js-yaml';
import type { OntologyProductGroup, OntologyVersionSource } from '@ontology/shared';
import { OntologyDocumentError } from './documentService.js';
import { StorageNotInitializedError, isUniqueViolation } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type { Storage, VersionMetaRecord, VersionRecord } from '../../storage/ports.js';

export type OntologyVersionListItem = {
  versionNumber: number;
  yamlVersion: string | null;
  changeDescription?: string;
  source: OntologyVersionSource;
  createdAt: string;
};

export type OntologyVersionDetail = OntologyVersionListItem & {
  content: string;
  products: OntologyProductGroup[];
  bindingSnapshot: {
    bindingKey: string;
    content: string;
    sourceBindingId?: string;
    sourceBindingRevision?: number;
  } | null;
};

/** One side of a diff: either a version number or the live draft revision. */
export type OntologyDiffSide = {
  versionNumber: number;
  changeDescription?: string;
  createdAt: string;
};

export type OntologyVersionDiff = {
  version: OntologyDiffSide;
  against: OntologyDiffSide;
  /** Normalized so formatting-only differences are not reported as content. */
  ontology: { version: string; against: string };
  binding: { version: string; against: string };
};

/**
 * Re-serializes AOL/binding content through js-yaml so the two sides of a diff
 * share one canonical shape. Mirrors the editor's `formatOntologyYaml` /
 * `formatBindingYaml` semantics — the conflict dialog treats formatting-only
 * differences as unchanged, and this endpoint must agree with it.
 */
function normalizeDiffDocument(content: string | null | undefined): string {
  if (content === null || content === undefined || content.trim() === '') return '';
  const loaded: unknown = yaml.load(content);
  if (loaded === null || loaded === undefined) return '';
  return yaml.dump(loaded, { lineWidth: -1, noRefs: true, sortKeys: false });
}

/** Replaces the old model-registry guard so the thrown message stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new Error('OntologyVersion model is not registered.');
    }
    throw error;
  }
}

function yamlVersion(doc: VersionMetaRecord): string | null {
  if (doc.publishedVersion) return doc.publishedVersion;
  if (doc.content) {
    try {
      const parsed = yaml.load(doc.content) as { version?: unknown } | null;
      if (typeof parsed?.version === 'string') return parsed.version;
    } catch {
      // A malformed historical document should not hide the rest of the history.
    }
  }
  return null;
}

function toListItem(doc: VersionMetaRecord): OntologyVersionListItem {
  return {
    versionNumber: doc.versionNumber,
    yamlVersion: yamlVersion(doc),
    changeDescription: doc.changeDescription,
    source: doc.source,
    createdAt: (doc.createdAt ?? new Date()).toISOString(),
  };
}

function toDetail(doc: VersionRecord): OntologyVersionDetail {
  return {
    ...toListItem(doc),
    content: doc.content,
    products: Array.isArray(doc.products) ? doc.products : [],
    bindingSnapshot: doc.bindingSnapshot ?? null,
  };
}

export async function listOntologyVersions(ontologyId: string): Promise<{
  versions: OntologyVersionListItem[];
  head: OntologyVersionDetail | null;
}> {
  const store = requireStore();
  const metas = await store.versions.listMeta(ontologyId);
  const versions = metas.map(toListItem);
  const head = metas.length > 0 ? await store.versions.head(ontologyId) : null;
  return { versions, head: head ? toDetail(head) : null };
}

/** Latest snapshot only, so callers never load every version body. */
export async function getHeadOntologyVersion(
  ontologyId: string,
): Promise<OntologyVersionDetail | null> {
  const head = await requireStore().versions.head(ontologyId);
  return head ? toDetail(head) : null;
}

export async function getOntologyVersion(
  ontologyId: string,
  versionNumber: number,
): Promise<OntologyVersionDetail | null> {
  const found = await requireStore().versions.get(ontologyId, versionNumber);
  return found ? toDetail(found) : null;
}

/**
 * Two saved versions side by side, normalized for diffing.
 *
 * Throws when either side is missing so the handler answers 404 instead of
 * silently diffing against an empty document.
 */
export async function getOntologyVersionAgainst(
  ontologyId: string,
  versionNumber: number,
  againstNumber: number,
): Promise<OntologyVersionDiff> {
  const store = requireStore();
  const version = await store.versions.get(ontologyId, versionNumber);
  if (!version) {
    throw new OntologyDocumentError(`Ontology version ${versionNumber} not found.`, 404, 'NOT_FOUND');
  }
  const against = await store.versions.get(ontologyId, againstNumber);
  if (!against) {
    throw new OntologyDocumentError(`Ontology version ${againstNumber} not found.`, 404, 'NOT_FOUND');
  }
  return {
    version: toDiffSide(version),
    against: toDiffSide(against),
    ontology: {
      version: normalizeDiffDocument(version.content),
      against: normalizeDiffDocument(against.content),
    },
    binding: {
      version: normalizeDiffDocument(version.bindingSnapshot?.content),
      against: normalizeDiffDocument(against.bindingSnapshot?.content),
    },
  };
}

function toDiffSide(doc: VersionRecord): OntologyDiffSide {
  return {
    versionNumber: doc.versionNumber,
    changeDescription: doc.changeDescription,
    createdAt: (doc.createdAt ?? new Date()).toISOString(),
  };
}

export async function allocateVersionNumber(ontologyId: string): Promise<number> {
  const store = requireStore();
  const floor = await store.versions.maxVersionNumber(ontologyId);
  return store.sequence.allocate(ontologyId, floor);
}

export async function recordOntologyVersion(input: {
  ontologyId: string;
  content: string;
  products: OntologyProductGroup[];
  source?: OntologyVersionSource;
  actorId?: string;
  bindingSnapshot?: OntologyVersionDetail['bindingSnapshot'];
  publishedVersion?: string;
  changeDescription?: string;
  reservedVersionNumber?: number;
}): Promise<OntologyVersionDetail> {
  const store = requireStore();
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt += 1) {
    const versionNumber = input.reservedVersionNumber ?? await allocateVersionNumber(input.ontologyId);
    try {
      const created = await store.versions.append({
        id: `ov_${randomBytes(8).toString('hex')}`,
        ontologyId: input.ontologyId,
        versionNumber,
        publishedVersion: input.publishedVersion,
        changeDescription: input.changeDescription,
        content: input.content,
        products: input.products,
        source: input.source ?? 'manual',
        bindingSnapshot: input.bindingSnapshot ?? null,
        createdBy: input.actorId,
      });
      return toDetail(created);
    } catch (error) {
      // (ontologyId, versionNumber) stays unique as a backstop if the counter ever lags.
      if (input.reservedVersionNumber != null || !isUniqueViolation(error) || attempt >= maxAttempts) {
        throw error;
      }
    }
  }
}
