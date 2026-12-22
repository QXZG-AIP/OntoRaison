const SECRET_KV_RE = /\b(pwd|password|pass|secret|token|apikey|api_key|access_token|accesskey|accountkey|sharedaccesssignature|sas|clientsecret|client_secret)\s*=\s*("[^"]*"|'[^']*'|[^;,\s\])\}]+)/gi;

export function redactCredentials(input) {
  if (typeof input !== 'string') return input;
  return input.replace(SECRET_KV_RE, (match, key, val) => {
    const quoted = val.startsWith('"') ? '"[REDACTED]"' : val.startsWith("'") ? "'[REDACTED]'" : '[REDACTED]';
    return `${key}=${quoted}`;
  });
}

export function redactDeep(value) {
  if (typeof value === 'string') return redactCredentials(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(password|pwd|secret|token|apikey|api_key|accesskey|clientsecret)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactDeep(v);
      }
    }
    return out;
  }
  return value;
}
