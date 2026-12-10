import { describe, expect, it } from 'vitest';
import {
  dismissGraphHint,
  GRAPH_HINT_STORAGE_KEY,
  readGraphHintDismissed,
} from './FirstVisitHint';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('graph hint dismissal', () => {
  it('is not dismissed on a fresh browser', () => {
    expect(readGraphHintDismissed(memoryStorage())).toBe(false);
  });

  it('remembers the dismissal', () => {
    const storage = memoryStorage();
    dismissGraphHint(storage);
    expect(storage.getItem(GRAPH_HINT_STORAGE_KEY)).toBe('1');
    expect(readGraphHintDismissed(storage)).toBe(true);
  });

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => dismissGraphHint(broken)).not.toThrow();
    expect(readGraphHintDismissed(broken)).toBe(false);
  });
});
