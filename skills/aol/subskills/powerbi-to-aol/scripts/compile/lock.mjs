import crypto from 'node:crypto';

function sha(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

export function updateLock(facts, design) {
  const elementHashes = {};
  for (const [cName, c] of Object.entries(design.concepts || {})) {
    const usedFields = Object.values(c.properties || {}).map((p) => p.from).filter(Boolean);
    const underlying = facts.fields.filter((f) => usedFields.includes(f.name) || usedFields.includes(f.id));
    elementHashes[`concept:${cName}`] = sha(underlying);
  }
  return {
    sourceFingerprint: facts.fingerprint,
    updatedAt: new Date().toISOString(),
    elementHashes,
    snapshot: {
      concepts: Object.keys(design.concepts || {}),
      relationships: Object.keys(design.relationships || {}),
      metrics: Object.keys(design.metrics || {}),
    },
  };
}

export function diffLock(prevLock, nextLock) {
  if (!prevLock) return { changed: [] };
  const changed = [];
  for (const [k, v] of Object.entries(nextLock.elementHashes)) {
    if (prevLock.elementHashes[k] && prevLock.elementHashes[k] !== v) {
      changed.push(k);
    }
  }
  return { changed };
}
