export interface OntologyWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface OntologyCanvasTranslation {
  tx: number;
  ty: number;
}

/**
 * The ontology canvas zooms on a plain wheel and pans on ctrl/meta + wheel.
 * Returns the translated viewport for pan gestures, or null to leave the
 * event to the graph's zoom handling.
 */
export function wheelPanTranslation(
  event: OntologyWheelInput,
  translation: OntologyCanvasTranslation,
): OntologyCanvasTranslation | null {
  if (!event.ctrlKey && !event.metaKey) {
    return null;
  }
  // Wheel deltas are expressed in pixels, lines (1) or pages (2).
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
  return {
    tx: translation.tx - event.deltaX * unit,
    ty: translation.ty - event.deltaY * unit,
  };
}
