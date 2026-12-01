import type { IssueSeverity } from './types';

export const DIAGNOSTIC_ERROR_STROKE = '#a6564e';
export const DIAGNOSTIC_WARNING_STROKE = '#a98a4f';
/** Outer ring beyond the view-count halo (`VIEW_RING_GAP` is 6). */
export const DIAGNOSTIC_RING_GAP = 11;

export function diagnosticStroke(severity: IssueSeverity | null | undefined): string | null {
  if (severity === 'error') {
    return DIAGNOSTIC_ERROR_STROKE;
  }
  if (severity === 'warning') {
    return DIAGNOSTIC_WARNING_STROKE;
  }
  return null;
}

export function diagHaloAttrs(
  severity: IssueSeverity | null | undefined,
  width: number,
  height: number = width,
  round = true,
): Record<string, string | number> {
  const stroke = diagnosticStroke(severity);
  const gap = DIAGNOSTIC_RING_GAP;
  return {
    x: -gap,
    y: -gap,
    width: width + gap * 2,
    height: height + gap * 2,
    rx: round ? height / 2 + gap : 8 + gap / 2,
    ry: round ? height / 2 + gap : 8 + gap / 2,
    fill: 'none',
    stroke: stroke ?? 'none',
    strokeWidth: stroke ? 2 : 0,
    pointerEvents: 'none',
  };
}
