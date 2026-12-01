import base from './tailwind.config.js';

/** Library build: utilities apply only inside the editor host and never reset the host page. */
export default {
  ...base,
  important: '.ontology-editor-host',
  corePlugins: { preflight: false },
};
