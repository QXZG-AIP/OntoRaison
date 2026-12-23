// Live execution verification for classes and relationships.

import { quoteIdentifier } from './dialects.mjs';

const firstRow = (res) => (res?.rows || res || [])[0] || {};

export async function verifyCandidates(queryFn, classCandidates) {
  const results = [];
  for (const cand of classCandidates) {
    if (cand.status !== 'ready') {
      results.push(cand);
      continue;
    }
    if (cand.identity.length === 0) {
      results.push({ ...cand, status: 'unsupported', reason: 'No identity to verify.' });
      continue;
    }

    const keys = cand.identity.map((k) => quoteIdentifier(k, cand.datasourceType));
    try {
      await queryFn(cand.datasourceId, `SELECT * FROM (${cand.sql}) AS _v LIMIT 5`);
      const row = firstRow(await queryFn(
        cand.datasourceId,
        `SELECT COUNT(*) AS total_rows, SUM(CASE WHEN ${keys.map((k) => `${k} IS NULL`).join(' OR ')} THEN 1 ELSE 0 END) AS null_rows FROM (${cand.sql}) AS _v`,
      ));
      // Checks the whole identity: one column of a composite key is not unique by itself.
      const dup = firstRow(await queryFn(
        cand.datasourceId,
        `SELECT COUNT(*) AS duplicate_keys FROM (SELECT ${keys.join(', ')} FROM (${cand.sql}) AS _v GROUP BY ${keys.join(', ')} HAVING COUNT(*) > 1) AS _d`,
      ));
      const totalRows = Number(row.total_rows ?? NaN);
      const nullRows = totalRows === 0 ? 0 : Number(row.null_rows ?? NaN);
      const duplicateKeys = Number(dup.duplicate_keys ?? NaN);
      if ([totalRows, nullRows, duplicateKeys].some(Number.isNaN)) throw new Error('unexpected verification result');
      const evidence = { totalRows, nullRows, duplicateKeys, verifiedAt: new Date().toISOString() };
      const identityUnique = nullRows === 0 && duplicateKeys === 0;
      // Aggregate-only events may contain repeated keys; instances may not.
      if (!identityUnique && cand.requiresUniqueIdentity) {
        results.push({
          ...cand,
          status: 'unsupported',
          reason: `Identity [${cand.identity.join(', ')}] failed uniqueness/non-null check (rows=${totalRows}, nullRows=${nullRows}, duplicateKeys=${duplicateKeys})`,
          evidence,
        });
      } else {
        results.push({ ...cand, status: 'verified', identityUnique, evidence });
      }
    } catch (err) {
      results.push({ ...cand, status: 'unsupported', reason: `Query verification failed: ${err.message}` });
    }
  }
  return results;
}

export async function verifyRelationships(queryFn, candidates) {
  const results = [];
  for (const cand of candidates) {
    if (cand.status !== 'ready') {
      results.push(cand);
      continue;
    }
    const { holder, target, columns, targetColumns } = cand;
    const q = (name) => quoteIdentifier(name, holder.datasourceType);
    const present = columns.map((c) => `s.${q(c)} IS NOT NULL`).join(' AND ');
    const join = columns.map((c, i) => `s.${q(c)} = t.${q(targetColumns[i])}`).join(' AND ');
    try {
      const linked = Number(firstRow(await queryFn(holder.datasourceId, `SELECT COUNT(*) AS n FROM (${holder.sql}) AS s WHERE ${present}`)).n ?? NaN);
      const matched = Number(firstRow(await queryFn(holder.datasourceId, `SELECT COUNT(*) AS n FROM (${holder.sql}) AS s INNER JOIN (${target.sql}) AS t ON ${join}`)).n ?? NaN);
      if ([linked, matched].some(Number.isNaN)) throw new Error('unexpected verification result');
      const evidence = { linkedRows: linked, matchedRows: matched, orphanRows: linked - matched, verifiedAt: new Date().toISOString() };
      if (linked > 0 && matched === 0) results.push({ ...cand, status: 'unsupported', reason: 'No foreign key value matches the target identity.', evidence });
      else results.push({ ...cand, status: 'verified', evidence });
    } catch (err) {
      results.push({ ...cand, status: 'unsupported', reason: `Relationship verification failed: ${err.message}` });
    }
  }
  return results;
}
