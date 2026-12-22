// Bounded on-demand inspection views for AI modeling.

export function showOverview(facts) {
  const bizTables = facts.tables.filter((t) => !t.folded);
  const bizRels = facts.relationships.filter((r) => !r.folded);
  const totalMeasures = bizTables.reduce((s, t) => s + t.measureCount, 0);
  const lines = [
    `Format: ${facts.format} | Fingerprint: ${facts.fingerprint}`,
    `Tables: ${bizTables.length} business (+ ${facts.foldedTables.length} auto-date folded)`,
    `Fields: ${facts.fields.length} business fields (from ${bizTables.reduce((s, t) => s + t.columnCount, 0)} columns)`,
    `Relationships: ${bizRels.length} active/inactive business (+ ${facts.relationships.length - bizRels.length} folded)`,
    `Measures: ${totalMeasures} | Roles: ${facts.roles.length}`,
    '',
    'Business Tables:',
    ...bizTables.map((t) => {
      const p = t.partitions[0];
      const kind = p ? `${p.kind}${p.objects?.length ? ':' + p.objects.join(',') : ''}` : 'none';
      const used = t.columns.filter((c) => c.reportUsage).length;
      return `  - ${t.name} (${t.columnCount} cols, ${used} used in report, ${t.measureCount} measures, ${kind})`;
    }),
  ];
  return lines.join('\n');
}

export function showTable(facts, tableName, { page = 1, pageSize = 40 } = {}) {
  const t = facts.tables.find((x) => x.name === tableName);
  if (!t) return `Table not found: ${tableName}`;
  const start = (page - 1) * pageSize;
  const cols = t.columns.slice(start, start + pageSize);
  const lines = [
    `Table: ${t.name} (${t.columnCount} cols, ${t.measureCount} measures, folded=${t.folded})`,
    ...t.partitions.map((p) => `  Partition[${p.name}]: ${p.kind} connector=${p.connector || '-'} objects=${(p.objects || []).join(',') || '-'}`),
    `Columns (page ${page}/${Math.max(1, Math.ceil(t.columns.length / pageSize))}):`,
    ...cols.map((c) => {
      const u = c.reportUsage ? ` report=${c.reportUsage.count}(${c.reportUsage.aggregations.join(',')})` : '';
      const calc = c.isCalculated ? ' [calc]' : '';
      return `  - ${c.name}: ${c.dataType}${calc} sum=${c.summarizeBy || '-'}${u}`;
    }),
  ];
  if (t.measures.length > 0) {
    lines.push('Measures:');
    for (const m of t.measures) lines.push(`  - ${m.name} = ${m.expression.slice(0, 120)}`);
  }
  return lines.join('\n');
}

export function showField(facts, fieldName) {
  const f = facts.fields.find((x) => x.name === fieldName || x.id === fieldName);
  if (!f) return `Field not found: ${fieldName}`;
  const lines = [
    `Field: ${f.name} (${f.id}) type=${f.typeFamily} basis=${f.basis} relKey=${f.isRelKey} reportCount=${f.reportUsageCount}`,
    'Occurrences:',
    ...f.occurrences.map((o) => `  - ${o.table}.${o.column} (${o.dataType}, src=${o.sourceColumn || '-'}, sum=${o.summarizeBy || '-'})`),
  ];
  return lines.join('\n');
}
