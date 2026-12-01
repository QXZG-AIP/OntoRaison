/**
 * Registry accounting for the removed inline-relation rules.
 *
 * Port of $PY/tests/test_removed_inline_relation_rules.py: R39/R41/R42/B5/B26/
 * R52 were deleted and MUST stay deleted, and the full registry is pinned at
 * 42 rules = 19 core + 23 binding (36 = 19 R + 17 B plus B27 → 37, then
 * B28–B33 − B26 → 42).
 */
import { describe, expect, it } from 'vitest';
import { listRules } from '../src/index.js';

describe('removed inline relation rules', () => {
  it('R39/R41/R42/B5/B26/R52 stay removed and the registry totals 42', () => {
    const ids = new Set(Object.keys(listRules()));
    expect(ids.has('R39')).toBe(false);
    expect(ids.has('R41')).toBe(false);
    expect(ids.has('R42')).toBe(false);
    expect(ids.has('B5')).toBe(false);
    expect(ids.has('B26')).toBe(false);
    expect(ids.has('R52')).toBe(false);
    // 37 (19 R + 18 B) + B28–B33 (6) − B26 (1) → 42 (19 R + 23 B).
    expect(ids.size).toBe(42);
    expect([...ids].filter((k) => k.startsWith('R')).length).toBe(19);
    expect([...ids].filter((k) => k.startsWith('B')).length).toBe(23);
  });
});
