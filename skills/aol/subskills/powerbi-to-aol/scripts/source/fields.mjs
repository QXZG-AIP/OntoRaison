// Build normalized facts, fold auto-date tables, and merge cross-table business fields.

import { parseDax } from './dax.mjs';
import { parseMQuery } from './m.mjs';

const AUTO_DATE_RE = /^(LocalDateTable_|DateTableTemplate_)/i;

function isAutoDateTable(t) {
  return AUTO_DATE_RE.test(t.name) || Boolean(t.showAsVariationsOnly);
}

export function normalizeFieldName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-\/]+/g, '');
}

function dataTypeFamily(dt) {
  const s = String(dt || '').toLowerCase();
  if (['int64', 'integer', 'int'].includes(s)) return 'number';
  if (['double', 'decimal', 'currency', 'number', 'float'].includes(s)) return 'number';
  if (['datetime', 'date', 'time'].includes(s)) return 'datetime';
  if (['boolean', 'bool'].includes(s)) return 'boolean';
  return 'string';
}

function parseRelEndpoint(full) {
  if (!full) return { table: '', column: '' };
  const s = full.trim();
  const dot = s.lastIndexOf('.');
  if (dot === -1) return { table: '', column: s };
  const unq = (x) => (x.startsWith("'") && x.endsWith("'") ? x.slice(1, -1).replaceAll("''", "'") : x);
  return { table: unq(s.slice(0, dot)), column: unq(s.slice(dot + 1)) };
}

