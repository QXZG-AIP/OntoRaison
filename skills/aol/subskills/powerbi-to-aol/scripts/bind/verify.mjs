// Live execution verification for classes, relationships, and metrics.

export async function verifyCandidates(queryFn, classCandidates) {
  const results = [];
  for (const cand of classCandidates) {
    if (cand.status !== 'ready') {
      results.push(cand);
      continue;
    }

    try {
      // 1. Verify query is executable
      await queryFn(cand.datasourceId, `SELECT * FROM (${cand.sql}) AS _v LIMIT 5`);

      // 2. Verify primary key non-null and unique if identity is declared
      const pk = cand.identity?.[0];
      if (pk) {
        const res = await queryFn(
          cand.datasourceId,
          `SELECT COUNT(*) AS total_rows, COUNT(${pk}) AS non_null_rows, COUNT(DISTINCT ${pk}) AS distinct_rows FROM (${cand.sql}) AS _v`,
        );
        const row = (res?.rows || res || [])[0] || {};
        const total = Number(row.total_rows ?? 0);
        const nonNull = Number(row.non_null_rows ?? 0);
        const distinct = Number(row.distinct_rows ?? 0);
        if (total > 0 && (nonNull < total || distinct < total)) {
          results.push({
            ...cand,
            status: 'unsupported',
            reason: `Primary key "${pk}" failed uniqueness/non-null check (total=${total}, nonNull=${nonNull}, distinct=${distinct})`,
          });
          continue;
        }
        results.push({
          ...cand,
          status: 'verified',
          evidence: { totalRows: total, distinctKeys: distinct, verifiedAt: new Date().toISOString() },
        });
      } else {
        results.push({
          ...cand,
          status: 'verified',
          evidence: { verifiedAt: new Date().toISOString() },
        });
      }
    } catch (err) {
      results.push({
        ...cand,
        status: 'unsupported',
        reason: `Query verification failed: ${err.message}`,
      });
    }
  }
  return results;
}
