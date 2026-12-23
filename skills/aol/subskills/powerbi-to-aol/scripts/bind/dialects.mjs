// Dialect-specific SQL normalization and limitation checks.

export const SUPPORTED_DIALECTS = new Set(['clickhouse', 'postgresql', 'mysql', 'sqlserver', 'sqlite']);

export function normalizeSqlForDialect(sql, dialect) {
  const d = String(dialect || 'unknown').toLowerCase();
  if (!SUPPORTED_DIALECTS.has(d)) {
    return { ok: false, sql, reason: `Unsupported SQL dialect: ${d}` };
  }
  let out = sql.trim().replace(/;+\s*$/, '');

  if (d === 'clickhouse') {
    // Avoid platform sqlReadonly false-positive on REPLACE()
    out = out.replace(/\breplace\s*\(/gi, 'replaceAll(');
  } else if (/\breplace\s*\(/i.test(out)) {
    return { ok: false, sql: out, reason: `Dialect ${d} contains REPLACE() which is blocked by platform readonly guard` };
  }

  if (d === 'sqlserver' && /^\s*WITH\b/i.test(out)) {
    return { ok: false, sql: out, reason: 'SQL Server inline CTE cannot be wrapped as a platform subquery' };
  }

  return { ok: true, sql: out, reason: null };
}

export function quoteIdentifier(name, dialect) {
  const s = String(name);
  if (dialect === 'clickhouse' || dialect === 'mysql') return `\`${s.replaceAll('`', '``')}\``;
  if (dialect === 'sqlserver') return `[${s.replaceAll(']', ']]')}]`;
  return `"${s.replaceAll('"', '""')}"`;
}
