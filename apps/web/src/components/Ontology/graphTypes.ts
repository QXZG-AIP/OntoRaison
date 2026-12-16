import type { SceneData } from './observatory';

export type OntologyEntityTarget =
  | { kind: 'ontology' }
  | { kind: 'class'; name: string }
  | { kind: 'property'; owner: string; name: string }
  | { kind: 'relationship'; id: string }
  | { kind: 'function'; owner: string; name: string }
  | { kind: 'metric'; name: string }
  | { kind: 'standard'; name: string };

export type OntologyCanvasPoint = { clientX: number; clientY: number };

export type OntologyCanvasEntityKind = 'class' | 'metric' | 'standard';

export type OntologyGraphControls = {
  snapshot: () => SceneData | null;
  addClass: () => void;
  beginRelationship: () => void;
  autoLayout: () => void;
  fitGraph: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  selectEntity: (target: OntologyEntityTarget | null, options?: { center?: boolean }) => void;
  clearReuseSelection: () => void;
  setReuseSelection: (names: string[]) => void;
  /** Place a node so its center sits on the screen point where the canvas menu opened. */
  pinEntity: (kind: OntologyCanvasEntityKind, name: string, at: OntologyCanvasPoint) => void;
  /** Keep a pinned position when a canvas-created entity is renamed. */
  moveEntity: (kind: OntologyCanvasEntityKind, from: string, to: string) => void;
};

export type ReuseSelectionSnapshot = {
  entities: string[];
  relationCount: number;
};
