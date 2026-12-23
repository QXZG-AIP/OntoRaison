import crypto from 'node:crypto';
import { createFieldResolver, viaRefs, fkHolder, fkTarget, identityParts, fkColumn } from './keys.mjs';

function stableId(prefix, key) {
  return `${prefix}_${crypto.createHash('sha1').update(key).digest('hex').slice(0, 8)}`;
}

// Row filters on a table also restrict every table it filters through relationships.
function restrictedTables(facts, direct) {
  const seen = new Set(direct);
  const queue = [...seen];
  while (queue.length > 0) {
    const t = queue.pop();
    for (const r of facts.relationships || []) {
      const both = /both/i.test(r.crossFilteringBehavior || '');
      const next = r.toTable === t ? r.fromTable : both && r.fromTable === t ? r.toTable : null;
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}

// Columns a concept must read: its properties plus the join-only foreign keys.
function conceptColumns(design, cName, resolve) {
  const c = design.concepts[cName];
  const columns = {};
  for (const [pName, p] of Object.entries(c.properties || {})) {
    const f = resolve(p.from)[0];
    if (f) columns[pName] = { field: f, type: p.type || 'string' };
  }
  for (const r of Object.values(design.relationships || {})) {
    if (fkHolder(r) !== cName) continue;
    for (const f of viaRefs(r).map((ref) => resolve(ref)[0]).filter(Boolean)) {
      const col = fkColumn(c, f, resolve);
      if (!columns[col]) columns[col] = { field: f, type: FAMILY_TYPE[f.typeFamily] || 'string', joinOnly: true };
    }
  }
  return columns;
}

const FAMILY_TYPE = { number: 'number', datetime: 'datetime', boolean: 'boolean', string: 'string' };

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

  const resolve = createFieldResolver(facts);
  const keyColumns = (cName) => identityParts(design, cName).map((part) => {
    if (part.property) return part.property;
    const f = resolve(part.ref)[0];
    return f ? fkColumn(design.concepts[cName], f, resolve) : null;
  }).filter(Boolean);

  const classes = {};
  for (const [cName, c] of Object.entries(design.concepts || {})) {
    const columns = conceptColumns(design, cName, resolve);
    const keys = keyColumns(cName);
    const occurrence = (col, table) => (columns[col]?.field.occurrences || []).find((o) => o.table === table && !o.isCalculated);

    // The source table must hold the whole identity; prefer the one covering most columns.
    let sourceTable = null;
    let best = 0;
    for (const table of Object.keys(relations)) {
      if (keys.length === 0 || !keys.every((k) => occurrence(k, table))) continue;
      const covered = Object.keys(columns).filter((col) => occurrence(col, table)).length;
      if (covered > best) [sourceTable, best] = [table, covered];
    }

    const renamedFrom = new Map((relations[sourceTable]?.renames || []).map((r) => [r.to, r.from]));
    const compiledColumns = {};
    for (const [col, { field, type, joinOnly }] of Object.entries(columns)) {
      const o = sourceTable ? occurrence(col, sourceTable) : null;
      const visible = o ? o.sourceColumn || o.column : null;
      compiledColumns[col] = {
        field: field.id,
        type,
        source: visible ? renamedFrom.get(visible) || visible : null,
        ...(joinOnly ? { joinOnly: true } : {}),
      };
    }

    classes[cName] = {
      id: stableId('cls', cName),
      name: cName,
      sourceTable,
      identity: { columns: keys, basis: 'designed' },
      grain: c.grain || '',
      instantiate: c.instantiate,
      properties: Object.fromEntries(Object.entries(c.properties || {}).map(([p, v]) => [p, { from: v.from, type: v.type }])),
      columns: compiledColumns,
      status: sourceTable ? 'needs_datasource' : 'unsupported',
      ...(sourceTable ? {} : { reason: 'No single source query contains the whole identity; write its binding query by hand.' }),
    };
  }

  const relationships = {};
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    const holder = fkHolder(r);
    const fkColumns = viaRefs(r).map((ref) => resolve(ref)[0]).filter(Boolean).map((f) => fkColumn(design.concepts[holder], f, resolve));
    relationships[rName] = {
      id: stableId('edge', rName),
      from: r.from,
      to: r.to,
      cardinality: r.cardinality || 'many-to-one',
      via: viaRefs(r),
      fk: { class: holder, columns: fkColumns, target: fkTarget(r), targetColumns: keyColumns(fkTarget(r)) },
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
    tables: restrictedTables(facts, (role.tablePermissions || []).map((tp) => tp.table)),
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
