/// <reference types="vite/client" />
/// <reference types="vitest/globals" />

interface ImportMetaEnv {
  readonly ONTORAISON_VERSION?: string;
  readonly VITE_HOST_APP_URL?: string;
  readonly VITE_ONTOLOGY_API_URL?: string;
  /** Optional gateway base URL; when unset the SPA uses same-origin `/api`. */
  readonly VITE_API_GATEWAY_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
