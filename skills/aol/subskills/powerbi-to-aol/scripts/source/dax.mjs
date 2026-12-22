// DAX dependency extractor and whitelist expression analyzer.

function stripCommentsAndStrings(dax) {
  return dax
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/"(?:""|[^"])*"/g, '""');
}

function tryParseSimpleAgg(expr) {
  const s = expr.trim();
  const aggMatch = s.match(/^(SUM|AVERAGE|AVG|COUNT|DISTINCTCOUNT|MIN|MAX)\s*\(\s*(?:'([^']+)'|([A-Za-z0-9_\u4e00-\u9fa5]+))\[([^\]]+)\]\s*\)$/i);
  if (aggMatch) {
    return {
      op: aggMatch[1].toLowerCase() === 'avg' ? 'average' : aggMatch[1].toLowerCase(),
      table: aggMatch[2] || aggMatch[3],
      column: aggMatch[4],
    };
  }
  const countRowsMatch = s.match(/^COUNTROWS\s*\(\s*(?:'([^']+)'|([A-Za-z0-9_\u4e00-\u9fa5]+))\s*\)$/i);
  if (countRowsMatch) {
    return { op: 'countrows', table: countRowsMatch[1] || countRowsMatch[2] };
  }
  const divideMatch = s.match(/^DIVIDE\s*\(([\s\S]+)\)$/i);
  if (divideMatch) {
    // Split top-level args
    const args = splitTopLevelArgs(divideMatch[1]);
    if (args.length >= 2) {
      const num = tryParseSimpleAgg(args[0]);
      const den = tryParseSimpleAgg(args[1]);
      if (num && den) return { op: 'divide', numerator: num, denominator: den };
    }
  }
  return null;
}

function splitTopLevelArgs(str) {
  const args = [];
  let depth = 0;
  let cur = '';
  for (const ch of str) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      args.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

export function parseDax(expression) {
  if (!expression || typeof expression !== 'string') {
    return { columnRefs: [], tableRefs: [], measureRefs: [], useRelationships: [], ast: null };
  }
  const cleaned = stripCommentsAndStrings(expression);

  const columnRefs = [];
  const colSeen = new Set();
  const tableRefs = new Set();
  const measureRefs = new Set();
  const useRelationships = [];

  // Qualified table[column] refs
  const qualRe = /(?:'((?:''|[^'])+)'|([A-Za-z_\u4e00-\u9fa5][A-Za-z0-9_\u4e00-\u9fa5]*))\[([^\]]+)\]/g;
  const matchedSpans = [];
  for (const m of cleaned.matchAll(qualRe)) {
    const table = (m[1] ? m[1].replaceAll("''", "'") : m[2]).trim();
    const column = m[3].trim();
    const key = `${table}.${column}`;
    if (!colSeen.has(key)) {
      colSeen.add(key);
      columnRefs.push({ table, column });
    }
    tableRefs.add(table);
    matchedSpans.push([m.index, m.index + m[0].length]);
  }

  // Standalone [Measure] refs not part of Table[Col]
  const standaloneRe = /\[([^\]]+)\]/g;
  for (const m of cleaned.matchAll(standaloneRe)) {
    const inside = matchedSpans.some(([a, b]) => m.index >= a && m.index < b);
    if (!inside) measureRefs.add(m[1].trim());
  }

  // COUNTROWS(Table) / ALL(Table) / VALUES(Table)
  const tblFnRe = /\b(?:COUNTROWS|ALL|ALLSELECTED|ALLEXCEPT|FILTER|RELATEDTABLE)\s*\(\s*(?:'((?:''|[^'])+)'|([A-Za-z_\u4e00-\u9fa5][A-Za-z0-9_\u4e00-\u9fa5]*))/gi;
  for (const m of cleaned.matchAll(tblFnRe)) {
    tableRefs.add((m[1] ? m[1].replaceAll("''", "'") : m[2]).trim());
  }

  // USERELATIONSHIP(A[x], B[y])
  const urRe = /\bUSERELATIONSHIP\s*\(([^,]+),([^)]+)\)/gi;
  for (const m of cleaned.matchAll(urRe)) {
    useRelationships.push({ from: m[1].trim(), to: m[2].trim() });
  }

  return {
    columnRefs,
    tableRefs: [...tableRefs],
    measureRefs: [...measureRefs],
    useRelationships,
    ast: tryParseSimpleAgg(cleaned),
  };
}
