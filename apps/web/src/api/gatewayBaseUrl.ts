/**
 * Optional gateway aggregation. When `VITE_API_GATEWAY_BASE_URL` is set, HTTP
 * clients prefix `/ontology-platform/api` and the AOL service `/safe-db-hub`.
 * The open-source build leaves it unset and uses same-origin `/api`.
 *
 * Vite exposes the value at build time via `VITE_API_GATEWAY_BASE_URL`
 * (see vite-env.d.ts).
 */

const VITE_GATEWAY_ENV_KEY = 'VITE_API_GATEWAY_BASE_URL';

export function normalizeGatewayBaseUrl(raw: string | undefined | null): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const s = String(raw).trim();
  if (!s) {
    return undefined;
  }
  return s.replace(/\/+$/, '');
}

/** Read gateway root from Vite `import.meta.env` (SPA / lib build). */
export function readGatewayBaseUrlFromEnv(): string | undefined {
  try {
    const env = import.meta.env;
    if (!env || typeof env !== 'object') {
      return undefined;
    }
    const raw = (env as Record<string, string | undefined>)[VITE_GATEWAY_ENV_KEY];
    return normalizeGatewayBaseUrl(raw);
  } catch {
    return undefined;
  }
}

/** `{gateway}/ontology-platform/api` — axios paths stay `/foo` under this root. */
export function ontologyPlatformApiBaseFromGateway(gatewayBase: string): string {
  const g = normalizeGatewayBaseUrl(gatewayBase);
  if (!g) {
    return '/api';
  }
  return `${g}/ontology-platform/api`;
}

/**
 * Optional AOL service base: `{gateway}/safe-db-hub`, or `/api/aol` for a host BFF.
 * Axios `baseURL` is this root; paths stay `/v1/aol/...`.
 */
export function safeDbHubHttpRootFromGateway(gatewayBase: string): string {
  const g = normalizeGatewayBaseUrl(gatewayBase);
  if (!g) {
    return '/api/aol';
  }
  return `${g}/safe-db-hub`;
}

export function defaultOntologyApiBaseFromGatewayEnv(): string | undefined {
  const g = readGatewayBaseUrlFromEnv();
  return g ? ontologyPlatformApiBaseFromGateway(g) : undefined;
}

export function defaultAolApiBaseFromGatewayEnv(): string | undefined {
  const g = readGatewayBaseUrlFromEnv();
  return g ? safeDbHubHttpRootFromGateway(g) : undefined;
}

/** AOL REST paths (same under a host BFF `/api/aol` or `{gateway}/safe-db-hub`). */
export function aolInstantiatePath(_baseURL?: string): string {
  return '/v1/aol/instantiate';
}

export function aolJobPath(_baseURL: string, jobId: string): string {
  return `/v1/aol/jobs/${encodeURIComponent(jobId)}`;
}
