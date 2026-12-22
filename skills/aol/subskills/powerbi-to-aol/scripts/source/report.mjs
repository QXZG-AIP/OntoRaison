import fs from 'node:fs';
import path from 'node:path';

const AGG_FUNC_NAMES = {
  0: 'Sum',
  1: 'Avg',
  2: 'DistinctCount',
  3: 'Min',
  4: 'Max',
  5: 'Count',
  6: 'Median',
};

function collectFieldRefs(obj, out, aggContext = null) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) collectFieldRefs(item, out, aggContext);
    return;
  }

  if (obj.Aggregation && obj.Aggregation.Expression) {
    const fn = AGG_FUNC_NAMES[obj.Aggregation.Function] || String(obj.Aggregation.Function);
    collectFieldRefs(obj.Aggregation.Expression, out, fn);
    return;
  }

  if (obj.Column && obj.Column.Expression?.SourceRef?.Entity && obj.Column.Property) {
    out.push({
      kind: 'column',
      table: obj.Column.Expression.SourceRef.Entity,
      field: obj.Column.Property,
      aggregation: aggContext,
    });
    return;
  }

  if (obj.Measure && obj.Measure.Expression?.SourceRef?.Entity && obj.Measure.Property) {
    out.push({
      kind: 'measure',
      table: obj.Measure.Expression.SourceRef.Entity,
      field: obj.Measure.Property,
      aggregation: null,
    });
    return;
  }

  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') collectFieldRefs(v, out, aggContext);
  }
}

export function extractPbipReport(reportDir) {
  const pagesDir = path.join(reportDir, 'definition', 'pages');
  if (!fs.existsSync(pagesDir)) return null;

  const pages = [];
  const usageMap = new Map();

  for (const entry of fs.readdirSync(pagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pageDir = path.join(pagesDir, entry.name);
    const pageJsonPath = path.join(pageDir, 'page.json');
    let pageMeta = { name: entry.name, displayName: entry.name };
    if (fs.existsSync(pageJsonPath)) {
      try {
        pageMeta = JSON.parse(fs.readFileSync(pageJsonPath, 'utf8'));
      } catch { /* ignore */ }
    }

    const visuals = [];
    const visualsDir = path.join(pageDir, 'visuals');
    if (fs.existsSync(visualsDir)) {
      for (const vEntry of fs.readdirSync(visualsDir, { withFileTypes: true })) {
        if (!vEntry.isDirectory()) continue;
        const vPath = path.join(visualsDir, vEntry.name, 'visual.json');
        if (!fs.existsSync(vPath)) continue;
        let vJson;
        try {
          vJson = JSON.parse(fs.readFileSync(vPath, 'utf8'));
        } catch {
          continue;
        }
        const refs = [];
        collectFieldRefs(vJson.visual?.query, refs);
        collectFieldRefs(vJson.filterConfig, refs);
        const visualType = vJson.visual?.visualType || 'unknown';
        visuals.push({ id: vEntry.name, type: visualType, fields: refs });

        for (const r of refs) {
          const key = `${r.kind}:${r.table}.${r.field}`;
          const rec = usageMap.get(key) || {
            kind: r.kind,
            table: r.table,
            field: r.field,
            count: 0,
            pages: new Set(),
            aggregations: new Set(),
          };
          rec.count++;
          rec.pages.add(pageMeta.displayName || entry.name);
          if (r.aggregation) rec.aggregations.add(r.aggregation);
          usageMap.set(key, rec);
        }
      }
    }

    pages.push({
      id: entry.name,
      displayName: pageMeta.displayName || entry.name,
      visualCount: visuals.length,
      visuals,
    });
  }

  const fieldUsages = [...usageMap.values()].map((r) => ({
    kind: r.kind,
    table: r.table,
    field: r.field,
    count: r.count,
    pages: [...r.pages],
    aggregations: [...r.aggregations],
  }));

  return { pages, fieldUsages };
}
