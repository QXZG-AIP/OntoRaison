// Power Query M & native SQL object extractor (no full SQL AST needed).

const CONNECTOR_PATTERNS = [
  { name: 'Odbc.Query', re: /\bOdbc\.Query\s*\(/i },
  { name: 'Odbc.DataSource', re: /\bOdbc\.DataSource\s*\(/i },
  { name: 'Sql.Database', re: /\bSql\.Database\s*\(/i, dialect: 'sqlserver' },
  { name: 'PostgreSQL.Database', re: /\bPostgreSQL\.Database\s*\(/i, dialect: 'postgresql' },
  { name: 'MySQL.Database', re: /\bMySQL\.Database\s*\(/i, dialect: 'mysql' },
  { name: 'Excel.Workbook', re: /\bExcel\.Workbook\s*\(/i, dialect: 'unsupported' },
  { name: 'Csv.Document', re: /\bCsv\.Document\s*\(/i, dialect: 'unsupported' },
  { name: 'Web.Contents', re: /\bWeb\.Contents\s*\(/i, dialect: 'unsupported' },
  { name: 'Table.FromRows', re: /\bTable\.FromRows\s*\(/i, dialect: 'inline' },
];

function unescapeMString(s) {
  return s.replaceAll('""', '"').replaceAll('#(lf)', '\n').replaceAll('#(cr)', '\r').replaceAll('#(tab)', '\t');
}

function extractStringLiteralsAfter(text, startIdx, maxCount = 2) {
  const out = [];
  let i = startIdx;
  while (i < text.length && out.length < maxCount) {
    if (text[i] === '"') {
      let j = i + 1;
      let val = '';
      while (j < text.length) {
        if (text[j] === '"' && text[j + 1] === '"') {
          val += '"';
          j += 2;
        } else if (text[j] === '"') {
          break;
        } else {
          val += text[j];
          j++;
        }
      }
      out.push(unescapeMString(val));
      i = j + 1;
    } else if (text[i] === ')') {
      break;
    } else {
      i++;
    }
  }
  return out;
}

export function extractSqlObjects(sql) {
  if (!sql || typeof sql !== 'string') return [];
  const cleaned = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");

  const ctes = new Set();
  for (const m of cleaned.matchAll(/\b(?:WITH|,)\s*([A-Za-z_][A-Za-z0-9_]*)\s+AS\s*\(/gi)) {
    ctes.add(m[1].toLowerCase());
  }

  const objects = new Set();
  const fromJoinRe = /\b(?:FROM|JOIN)\s+([`"\[\]A-Za-z0-9_.\u4e00-\u9fa5]+)/gi;
  for (const m of cleaned.matchAll(fromJoinRe)) {
    let raw = m[1].replace(/[`"\[\]]/g, '').trim();
    if (!raw || raw.startsWith('(')) continue;
    if (/^(select|unnest|lateral|values|dual)$/i.test(raw)) continue;
    if (ctes.has(raw.toLowerCase())) continue;
    objects.add(raw);
  }
  return [...objects];
}

function inferDialect(connStr, sql, defaultDialect) {
  if (defaultDialect) return { dialect: defaultDialect, basis: 'connector' };
  const combined = `${connStr || ''}\n${sql || ''}`;
  if (/clickhouse|toDate\(|toStartOf|formatDateTime|Final\b|argMax\(|uniqExact\(/i.test(combined)) {
    return { dialect: 'clickhouse', basis: 'inferred' };
  }
  if (/postgres|pgsql|::[a-z]+/i.test(combined)) return { dialect: 'postgresql', basis: 'inferred' };
  if (/mysql|doris/i.test(combined)) return { dialect: 'mysql', basis: 'inferred' };
  if (/sql\s*server|mssql|\bTOP\s+\d+/i.test(combined)) return { dialect: 'sqlserver', basis: 'inferred' };
  if (/sqlite/i.test(combined)) return { dialect: 'sqlite', basis: 'inferred' };
  return { dialect: 'unknown', basis: 'unknown' };
}

function extractConnHints(connStr) {
  if (!connStr) return {};
  const hints = {};
  for (const [key, re] of [
    ['dsn', /\bdsn\s*=\s*([^;]+)/i],
    ['driver', /\bdriver\s*=\s*([^;]+)/i],
    ['server', /\b(?:server|host)\s*=\s*([^;]+)/i],
    ['database', /\b(?:database|db)\s*=\s*([^;]+)/i],
  ]) {
    const m = connStr.match(re);
    if (m) hints[key] = m[1].trim();
  }
  return hints;
}

export function parseMQuery(expr) {
  if (!expr || typeof expr !== 'string') {
    return { connector: null, dialectHint: 'unknown', dialectBasis: 'unknown', nativeSql: null, objects: [], renames: [], removedColumns: [], connHints: {} };
  }

  let connector = null;
  let defaultDialect = null;
  let matchIdx = -1;
  for (const pat of CONNECTOR_PATTERNS) {
    const m = expr.match(pat.re);
    if (m) {
      connector = pat.name;
      defaultDialect = pat.dialect || null;
      matchIdx = m.index + m[0].length;
      break;
    }
  }

  let connStr = null;
  let nativeSql = null;
  if (matchIdx !== -1) {
    const lits = extractStringLiteralsAfter(expr, matchIdx, 2);
    connStr = lits[0] || null;
    if (connector === 'Odbc.Query' && lits[1]) {
      nativeSql = lits[1];
    }
  }

  const objects = nativeSql ? extractSqlObjects(nativeSql) : [];
  // Also check Item="table", Schema="schema" navigation steps
  const navTable = expr.match(/\[\s*Schema\s*=\s*"([^"]+)"\s*,\s*Item\s*=\s*"([^"]+)"\s*\]/);
  if (navTable && objects.length === 0) {
    objects.push(`${navTable[1]}.${navTable[2]}`);
  } else {
    const navOnly = expr.match(/\[\s*Item\s*=\s*"([^"]+)"\s*\]/);
    if (navOnly && objects.length === 0) objects.push(navOnly[1]);
  }

  const renames = [];
  for (const m of expr.matchAll(/Table\.RenameColumns\s*\([^,]+,\s*\{([\s\S]*?)\}\s*\)/g)) {
    for (const pair of m[1].matchAll(/\{\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\}/g)) {
      renames.push({ from: pair[1], to: pair[2] });
    }
  }

  const removedColumns = [];
  for (const m of expr.matchAll(/Table\.RemoveColumns\s*\([^,]+,\s*\{([\s\S]*?)\}\s*\)/g)) {
    for (const item of m[1].matchAll(/"([^"]+)"/g)) {
      removedColumns.push(item[1]);
    }
  }

  const { dialect, basis } = inferDialect(connStr, nativeSql, defaultDialect);

  return {
    connector,
    dialectHint: dialect,
    dialectBasis: basis,
    nativeSql,
    objects,
    renames,
    removedColumns,
    connHints: extractConnHints(connStr),
  };
}
