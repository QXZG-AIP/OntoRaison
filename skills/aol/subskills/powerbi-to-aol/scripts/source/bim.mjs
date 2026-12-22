function joinExpr(expr) {
  if (Array.isArray(expr)) return expr.join('\n');
  return typeof expr === 'string' ? expr : '';
}

function mapAnnotations(arr) {
  const out = {};
  for (const a of arr || []) {
    if (a && a.name) out[a.name] = a.value;
  }
  return out;
}

export function parseBimObject(bim, format = 'bim') {
  const m = bim.model || bim;
  const tables = (m.tables || []).map((t) => ({
    name: t.name,
    lineageTag: t.lineageTag,
    isHidden: Boolean(t.isHidden),
    isPrivate: Boolean(t.isPrivate),
    showAsVariationsOnly: Boolean(t.showAsVariationsOnly),
    description: t.description,
    columns: (t.columns || [])
      .filter((c) => c.type !== 'rowNumber')
      .map((c) => ({
        name: c.name,
        dataType: c.dataType,
        sourceColumn: c.sourceColumn,
        expression: c.expression ? joinExpr(c.expression) : undefined,
        isCalculated: c.type === 'calculated' || Boolean(c.expression),
        isHidden: Boolean(c.isHidden),
        isKey: Boolean(c.isKey),
        summarizeBy: c.summarizeBy,
        sortByColumn: c.sortByColumn,
        dataCategory: c.dataCategory,
        formatString: c.formatString,
        lineageTag: c.lineageTag,
        description: c.description,
        annotations: mapAnnotations(c.annotations),
      })),
    measures: (t.measures || []).map((ms) => ({
      name: ms.name,
      expression: joinExpr(ms.expression),
      formatString: ms.formatString,
      displayFolder: ms.displayFolder,
      isHidden: Boolean(ms.isHidden),
      lineageTag: ms.lineageTag,
      description: ms.description,
      annotations: mapAnnotations(ms.annotations),
    })),
    hierarchies: (t.hierarchies || []).map((h) => ({
      name: h.name,
      isHidden: Boolean(h.isHidden),
      lineageTag: h.lineageTag,
      levels: (h.levels || []).map((lv) => ({ name: lv.name, column: lv.column, lineageTag: lv.lineageTag })),
    })),
    partitions: (t.partitions || []).map((p) => ({
      name: p.name,
      sourceType: p.source?.type || 'm',
      mode: p.mode || 'import',
      expression: joinExpr(p.source?.expression),
      annotations: mapAnnotations(p.annotations),
    })),
    calculationGroup: t.calculationGroup
      ? {
          precedence: t.calculationGroup.precedence,
          items: (t.calculationGroup.calculationItems || []).map((ci) => ({
            name: ci.name,
            expression: joinExpr(ci.expression),
            ordinal: ci.ordinal,
          })),
        }
      : null,
    annotations: mapAnnotations(t.annotations),
  }));

  const relationships = (m.relationships || []).map((r) => ({
    name: r.name,
    fromColumn: r.fromTable ? `${r.fromTable}.${r.fromColumn}` : r.fromColumn,
    toColumn: r.toTable ? `${r.toTable}.${r.toColumn}` : r.toColumn,
    fromCardinality: r.fromCardinality || 'many',
    toCardinality: r.toCardinality || 'one',
    isActive: r.isActive !== false,
    crossFilteringBehavior: r.crossFilteringBehavior || 'oneDirection',
    securityFilteringBehavior: r.securityFilteringBehavior,
    joinOnDateBehavior: r.joinOnDateBehavior,
    annotations: mapAnnotations(r.annotations),
  }));

  const expressions = (m.expressions || []).map((e) => ({
    name: e.name,
    expression: joinExpr(e.expression),
    lineageTag: e.lineageTag,
    queryGroup: e.queryGroup,
    description: e.description,
    annotations: mapAnnotations(e.annotations),
  }));

  const roles = (m.roles || []).map((role) => ({
    name: role.name,
    modelPermission: role.modelPermission,
    tablePermissions: (role.tablePermissions || []).map((tp) => ({
      table: tp.name,
      filterExpression: joinExpr(tp.filterExpression),
    })),
    description: role.description,
  }));

  return {
    format,
    compatibilityLevel: bim.compatibilityLevel || m.compatibilityLevel,
    culture: m.culture,
    tables,
    relationships,
    expressions,
    roles,
    perspectives: (m.perspectives || []).map((p) => ({ name: p.name })),
    cultures: (m.cultures || []).map((c) => ({ name: c.name })),
    dataSources: (m.dataSources || []).map((d) => ({ name: d.name, type: d.type })),
    report: null,
  };
}
