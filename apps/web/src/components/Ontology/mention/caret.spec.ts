import { describe, expect, it } from 'vitest';
import { getTextareaCaretViewportPoint } from './caret';

describe('getTextareaCaretViewportPoint', () => {
  it('returns finite coordinates for a mounted textarea', () => {
    const el = document.createElement('textarea');
    el.value = 'hello\nworld';
    el.style.width = '200px';
    el.style.height = '80px';
    document.body.appendChild(el);
    const point = getTextareaCaretViewportPoint(el, 8);
    expect(Number.isFinite(point.x)).toBe(true);
    expect(Number.isFinite(point.y)).toBe(true);
    expect(point.lineHeight).toBeGreaterThan(0);
    el.remove();
  });
});
