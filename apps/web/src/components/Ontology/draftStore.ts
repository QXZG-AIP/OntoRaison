import type { TOntologyProduct } from 'librechat-data-provider';

const PREFIX = 'ontology_draft:v1:';
const SCHEMA = 1;
const MAX_DRAFTS = 5;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type StoredBindingDraft = {
  id: string | null;
  revision: number;
  content: string;
  saved: string;
};

export type StoredDraft = {
  schema: 1;
  ontologyId: string;
  content: string;
  products: TOntologyProduct[];
  savedContent: string;
  savedProducts: TOntologyProduct[];
  savedRevision: number;
  binding: StoredBindingDraft | null;
  updatedAt: number;
};

export type RemoteDraftSnapshot = {
  revision: number;
  content: string;
  products: TOntologyProduct[];
  bindingRevision: number;
  bindingContent: string | null;
};

export type RestoreDecision = 'silent-remote' | 'restore-cache' | 'conflict';

const draftKey = (ontologyId: string) => `${PREFIX}${ontologyId}`;

function sameProducts(a: TOntologyProduct[], b: TOntologyProduct[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isDraftDirty(draft: StoredDraft): boolean {
  return (
    draft.content !== draft.savedContent ||
    !sameProducts(draft.products, draft.savedProducts) ||
    (draft.binding != null && draft.binding.content !== draft.binding.saved)
  );
}

/**
 * Only an actual remote change can make the cached draft ambiguous.
 * If the remote baseline still matches the cache, restoring the cache is safe
 * and must not interrupt the user with a dialog.
 */
export function decideDraftRestore(
  cached: StoredDraft | null,
  remote: RemoteDraftSnapshot,
): RestoreDecision {
  if (!cached || cached.schema !== SCHEMA || !isDraftDirty(cached)) {
    return 'silent-remote';
  }
  const ontologySame =
    cached.savedRevision === remote.revision &&
    cached.savedContent === remote.content &&
    sameProducts(cached.savedProducts, remote.products);
  if (!cached.binding) {
    return ontologySame ? 'restore-cache' : 'conflict';
  }
  const bindingSame =
    cached.binding.revision === remote.bindingRevision &&
    cached.binding.saved === (remote.bindingContent ?? '');
  return ontologySame && bindingSame ? 'restore-cache' : 'conflict';
}

function isBindingDraft(value: unknown): value is StoredBindingDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const binding = value as Partial<StoredBindingDraft>;
  return (
    (binding.id === null || typeof binding.id === 'string') &&
    typeof binding.revision === 'number' &&
    typeof binding.content === 'string' &&
    typeof binding.saved === 'string'
  );
}

function isStoredProduct(value: unknown): value is TOntologyProduct {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const product = value as Partial<TOntologyProduct>;
  return (
    typeof product.id === 'string' &&
    typeof product.name === 'string' &&
    typeof product.code === 'string' &&
    Array.isArray(product.entityNames) &&
    product.entityNames.every((name) => typeof name === 'string') &&
    (product.thumbnail === undefined || typeof product.thumbnail === 'string') &&
    typeof product.createdAt === 'string' &&
    typeof product.updatedAt === 'string'
  );
}

function isStoredDraft(value: unknown): value is StoredDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const draft = value as Partial<StoredDraft>;
  return (
    draft.schema === SCHEMA &&
    typeof draft.ontologyId === 'string' &&
    typeof draft.content === 'string' &&
    typeof draft.savedContent === 'string' &&
    typeof draft.savedRevision === 'number' &&
    Array.isArray(draft.products) &&
    draft.products.every(isStoredProduct) &&
    Array.isArray(draft.savedProducts) &&
    draft.savedProducts.every(isStoredProduct) &&
    (draft.binding === null || isBindingDraft(draft.binding)) &&
    typeof draft.updatedAt === 'number'
  );
}

export function readDraft(ontologyId: string, now = Date.now()): StoredDraft | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  const raw = localStorage.getItem(draftKey(ontologyId));
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isStoredDraft(parsed) || now - parsed.updatedAt > MAX_AGE_MS) {
      localStorage.removeItem(draftKey(ontologyId));
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(draftKey(ontologyId));
    return null;
  }
}

export function writeDraft(draft: StoredDraft): boolean {
  if (typeof localStorage === 'undefined') {
    return false;
  }
  try {
    localStorage.setItem(draftKey(draft.ontologyId), JSON.stringify({ ...draft, updatedAt: Date.now() }));
    pruneDrafts();
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(ontologyId: string): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.removeItem(draftKey(ontologyId));
  } catch {
    // ignore
  }
}

export function pruneDrafts(now = Date.now()): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  const storageKeys: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const storageKey = localStorage.key(index);
    if (storageKey?.startsWith(PREFIX)) {
      storageKeys.push(storageKey);
    }
  }
  const entries: StoredDraft[] = [];
  for (const storageKey of storageKeys) {
    const draft = readDraft(storageKey.slice(PREFIX.length), now);
    if (draft) {
      entries.push(draft);
    }
  }
  entries.sort((a, b) => b.updatedAt - a.updatedAt);
  entries.slice(MAX_DRAFTS).forEach((draft) => clearDraft(draft.ontologyId));
}
