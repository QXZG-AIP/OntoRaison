import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_ERROR_STROKE, diagHaloAttrs, diagnosticStroke } from './style';

describe('diagnostic style', () => {
  it('maps severities to theme strokes', () => {
    expect(diagnosticStroke('error')).toBe(DIAGNOSTIC_ERROR_STROKE);
    expect(diagnosticStroke(null)).toBeNull();
  });

  it('hides the halo when there is no severity', () => {
    expect(diagHaloAttrs(null, 64).stroke).toBe('none');
    expect(diagHaloAttrs('error', 64).stroke).toBe(DIAGNOSTIC_ERROR_STROKE);
  });
});
