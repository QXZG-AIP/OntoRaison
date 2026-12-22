// Allow-listed OntoRaison Platform REST client.
// Explicitly excludes /apply and all instance/index upload endpoints.

const ALLOWED_PATTERNS = [
  /^GET \/api\/v1\/ontologies$/,
  /^POST \/api\/v1\/ontologies$/,
  /^GET \/api\/v1\/ontologies\/[^/]+$/,
  /^PUT \/api\/v1\/ontologies\/[^/]+$/,
  /^POST \/api\/v1\/ontologies\/[^/]+\/versions$/,
  /^GET \/api\/v1\/ontologies\/[^/]+\/confirmations$/,
  /^PUT \/api\/v1\/ontologies\/[^/]+\/confirmations$/,
  /^GET \/api\/v1\/datasources$/,
  /^POST \/api\/v1\/datasources\/[^/]+\/test$/,
  /^GET \/api\/v1\/datasources\/[^/]+\/schema$/,
  /^POST \/api\/v1\/datasources\/[^/]+\/query$/,
];

export function createPlatformClient({ baseUrl = 'http://127.0.0.1:3001', fetchImpl = globalThis.fetch } = {}) {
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

  return {
    _request,
    listOntologies: () => _request('GET', '/api/v1/ontologies'),
    createOntology: (body) => _request('POST', '/api/v1/ontologies', body),
    getOntology: (id) => _request('GET', `/api/v1/ontologies/${encodeURIComponent(id)}`),
    updateOntology: (id, body) => _request('PUT', `/api/v1/ontologies/${encodeURIComponent(id)}`, body),
    publishVersion: (id, body) => _request('POST', `/api/v1/ontologies/${encodeURIComponent(id)}/versions`, body),
    getConfirmations: (id) => _request('GET', `/api/v1/ontologies/${encodeURIComponent(id)}/confirmations`),
    putConfirmations: (id, body) => _request('PUT', `/api/v1/ontologies/${encodeURIComponent(id)}/confirmations`, body),
    listDatasources: () => _request('GET', '/api/v1/datasources'),
    testDatasource: (id) => _request('POST', `/api/v1/datasources/${encodeURIComponent(id)}/test`),
    getDatasourceSchema: (id) => _request('GET', `/api/v1/datasources/${encodeURIComponent(id)}/schema`),
    queryDatasource: (id, sql) => _request('POST', `/api/v1/datasources/${encodeURIComponent(id)}/query`, { sql }),
  };
}
