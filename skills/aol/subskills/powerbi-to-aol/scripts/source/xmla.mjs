const XMLA_DATA_TYPE = {
  2: 'string',
  6: 'int64',
  8: 'double',
  9: 'dateTime',
  10: 'decimal',
  11: 'boolean',
  17: 'binary',
};

export function parseXmlaInfo(json) {
  const tableById = new Map();
  const tables = (json.tables || []).map((t) => {
    const obj = {
      name: t.Name || t.name,
      lineageTag: t.LineageTag || t.lineageTag,
      isHidden: Boolean(t.IsHidden || t.isHidden),
      isPrivate: Boolean(t.IsPrivate || t.isPrivate),
      showAsVariationsOnly: Boolean(t.ShowAsVariationsOnly),
      description: t.Description || t.description,
      columns: [],
      measures: [],
      hierarchies: [],
      partitions: [],
      calculationGroup: null,
      annotations: {},
    };
    if (t.ID !== undefined) tableById.set(t.ID, obj);
    tableById.set(obj.name, obj);
    return obj;
  });

  for (const c of json.columns || []) {
    if (c.Type === 3) continue; // RowNumber
    const tbl = tableById.get(c.TableID ?? c.TableName);
    if (!tbl) continue;
    tbl.columns.push({
      name: c.ExplicitName || c.InferredName || c.Name || c.name,
      dataType: XMLA_DATA_TYPE[c.ExplicitDataType ?? c.InferredDataType] || c.DataType || 'unknown',
      sourceColumn: c.SourceColumn,
      expression: c.Expression,
      isCalculated: c.Type === 2 || Boolean(c.Expression),
      isHidden: Boolean(c.IsHidden),
      isKey: Boolean(c.IsKey),
      summarizeBy: c.SummarizeBy,
      lineageTag: c.LineageTag,
      description: c.Description,
      annotations: {},
    });
  }

  for (const m of json.measures || []) {
    const tbl = tableById.get(m.TableID ?? m.TableName);
    if (!tbl) continue;
    tbl.measures.push({
      name: m.Name || m.name,
      expression: m.Expression || '',
      formatString: m.FormatString,
      displayFolder: m.DisplayFolder,
      isHidden: Boolean(m.IsHidden),
      lineageTag: m.LineageTag,
      description: m.Description,
      annotations: {},
    });
  }

  for (const p of json.partitions || []) {
    const tbl = tableById.get(p.TableID ?? p.TableName);
    if (!tbl) continue;
    tbl.partitions.push({
      name: p.Name || p.name,
      sourceType: p.Type || 'm',
      mode: p.Mode || 'import',
      expression: p.QueryDefinition || p.Expression || '',
      annotations: {},
    });
  }

  const relationships = (json.relationships || []).map((r) => ({
    name: r.Name || r.name || `${r.FromTable}.${r.FromColumn}->${r.ToTable}.${r.ToColumn}`,
    fromColumn: r.FromColumnFull || (r.FromTable ? `${r.FromTable}.${r.FromColumn}` : r.fromColumn),
    toColumn: r.ToColumnFull || (r.ToTable ? `${r.ToTable}.${r.ToColumn}` : r.toColumn),
    fromCardinality: r.FromCardinality || 'many',
    toCardinality: r.ToCardinality || 'one',
    isActive: r.IsActive !== false,
    crossFilteringBehavior: r.CrossFilteringBehavior || 'oneDirection',
    securityFilteringBehavior: r.SecurityFilteringBehavior,
    annotations: {},
  }));

  const roles = (json.roles || []).map((role) => ({
    name: role.Name || role.name,
    modelPermission: role.ModelPermission,
    tablePermissions: (json.tablePermissions || [])
      .filter((tp) => tp.RoleID === role.ID || tp.RoleName === role.Name)
      .map((tp) => ({ table: tp.TableName || tp.TableID, filterExpression: tp.FilterExpression || '' })),
  }));

  return {
    format: 'xmla',
    tables,
    relationships,
    expressions: (json.expressions || []).map((e) => ({
      name: e.Name || e.name,
      expression: e.Expression || '',
      lineageTag: e.LineageTag,
      annotations: {},
    })),
    roles,
    perspectives: [],
    cultures: [],
    dataSources: [],
    columnStats: json.columnStats || null,
    report: null,
  };
}
