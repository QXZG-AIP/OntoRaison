// Allow-listed OntoRaison Platform REST client.
// Explicitly excludes /apply and all instance/index upload endpoints.

const ALLOWED_PATTERNS = [
  /^GET \/api\/ontologies$/,
  /^POST \/api\/ontologies$/,
  /^GET \/api\/ontologies\/[^/]+$/,
  /^PUT \/api\/ontologies\/[^/]+$/,
  /^POST \/api\/ontologies\/[^/]+\/versions$/,
  /^GET \/api\/ontologies\/[^/]+\/confirmations$/,
  /^PUT \/api\/ontologies\/[^/]+\/confirmations$/,
  /^GET \/api\/datasources$/,
  /^POST \/api\/datasources\/test$/,
  /^GET \/api\/datasources\/[^/]+\/schema$/,
  /^POST \/api\/datasources\/[^/]+\/query$/,
];

export function createPlatformClient({ baseUrl = 'http://127.0.0.1:3088', fetchImpl = globalThis.fetch } = {}) {
  const base = baseUrl.replace(/\/$/, '');

  async function _request(method, endpoint, body) {
    const key = `${method.toUpperCase()} ${endpoint.split('?')[0]}`;
    if (!ALLOWED_PATTERNS.some((re) => re.test(key))) {
      throw new Error(`Endpoint not allowed by powerbi-to-aol allow-list: ${key}`);
    }
    const res = await fetchImpl(`${base}${endpoint}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Platform API ${key} failed (${res.status}): ${txt.slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  // The platform wraps CRUD responses in a named envelope ({ ontology },
  // { ontologies }, { datasources }); older deployments returned the payload
  // directly. Normalize both shapes here so callers always see the entity/list.
  const listOf = (res, key) => (Array.isArray(res) ? res : res?.[key] ?? res?.items ?? []);
  const entityOf = (res, key) => res?.[key] ?? res;

  return {
    _request,
    listOntologies: async () => listOf(await _request('GET', '/api/ontologies'), 'ontologies'),
    createOntology: async (body) => entityOf(await _request('POST', '/api/ontologies', body), 'ontology'),
    getOntology: async (id) => entityOf(await _request('GET', `/api/ontologies/${encodeURIComponent(id)}`), 'ontology'),
    updateOntology: async (id, body) => entityOf(await _request('PUT', `/api/ontologies/${encodeURIComponent(id)}`, body), 'ontology'),
    publishVersion: (id, body) => _request('POST', `/api/ontologies/${encodeURIComponent(id)}/versions`, body),
    getConfirmations: (id) => _request('GET', `/api/ontologies/${encodeURIComponent(id)}/confirmations`),
    putConfirmations: (id, body) => _request('PUT', `/api/ontologies/${encodeURIComponent(id)}/confirmations`, body),
    listDatasources: async () => listOf(await _request('GET', '/api/datasources'), 'datasources'),
    testDatasource: (id) => _request('POST', '/api/datasources/test', { id, connection: {} }),
    getDatasourceSchema: (id) => _request('GET', `/api/datasources/${encodeURIComponent(id)}/schema`),
    queryDatasource: (id, sql) => _request('POST', `/api/datasources/${encodeURIComponent(id)}/query`, { sql }),
  };
}
