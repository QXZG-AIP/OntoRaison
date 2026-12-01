import { describe, expect, it } from 'vitest';
import { wheelPanTranslation } from './wheelGesture';

const viewport = { tx: 40, ty: -12 };

function wheel(overrides: Partial<Parameters<typeof wheelPanTranslation>[0]>) {
  return {
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    ...overrides,
  };
}

describe('wheelPanTranslation', () => {
  it('lets a plain wheel zoom instead of panning', () => {
    expect(wheelPanTranslation(wheel({ deltaY: 120 }), viewport)).toBeNull();
  });

  it('pans vertically with ctrl + wheel', () => {
    expect(wheelPanTranslation(wheel({ ctrlKey: true, deltaY: 100 }), viewport)).toEqual({
      tx: 40,
      ty: -112,
    });
  });

  it('pans with meta + wheel, following the scroll direction', () => {
    expect(wheelPanTranslation(wheel({ metaKey: true, deltaY: -50 }), viewport)).toEqual({
      tx: 40,
      ty: 38,
    });
  });

  it('pans horizontally and converts line-based deltas to pixels', () => {
    expect(
      wheelPanTranslation(wheel({ ctrlKey: true, deltaMode: 1, deltaX: 2, deltaY: 3 }), viewport),
    ).toEqual({
      tx: 8,
      ty: -60,
    });
  });
});
