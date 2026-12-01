import './editor.css';

export { default as OntologyEditor } from './OntologyEditor';
export type { OntologyEditorProps } from './OntologyEditor';
export {
  OntologyRuntimeProvider,
  useOntologyRuntime,
  getOntologyRuntime,
} from './runtime';
export type { ActiveOntologyInfo, OntologyRuntimeConfig } from './runtime';
