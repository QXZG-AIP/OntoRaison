import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDraft,
  decideDraftRestore,
  isDraftDirty,
  pruneDrafts,
  readDraft,
  writeDraft,
  type StoredDraft,
} from './draftStore';

const remote = {
  revision: 3,
  content: 'ontology: a\n',
  products: [],
  bindingRevision: 2,
  bindingContent: 'binding: b\n',
};

function stored(over: Partial<StoredDraft> = {}): StoredDraft {
  return {
    schema: 1,
    ontologyId: 'o1',
    content: 'ontology: a\n# local\n',
    products: [],
    savedContent: 'ontology: a\n',
    savedProducts: [],
    savedRevision: 3,
    binding: { id: 'b1', revision: 2, content: 'binding: b\n# local\n', saved: 'binding: b\n' },
    updatedAt: Date.now(),
    ...over,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('decideDraftRestore', () => {
  it('loads remote when there is no cache', () => {
    expect(decideDraftRestore(null, remote)).toBe('silent-remote');
  });

  it('restores the cache silently when the remote did not change', () => {
    expect(decideDraftRestore(stored(), remote)).toBe('restore-cache');
  });

  it('opens a conflict when the remote ontology changed', () => {
    expect(decideDraftRestore(stored(), { ...remote, revision: 4 })).toBe('conflict');
  });

  it('opens a conflict when the remote binding changed', () => {
    expect(decideDraftRestore(stored(), { ...remote, bindingRevision: 3 })).toBe('conflict');
  });

  it('ignores a clean cache', () => {
    expect(
      decideDraftRestore(stored({ content: 'ontology: a\n', binding: null }), remote),
    ).toBe('silent-remote');
  });

  it('restores ontology-only drafts when the binding baseline is unknown', () => {
    expect(decideDraftRestore(stored({ binding: null }), remote)).toBe('restore-cache');
  });
});

describe('draft storage', () => {
  it('round-trips a draft and marks dirty state', () => {
    const draft = stored();
    expect(isDraftDirty(draft)).toBe(true);
    expect(writeDraft(draft)).toBe(true);
    expect(readDraft('o1')).toMatchObject({
      ontologyId: 'o1',
      content: draft.content,
      binding: draft.binding,
    });
  });

  it('removes corrupt or unknown-schema entries', () => {
    localStorage.setItem('ontology_draft:v1:o1', '{not-json');
    expect(readDraft('o1')).toBeNull();
    expect(localStorage.getItem('ontology_draft:v1:o1')).toBeNull();

    localStorage.setItem('ontology_draft:v1:o2', JSON.stringify({ schema: 99 }));
    expect(readDraft('o2')).toBeNull();
  });

  it('keeps at most five recent drafts', () => {
    vi.useFakeTimers();
    for (let index = 0; index < 7; index += 1) {
      vi.setSystemTime(index);
      writeDraft(stored({ ontologyId: `o${index}` }));
    }
    expect(localStorage.getItem('ontology_draft:v1:o0')).toBeNull();
    expect(localStorage.getItem('ontology_draft:v1:o1')).toBeNull();
    expect(localStorage.getItem('ontology_draft:v1:o6')).not.toBeNull();
    vi.useRealTimers();
  });

  it('returns false instead of throwing on quota errors', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(writeDraft(stored())).toBe(false);
  });

  it('round-trips a 2 MiB draft within the test budget', () => {
    const content = `ontology: big\n# ${'x'.repeat(2 * 1024 * 1024)}\n`;
    const started = performance.now();
    expect(writeDraft(stored({ content, savedContent: 'older' }))).toBe(true);
    expect(readDraft('o1')?.content).toBe(content);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('drops drafts older than 30 days', () => {
    const stale = stored({ updatedAt: Date.now() - 31 * 24 * 60 * 60 * 1000 });
    localStorage.setItem('ontology_draft:v1:o1', JSON.stringify(stale));
    expect(readDraft('o1', Date.now())).toBeNull();
  });

  it('treats product-only changes as dirty and conflicting when the remote baseline moved', () => {
    const product = {
      id: 'p1',
      name: 'P1',
      code: 'P1',
      entityNames: ['Thing'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const cached = stored({ products: [product], savedProducts: [] });
    expect(isDraftDirty(cached)).toBe(true);
    expect(
      decideDraftRestore(cached, {
        ...remote,
        products: [{ ...product, name: 'P2' }],
      }),
    ).toBe('conflict');
  });

  it('removes entries with a malformed binding block', () => {
    localStorage.setItem(
      'ontology_draft:v1:o1',
      JSON.stringify(stored({ binding: { id: 'b1' } as never })),
    );
    expect(readDraft('o1')).toBeNull();
  });

  it('clears a stored draft explicitly', () => {
    expect(writeDraft(stored())).toBe(true);
    clearDraft('o1');
    expect(readDraft('o1')).toBeNull();
  });

  it('removes entries whose cached products are malformed', () => {
    localStorage.setItem(
      'ontology_draft:v1:o1',
      JSON.stringify(stored({ products: [{ id: 'p1' }] as never })),
    );
    expect(readDraft('o1')).toBeNull();
  });

  it('prunes expired entries without skipping the following valid keys', () => {
    vi.useFakeTimers();
    vi.setSystemTime(31 * 24 * 60 * 60 * 1000);
    localStorage.setItem(
      'ontology_draft:v1:old',
      JSON.stringify(stored({ ontologyId: 'old', updatedAt: 0 })),
    );
    localStorage.setItem(
      'ontology_draft:v1:new',
      JSON.stringify(stored({ ontologyId: 'new', updatedAt: Date.now() })),
    );
    pruneDrafts();
    expect(localStorage.getItem('ontology_draft:v1:old')).toBeNull();
    expect(localStorage.getItem('ontology_draft:v1:new')).not.toBeNull();
    vi.useRealTimers();
  });
});
