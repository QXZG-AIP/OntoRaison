import crypto from 'node:crypto';

function stableId(prefix, key) {
  return `${prefix}_${crypto.createHash('sha1').update(key).digest('hex').slice(0, 8)}`;
}

export function compileBlueprint(design, facts, compiledOntology) {
  // Collect datasources from external partitions
  const dsMap = new Map();
  const relations = {};

  for (const p of facts.partitions) {
    if (p.kind !== 'external') continue;
    const dsKey = `${p.connector || 'unknown'}::${p.connHints?.dsn || p.connHints?.server || 'default'}::${p.connHints?.database || ''}`;
    let ds = dsMap.get(dsKey);
    if (!ds) {
      ds = {
        id: `ds_${dsMap.size + 1}`,
        connector: p.connector,
        dialect: p.dialectHint || 'unknown',
        dialectBasis: p.dialectBasis || 'unknown',
        hints: p.connHints || {},
        objects: new Set(),
      };
      dsMap.set(dsKey, ds);
    }
    for (const o of p.objects || []) ds.objects.add(o);

    relations[p.table] = {
      id: stableId('rel', p.table),
      datasource: ds.id,
      base: p.nativeSql ? { kind: 'nativeSql', sql: p.nativeSql } : { kind: 'table', objects: p.objects },
      renames: p.renames || [],
      removedColumns: p.removedColumns || [],
    };
  }

  const classes = {};
  for (const [cName, c] of Object.entries(design.concepts || {})) {
    // Find primary source table(s) for this concept's properties
    const sourceTables = new Set();
    const propMap = {};
    for (const [pName, p] of Object.entries(c.properties || {})) {
      const f = facts.fields.find((x) => x.name === p.from || x.id === p.from);
      if (f) {
        for (const o of f.occurrences) sourceTables.add(o.table);
      }
      propMap[pName] = { from: p.from, type: p.type };
    }
    const tableList = [...sourceTables];
    const hasExternal = tableList.some((t) => relations[t]);
    classes[cName] = {
      id: stableId('cls', cName),
      name: cName,
      sourceTables: tableList,
      identity: { columns: c.identity || [], basis: 'designed' },
      grain: c.grain || '',
      instantiate: c.instantiate,
      properties: propMap,
      status: hasExternal ? 'needs_datasource' : 'unsupported',
    };
  }

  const relationships = {};
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    relationships[rName] = {
      id: stableId('edge', rName),
      from: r.from,
      to: r.to,
      cardinality: r.cardinality || 'many-to-one',
      via: r.via || null,
      status: 'needs_datasource',
    };
  }

  const metrics = {};
  for (const [mName, m] of Object.entries(design.metrics || {})) {
    metrics[mName] = {
      id: stableId('met', mName),
      origin: m.origin || 'designed',
      fact: m.fact,
      formula: m.formula || null,
      dimensions: m.dimensions || [],
      status: m.origin === 'pending' ? 'pending' : 'needs_datasource',
    };
  }

  const todos = (design.todos || []).map((t, idx) => ({
    id: t.id || `T-${String(idx + 1).padStart(3, '0')}`,
    on: t.on,
    ask: t.ask,
    assume: t.assume || null,
    basis: t.basis || '推断',
    status: t.status || 'open',
  }));

  const constraints = (facts.roles || []).map((role) => ({
    kind: 'rls',
    role: role.name,
    tables: (role.tablePermissions || []).map((tp) => tp.table),
  }));

  return {
    schema: 'powerbi-aol-blueprint/1',
    source: { format: facts.format, fingerprint: facts.fingerprint, path: facts.sourcePath },
    ontology: { name: design.ontology, displayName: design.displayName || design.ontology, version: compiledOntology.doc.version },
    datasources: [...dsMap.values()].map((d) => ({ ...d, objects: [...d.objects] })),
    relations,
    classes,
    relationships,
    metrics,
    constraints,
    todos,
  };
}
