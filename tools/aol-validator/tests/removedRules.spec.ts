/**
 * Registry accounting for the removed inline-relation rules.
 *
 * Port of $PY/tests/test_removed_inline_relation_rules.py: R39/R41/R42/B5/B26/
 * R52 were deleted and MUST stay deleted, and the full registry is pinned at
 * 47 rules = 21 core + 26 binding (36 = 19 R + 17 B plus B27 → 37, then
 * B28–B33 − B26 → 42, then R59/R60 → 44, then B34/B36/B37 → 47).
 */
import { describe, expect, it } from 'vitest';
import { listRules } from '../src/index.js';

describe('removed inline relation rules', () => {
  it('R39/R41/R42/B5/B26/R52 stay removed and the registry totals 47', () => {
    const ids = new Set(Object.keys(listRules()));
    expect(ids.has('R39')).toBe(false);
    expect(ids.has('R41')).toBe(false);
    expect(ids.has('R42')).toBe(false);
    expect(ids.has('B5')).toBe(false);
    expect(ids.has('B26')).toBe(false);
    expect(ids.has('R52')).toBe(false);
    // 44 + B34/B36/B37 → 47 (21 R + 26 B).
    expect(ids.size).toBe(47);
    expect([...ids].filter((k) => k.startsWith('R')).length).toBe(21);
    expect([...ids].filter((k) => k.startsWith('B')).length).toBe(26);
  });
});
