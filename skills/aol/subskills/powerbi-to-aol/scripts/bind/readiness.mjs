// Phase 2 datasource readiness check.

export async function checkDatasourceReadiness(client, blueprint) {
  const raw = await client.listDatasources();
  const platformDs = Array.isArray(raw) ? raw : raw?.items || [];

  const matched = {};
  const missing = [];

  for (const req of blueprint.datasources || []) {
    const candidates = platformDs.filter((p) => {
      const pType = String(p.dbtype || p.type || '').toLowerCase();
      const typeMatch = !req.dialect || req.dialect === 'unknown' || pType === req.dialect.toLowerCase();
      return typeMatch;
    });

    const scored = [];
    for (const cand of candidates) {
      try {
        const testRes = await client.testDatasource(cand.id);
        if (testRes && testRes.ok === false) continue;
        const schema = await client.getDatasourceSchema(cand.id);
        const tableNames = new Set((schema?.tables || []).map((t) => String(t.name || '').toLowerCase()));
        const hitCount = (req.objects || []).filter((o) => tableNames.has(o.toLowerCase()) || tableNames.has(o.split('.').pop().toLowerCase())).length;
        if (req.objects.length === 0 || hitCount > 0) {
          scored.push({ cand, hitCount, schema });
        }
      } catch {
        // Candidate unreachable
      }
    }

    scored.sort((a, b) => b.hitCount - a.hitCount);
    if (scored.length === 0) {
      missing.push({
        id: req.id,
        dialect: req.dialect,
        hints: req.hints,
        objects: req.objects,
        requiredPermission: 'SELECT (read-only)',
      });
    } else {
      const best = scored[0];
      // Minimal read-only query verification
      let queryOk = true;
      try {
        await client.queryDatasource(best.cand.id, 'SELECT 1 AS ok');
      } catch {
        queryOk = false;
      }
      if (!queryOk) {
        missing.push({
          id: req.id,
          dialect: req.dialect,
          hints: req.hints,
          objects: req.objects,
          requiredPermission: 'SELECT (read-only) — minimal query failed',
        });
      } else {
        matched[req.id] = {
          platformId: best.cand.id,
          platformName: best.cand.name,
          type: best.cand.dbtype || best.cand.type,
          hitCount: best.hitCount,
        };
      }
    }
  }

  const total = (blueprint.datasources || []).length;
  const matchedCount = Object.keys(matched).length;
  let status = 'ready';
  if (total > 0 && matchedCount === 0) status = 'waiting_datasource';
  else if (matchedCount < total) status = 'partial_ready';

  return { status, matched, missing };
}