export function buildFacts(sourceModel) {
  const foldedTables = [];
  const reportUsageByKey = new Map();
  for (const u of sourceModel.report?.fieldUsages || []) {
    reportUsageByKey.set(`${u.kind}:${u.table}.${u.field}`, u);
  }

  const partitions = [];
  const tables = [];

  for (const t of sourceModel.tables) {
    const folded = isAutoDateTable(t);
    if (folded) {
      foldedTables.push({ name: t.name, ruleId: 'FOLD_AUTO_DATE_TABLE', columnCount: t.columns.length });
    }

    const tablePartitions = (t.partitions || []).map((p) => {
      if (p.sourceType === 'calculated') {
        const dax = parseDax(p.expression);
        return {
          table: t.name,
          name: p.name,
          kind: 'calculated',
          mode: p.mode,
          dax,
          objects: [],
          nativeSql: null,
          connector: null,
          dialectHint: 'dax',
          dialectBasis: 'calculated',
          connHints: {},
          unresolvedReason: null,
        };
      }
      const m = parseMQuery(p.expression);
      const isExternal = Boolean(m.connector && m.dialectHint !== 'inline');
      return {
        table: t.name,
        name: p.name,
        kind: isExternal ? 'external' : 'inline',
        mode: p.mode,
        connector: m.connector,
        dialectHint: m.dialectHint,
        dialectBasis: m.dialectBasis,
        nativeSql: m.nativeSql,
        objects: m.objects,
        renames: m.renames,
        removedColumns: m.removedColumns,
        connHints: m.connHints,
        unresolvedReason: isExternal && m.objects.length === 0 ? `No physical objects extracted from ${m.connector}` : null,
      };
    });

    if (!folded) partitions.push(...tablePartitions);

    const columns = t.columns.map((c) => {
      const usage = reportUsageByKey.get(`column:${t.name}.${c.name}`) || null;
      const dax = c.isCalculated ? parseDax(c.expression) : null;
      return {
        table: t.name,
        name: c.name,
        lineageTag: c.lineageTag || null,
        dataType: c.dataType || 'unknown',
        sourceColumn: c.sourceColumn || null,
        isCalculated: Boolean(c.isCalculated),
        isHidden: Boolean(c.isHidden),
        isKey: Boolean(c.isKey),
        summarizeBy: c.summarizeBy || null,
        expression: c.expression || null,
        dax,
        reportUsage: usage ? { count: usage.count, pages: usage.pages, aggregations: usage.aggregations } : null,
        stats: 'unknown',
      };
    });

    const measures = (t.measures || []).map((m) => {
      const usage = reportUsageByKey.get(`measure:${t.name}.${m.name}`) || null;
      return {
        table: t.name,
        name: m.name,
        lineageTag: m.lineageTag || null,
        expression: m.expression,
        dax: parseDax(m.expression),
        formatString: m.formatString || null,
        reportUsage: usage ? { count: usage.count, pages: usage.pages } : null,
      };
    });

    tables.push({
      name: t.name,
      lineageTag: t.lineageTag || null,
      folded,
      isHidden: Boolean(t.isHidden),
      columnCount: columns.length,
      measureCount: measures.length,
      columns,
      measures,
      hierarchies: t.hierarchies || [],
      partitions: tablePartitions,
      calculationGroup: t.calculationGroup || null,
    });
  }

  const foldedSet = new Set(foldedTables.map((f) => f.name));
  const relationships = (sourceModel.relationships || []).map((r) => {
    const from = parseRelEndpoint(r.fromColumn);
    const to = parseRelEndpoint(r.toColumn);
    const folded = foldedSet.has(from.table) || foldedSet.has(to.table);
    return {
      name: r.name,
      fromTable: from.table,
      fromColumn: from.column,
      toTable: to.table,
      toColumn: to.column,
      fromCardinality: r.fromCardinality,
      toCardinality: r.toCardinality,
      isActive: r.isActive,
      crossFilteringBehavior: r.crossFilteringBehavior,
      folded,
      ruleId: folded ? 'FOLD_AUTO_DATE_REL' : null,
    };
  });

  // Merge cross-table columns into business fields
  const fieldBuckets = new Map();
  const relKeyPairs = new Map();
  for (const r of relationships) {
    if (r.folded) continue;
    const k1 = `${r.fromTable}.${r.fromColumn}`;
    const k2 = `${r.toTable}.${r.toColumn}`;
    relKeyPairs.set(k1, k2);
  }

  for (const t of tables) {
    if (t.folded) continue;
    for (const c of t.columns) {
      const fam = dataTypeFamily(c.dataType);
      const norm = normalizeFieldName(c.name);
      const bucketKey = `${norm}::${fam}`;
      let bucket = fieldBuckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          id: `f_${fieldBuckets.size + 1}`,
          name: c.name,
          normalizedName: norm,
          typeFamily: fam,
          dataTypes: new Set(),
          basis: 'single',
          occurrences: [],
          reportUsageCount: 0,
          reportAggregations: new Set(),
          isRelKey: false,
        };
        fieldBuckets.set(bucketKey, bucket);
      }
      bucket.dataTypes.add(c.dataType);
      const colKey = `${t.name}.${c.name}`;
      if (relKeyPairs.has(colKey) || [...relKeyPairs.values()].includes(colKey)) {
        bucket.isRelKey = true;
      }
      if (c.reportUsage) {
        bucket.reportUsageCount += c.reportUsage.count;
        for (const a of c.reportUsage.aggregations) bucket.reportAggregations.add(a);
      }
      bucket.occurrences.push({
        table: t.name,
        column: c.name,
        lineageTag: c.lineageTag,
        dataType: c.dataType,
        sourceColumn: c.sourceColumn,
        isCalculated: c.isCalculated,
        summarizeBy: c.summarizeBy,
        reportUsage: c.reportUsage,
      });
    }
  }

  const fields = [...fieldBuckets.values()].map((b) => {
    let basis = 'single';
    if (b.occurrences.length > 1) {
      basis = b.isRelKey ? 'relationship_key' : 'inferred';
    }
    return {
      id: b.id,
      name: b.name,
      normalizedName: b.normalizedName,
      typeFamily: b.typeFamily,
      dataTypes: [...b.dataTypes],
      basis,
      isRelKey: b.isRelKey,
      reportUsageCount: b.reportUsageCount,
      reportAggregations: [...b.reportAggregations],
      occurrences: b.occurrences,
    };
  });

  return {
    format: sourceModel.format,
    fingerprint: sourceModel.fingerprint,
    sourcePath: sourceModel.sourcePath,
    tables,
    foldedTables,
    relationships,
    fields,
    partitions,
    roles: sourceModel.roles || [],
    expressions: sourceModel.expressions || [],
    report: sourceModel.report || null,
  };
}
