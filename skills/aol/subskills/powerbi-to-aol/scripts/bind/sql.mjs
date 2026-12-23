import { loadYaml, loadValidator, collectFindings } from '../compile/runtime.mjs';
import { normalizeSqlForDialect, quoteIdentifier } from './dialects.mjs';

const NAME_SAFE = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/^(?![A-Za-z_])/, '_');

// Wrap the source query so it outputs exactly the concept's properties and join-only keys.
function projectColumns(baseSql, columns, dialect) {
  const list = Object.entries(columns).map(([name, c]) => `_src.${quoteIdentifier(c.source, dialect)} AS ${quoteIdentifier(name, dialect)}`);
  return `SELECT ${list.join(', ')} FROM (${baseSql}) AS _src`;
}

export function compileBindingCandidates(blueprint, matchedDatasources, { permissionConfirmed = false } = {}) {
  const heldTables = new Set();
  if (!permissionConfirmed) {
    for (const c of blueprint.constraints || []) {
      if (c.kind === 'rls') for (const t of c.tables || []) heldTables.add(t);
    }
  }

  const classCandidates = [];
  for (const [cName, cls] of Object.entries(blueprint.classes || {})) {
    const skip = (status, reason) => classCandidates.push({ name: cName, status, reason });
    const rel = cls.sourceTable ? blueprint.relations[cls.sourceTable] : null;
    if (!rel) {
      skip('unsupported', cls.reason || 'No source query for this concept.');
      continue;
    }
    if (heldTables.has(cls.sourceTable)) {
      skip('held', 'Source table is restricted by RLS; confirm datasource permission equivalence first.');
      continue;
    }
    const dsMatch = matchedDatasources[rel.datasource];
    if (!dsMatch) {
      skip('needs_datasource', 'Datasource not ready.');
      continue;
    }

    let base = null;
    if (rel.base.kind === 'nativeSql') {
      const norm = normalizeSqlForDialect(rel.base.sql, dsMatch.type);
      if (!norm.ok) {
        skip('unsupported', norm.reason);
        continue;
      }
      base = norm.sql;
    } else if (rel.base.objects?.length === 1) {
      const quoted = rel.base.objects[0].split('.').map((p) => quoteIdentifier(p, dsMatch.type)).join('.');
      base = `SELECT * FROM ${quoted}`;
    } else {
      skip('unsupported', 'No resolvable physical table or native SQL.');
      continue;
    }

    const available = Object.fromEntries(Object.entries(cls.columns || {}).filter(([, c]) => c.source));
    classCandidates.push({
      name: cName,
      status: 'ready',
      datasourceId: dsMatch.platformId,
      datasourceName: dsMatch.platformName || dsMatch.platformId,
      datasourceType: dsMatch.type,
      datasourceKey: rel.datasource,
      resourceId: `q_${cName}`,
      sql: projectColumns(base, available, dsMatch.type),
      identity: cls.identity?.columns || [],
      requiresUniqueIdentity: cls.instantiate?.value !== false,
      columns: available,
      unmapped: Object.keys(cls.columns || {}).filter((n) => !available[n]),
    });
  }

  return { classCandidates };
}

// Relationships whose two endpoints are verified and live in the same datasource.
export function compileRelationshipCandidates(blueprint, verifiedClasses) {
  const byName = new Map(verifiedClasses.map((c) => [c.name, c]));
  return Object.entries(blueprint.relationships || {}).map(([name, r]) => {
    const { fk } = r;
    const holder = byName.get(fk.class);
    const target = byName.get(fk.target);
    const blocked = [holder, target].filter((c) => c?.status !== 'verified');
    if (blocked.length > 0) return { name, status: 'blocked', reason: `Endpoint not verified: ${[...new Set([fk.class, fk.target].filter((n) => byName.get(n)?.status !== 'verified'))].join(', ')}` };
    if (holder.datasourceId !== target.datasourceId) return { name, status: 'unsupported', reason: 'Endpoints live in different datasources.' };
    if (target.identityUnique === false) return { name, status: 'unsupported', reason: `Identity of "${fk.target}" is not unique, so the join would multiply rows.` };
    if (r.cardinality === 'many-to-many') return { name, status: 'unsupported', reason: 'Many-to-many needs a bridge; bind it by hand.' };
    if (fk.columns.length === 0 || fk.columns.length !== fk.targetColumns.length) return { name, status: 'unsupported', reason: 'Join columns are not fully defined.' };
    const missing = fk.columns.filter((c) => !holder.columns[c]);
    if (missing.length > 0) return { name, status: 'unsupported', reason: `Join columns missing from the source query: ${missing.join(', ')}` };
    return { name, status: 'ready', holder, target, from: r.from, to: r.to, columns: fk.columns, targetColumns: fk.targetColumns };
  });
}

export async function assembleVerifiedBindingYaml({ ontologyName, ontologyVersion, ontologyYaml, verifiedClasses, verifiedRelationships = [] }) {
  const YAML = loadYaml();
  const validator = await loadValidator();

  const datasources = {};
  const classBindings = {};
  const relationshipBindings = {};
  const sourceOf = (c) => `${NAME_SAFE(c.datasourceName)}.queries.${c.resourceId}`;

  for (const vc of verifiedClasses) {
    if (vc.status !== 'verified') continue;
    const dsKey = NAME_SAFE(vc.datasourceName);
    datasources[dsKey] ||= { type: 'rdbms', connection: vc.datasourceName, queries: {} };
    datasources[dsKey].queries[vc.resourceId] = {
      sql: vc.sql,
      columns: Object.fromEntries(Object.entries(vc.columns).map(([n, c]) => [n, { type: c.type }])),
    };
    classBindings[vc.name] = {
      source: sourceOf(vc),
      keys: { primary: vc.identity },
      mappings: Object.fromEntries(Object.entries(vc.columns).filter(([, c]) => !c.joinOnly).map(([n]) => [n, n])),
    };
  }

  for (const r of verifiedRelationships) {
    if (r.status !== 'verified') continue;
    const end = (c, joinOn) => ({ class: c.name, datasource: sourceOf(c), keys: c.identity, joinOn });
    const holder = end(r.holder, r.columns);
    const target = end(r.target, r.targetColumns);
    relationshipBindings[r.name] = r.from === r.holder.name ? { source: holder, target } : { source: target, target: holder };
  }

  if (Object.keys(classBindings).length === 0) {
    return { bindingDoc: null, bindingYaml: null, pairValidation: { valid: false, errors: [{ message: 'No verified concept to bind.' }] } };
  }

  const bindingDoc = {
    binding: `${ontologyName}.powerbi`,
    boundOntology: ontologyName,
    boundOntologyVersion: ontologyVersion,
    datasources,
    classBindings,
    ...(Object.keys(relationshipBindings).length > 0 ? { relationshipBindings } : {}),
  };
  const bindingYaml = YAML.stringify(bindingDoc, { lineWidth: 120 });
  const { errors, warnings } = collectFindings(validator.validatePairContent(ontologyYaml, bindingYaml));
  return { bindingDoc, bindingYaml, pairValidation: { valid: errors.length === 0, errors, warnings } };
}
