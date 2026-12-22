import { loadYaml, loadValidator } from '../compile/runtime.mjs';
import { normalizeSqlForDialect, isLegalResourceName } from './dialects.mjs';

export function compileBindingCandidates(blueprint, matchedDatasources, { permissionConfirmed = false } = {}) {
  const heldTables = new Set();
  if (!permissionConfirmed) {
    for (const c of blueprint.constraints || []) {
      if (c.kind === 'rls') {
        for (const t of c.tables || []) heldTables.add(t);
      }
    }
  }

  const classCandidates = [];
  for (const [cName, cls] of Object.entries(blueprint.classes || {})) {
    const isHeld = (cls.sourceTables || []).some((t) => heldTables.has(t));
    if (isHeld) {
      classCandidates.push({ name: cName, status: 'held', reason: 'Source table has RLS; confirm datasource permission equivalence first.' });
      continue;
    }

    const primaryTable = (cls.sourceTables || []).find((t) => blueprint.relations[t]);
    const rel = primaryTable ? blueprint.relations[primaryTable] : null;
    const dsMatch = rel ? matchedDatasources[rel.datasource] : null;
    if (!rel || !dsMatch) {
      classCandidates.push({ name: cName, status: 'needs_datasource', reason: 'Datasource not ready.' });
      continue;
    }

    const resourceId = `q_${cName.toLowerCase()}`;
    let sql = null;
    let useTable = false;
    let tableName = null;

    if (rel.base.kind === 'nativeSql') {
      const norm = normalizeSqlForDialect(rel.base.sql, dsMatch.type);
      if (!norm.ok) {
        classCandidates.push({ name: cName, status: 'unsupported', reason: norm.reason });
        continue;
      }
      sql = norm.sql;
    } else if (rel.base.kind === 'table' && rel.base.objects?.length === 1 && isLegalResourceName(rel.base.objects[0])) {
      useTable = true;
      tableName = rel.base.objects[0];
      sql = `SELECT * FROM ${tableName}`;
    } else if (rel.base.objects?.length === 1) {
      sql = `SELECT * FROM ${rel.base.objects[0]}`;
    } else {
      classCandidates.push({ name: cName, status: 'unsupported', reason: 'No resolvable physical table or native SQL.' });
      continue;
    }

    classCandidates.push({
      name: cName,
      status: 'ready',
      datasourceId: dsMatch.platformId,
      datasourceKey: rel.datasource,
      datasourceType: dsMatch.type,
      resourceId,
      useTable,
      tableName,
      sql,
      identity: cls.identity?.columns || [],
      properties: cls.properties || {},
    });
  }

  return { classCandidates };
}

export async function assembleVerifiedBindingYaml({ ontologyName, ontologyYaml, blueprint, verifiedClasses, matchedDatasources }) {
  const YAML = loadYaml();
  const validator = await loadValidator();

  const datasources = {};
  const classBindings = {};

  for (const vc of verifiedClasses) {
    if (vc.status !== 'verified') continue;
    const dsKey = vc.datasourceKey;
    if (!datasources[dsKey]) {
      datasources[dsKey] = {
        type: vc.datasourceType,
        ...(vc.useTable ? { tables: {} } : {}),
        queries: {},
      };
    }

    const columns = {};
    const propertyMapping = {};
    for (const [pName, p] of Object.entries(vc.properties || {})) {
      columns[pName] = { type: p.type || 'string' };
      propertyMapping[pName] = pName;
    }

    if (vc.useTable) {
      datasources[dsKey].tables = datasources[dsKey].tables || {};
      datasources[dsKey].tables[vc.tableName] = { primaryKey: vc.identity[0] || Object.keys(columns)[0] };
      classBindings[vc.name] = {
        datasource: dsKey,
        table: vc.tableName,
        keyColumn: vc.identity[0] || Object.keys(columns)[0],
        properties: propertyMapping,
      };
    } else {
      datasources[dsKey].queries[vc.resourceId] = {
        sql: vc.sql,
        columns,
      };
      classBindings[vc.name] = {
        datasource: dsKey,
        query: vc.resourceId,
        keyColumn: vc.identity[0] || Object.keys(columns)[0],
        properties: propertyMapping,
      };
    }
  }

  const bindingDoc = {
    ontology: ontologyName,
    datasources,
    classBindings,
  };

  const bindingYaml = YAML.stringify(bindingDoc, { lineWidth: 120 });
  let pairValidation = { valid: true, errors: [] };
  if (ontologyYaml && Object.keys(classBindings).length > 0 && typeof validator.validatePairContent === 'function') {
    const res = validator.validatePairContent(ontologyYaml, bindingYaml);
    const errs = (res.issues || res.errors || []).filter((i) => i.severity === 'error' || !i.severity);
    pairValidation = { valid: res.valid !== undefined ? res.valid : errs.length === 0, errors: errs };
  }

  return { bindingDoc, bindingYaml, pairValidation };
}
