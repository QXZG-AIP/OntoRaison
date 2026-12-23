// Tiered compiler diagnostics with anti-shortcut guards.

import { createFieldResolver, viaRefs, fkHolder, fkTarget, propertyRefs, identityParts } from './keys.mjs';

const NON_ADDITIVE_RE = /(price|unitprice|rate|ratio|pct|percent|id$|_id$|单价|比率|比例|率$)/i;

// Numeric facts such as clicks or amounts belong to each event that records them.
// Prices, rates and identifiers do not qualify and need an explicit reason.
const NOT_A_MEASURE_RE = /(price|rate|ratio|pct|percent|单价|价格|汇率|比率|比例|率$|编号|编码)/i;
const ID_LIKE_RE = /(Id|ID|_id)$/;
const MIN_REASON_LENGTH = 4;

const hasReason = (why) => typeof why === 'string' && why.trim().length >= MIN_REASON_LENGTH;
const REL_NAME_RE = /^[a-z][A-Za-z0-9]*$/;
const VAGUE_REL_RE = /对应|关联/;

function conceptLabel(concepts, name) {
  return concepts[name]?.displayName || name;
}

function isEndpointConcat(label, concepts, r) {
  if (!r.from || !r.to) return false;
  const compact = label.replace(/\s+/g, '');
  const fromLabel = String(conceptLabel(concepts, r.from)).replace(/\s+/g, '');
  const toLabel = String(conceptLabel(concepts, r.to)).replace(/\s+/g, '');
  return compact === `${fromLabel}${toLabel}` || compact === `${fromLabel}的${toLabel}`;
}

// A relationship name is a predicate read from `from` to `to`, not a join label.
function checkRelationshipNames(design, pushErr, pushWarn) {
  const concepts = design.concepts || {};
  const pairs = new Map();
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    if (!REL_NAME_RE.test(rName)) {
      pushErr('relationship', 'E_REL_NAME', rName, `Relationship "${rName}" must be a lowerCamelCase verb phrase, such as targetsProduct.`);
    }
    const label = typeof r.displayName === 'string' ? r.displayName.trim() : '';
    if (!label) {
      pushErr('relationship', 'E_REL_DISPLAY_NAME', rName, `Relationship "${rName}" needs a Chinese displayName that reads as a business sentence from "${conceptLabel(concepts, r.from)}" to "${conceptLabel(concepts, r.to)}".`);
    } else if (VAGUE_REL_RE.test(label) || isEndpointConcat(label, concepts, r)) {
      pushWarn('relationship', 'W_REL_VAGUE_NAME', rName, `displayName "${label}" only says the two concepts are linked. Use a business predicate, such as 针对该商品 or 发生于该日. Keep 对应 or 关联 only when no better verb exists, and say why in description.`);
    }
    if (!r.from || !r.to) continue;
    const key = `${r.from}\0${r.to}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push({ rName, label, description: typeof r.description === 'string' ? r.description.trim() : '' });
  }
  for (const group of pairs.values()) {
    if (group.length < 2) continue;
    const labels = group.map((g) => g.label);
    if (new Set(labels).size !== labels.length || labels.some((l) => !l)) {
      pushErr('relationship', 'E_REL_AMBIGUOUS', group.map((g) => g.rName).join(','), `Relationships ${group.map((g) => g.rName).join(', ')} share the same endpoints and must have distinct displayNames.`);
    }
    const descriptions = group.map((g) => g.description);
    if (descriptions.some((d) => !d) || new Set(descriptions).size !== descriptions.length) {
      pushWarn('relationship', 'W_REL_AMBIGUOUS', group.map((g) => g.rName).join(','), `Relationships ${group.map((g) => g.rName).join(', ')} share the same endpoints; give each a distinct description of the business meaning.`);
    }
  }
}

function isMeasure(pName, field) {
  return field.typeFamily === 'number' && !field.isRelKey
    && ![pName, field.name].some((n) => NOT_A_MEASURE_RE.test(n) || ID_LIKE_RE.test(n));
}

// Every business field has one owning concept; others reach it through relationships.
function checkOwnership(design, resolve, pushErr, pushWarn) {
  const concepts = design.concepts || {};
  const relationships = Object.entries(design.relationships || {});
  const fkFields = new Map(); // concept -> Map(fieldId -> relationship name)
  for (const [rName, r] of relationships) {
    const held = fkFields.get(fkHolder(r)) || new Map();
    for (const f of viaRefs(r).flatMap(resolve)) held.set(f.id, rName);
    fkFields.set(fkHolder(r), held);
  }

  const uses = new Map(); // fieldId -> { field, list: [{ at, concept, role }] }
  for (const [cName, c] of Object.entries(concepts)) {
    const identity = new Set(c.identity || []);
    for (const [pName, p] of Object.entries(c.properties || {})) {
      const at = `${cName}.${pName}`;
      const isIdentity = identity.has(pName);
      const seen = new Set();
      for (const field of propertyRefs(p).flatMap(resolve)) {
        if (seen.has(field.id)) continue;
        seen.add(field.id);
        const viaRel = fkFields.get(cName)?.get(field.id);
        let role = 'plain';
        if (isIdentity) role = 'identity';
        else if (hasReason(p.why)) role = 'justified';
        else if (viaRel) {
          role = 'fk';
          pushErr('ownership', 'E_FK_AS_PROPERTY', at, `"${at}" repeats the foreign key of relationship "${viaRel}" (field "${field.name}"). Remove the property; the relationship already carries it. Keep it only with a concrete "why".`);
        } else if (isMeasure(pName, field)) role = 'measure';
        if (!uses.has(field.id)) uses.set(field.id, { field, list: [] });
        uses.get(field.id).list.push({ at, concept: cName, role, viaRel, soleIdentity: isIdentity && identity.size === 1 });
      }
    }
  }

  for (const { field, list } of uses.values()) {
    const plain = list.filter((u) => u.role === 'plain');
    const identity = list.filter((u) => u.role === 'identity');
    if (plain.length > 0 && plain.length + (identity.length > 0 ? 1 : 0) > 1) {
      pushErr('ownership', 'E_PROPERTY_DUPLICATED', field.name, `Field "${field.name}" (${field.id}) is a property of several concepts: ${[...identity, ...plain].map((u) => u.at).join(', ')}. Keep it on the concept it describes and reach it through a relationship (add the missing concept if none fits), or give each remaining copy a concrete "why" (e.g. a snapshot taken at event time).`);
    }
    const owners = identity.filter((u) => u.soleIdentity);
    const unlinked = identity.filter((u) => !u.soleIdentity && !u.viaRel);
    if (unlinked.length > 0 && unlinked.length + owners.length > 1) {
      pushWarn('ownership', 'W_CONCEPT_CANDIDATE', field.name, `Field "${field.name}" (${field.id}) helps identify ${unlinked.map((u) => u.concept).join(', ')} without a relationship. ${owners.length > 0 ? `Relate them to "${owners[0].concept}".` : 'It may be a missing business concept.'}`);
    }
  }
}

// A concept is a mechanical copy when it holds exactly the fields of one source table.
function mechanicalRatio(facts, design, resolve, bizTables) {
  const excluded = new Set((design.exclude || []).flatMap((e) => resolve(e.field)).map((f) => f.id));
  const tableFields = new Map(bizTables.map((t) => [t.name, new Set()]));
  for (const f of facts.fields) {
    if (excluded.has(f.id)) continue;
    for (const o of f.occurrences || []) tableFields.get(o.table)?.add(f.id);
  }
  const names = Object.keys(design.concepts || {});
  const copies = names.filter((cName) => {
    const own = new Set(Object.values(design.concepts[cName].properties || {}).flatMap(propertyRefs).flatMap(resolve).map((f) => f.id));
    for (const r of Object.values(design.relationships || {})) {
      if (fkHolder(r) === cName) for (const f of viaRefs(r).flatMap(resolve)) own.add(f.id);
    }
    return [...tableFields.values()].some((set) => set.size > 0 && set.size === own.size && [...own].every((id) => set.has(id)));
  });
  return copies.length / names.length;
}

export function runCheck(facts, design, prevLock = null) {
  const errors = [];
  const warnings = [];
  const pushErr = (layer, code, target, message) => errors.push({ layer, code, target, message });
  const pushWarn = (layer, code, target, message) => warnings.push({ layer, code, target, message });

  // Snapshot regression check (deleted concepts/metrics)
  if (prevLock?.snapshot) {
    const curConcepts = new Set(Object.keys(design.concepts || {}));
    const curMetrics = new Set(Object.keys(design.metrics || {}));
    for (const c of prevLock.snapshot.concepts || []) {
      if (!curConcepts.has(c)) pushWarn('snapshot', 'W_DELETED_ELEMENT', c, `Concept "${c}" existed in previous passing check but was removed.`);
    }
    for (const m of prevLock.snapshot.metrics || []) {
      if (!curMetrics.has(m)) pushWarn('snapshot', 'W_DELETED_ELEMENT', m, `Metric "${m}" existed in previous passing check but was removed.`);
    }
  }

  // Layer 2: Concepts
  const resolve = createFieldResolver(facts);
  const concepts = design.concepts || {};
  const conceptNames = Object.keys(concepts);
  if (!design.ontology) pushErr('concept', 'E_ONTOLOGY_NAME', '_model', 'Missing top-level "ontology" name.');
  if (conceptNames.length === 0) pushErr('concept', 'E_NO_CONCEPTS', '_model', 'At least one concept is required.');

  for (const [name, c] of Object.entries(concepts)) {
    if (!/^[A-Z][A-Za-z0-9_]*$/.test(name)) {
      pushErr('concept', 'E_CONCEPT_NAME', name, `Concept name "${name}" must match ^[A-Z][A-Za-z0-9_]*$.`);
    }
    if (!c.grain) pushErr('concept', 'E_CONCEPT_GRAIN', name, `Concept "${name}" is missing grain description.`);
    if (!Array.isArray(c.identity) || c.identity.length === 0) {
      if (c.instantiate?.value === true) {
        pushErr('concept', 'E_INSTANTIATE_NO_IDENTITY', name, `Concept "${name}" cannot be instantiable without identity.`);
      } else {
        pushErr('concept', 'E_CONCEPT_IDENTITY', name, `Concept "${name}" is missing identity.`);
      }
    }
    for (const part of identityParts(design, name)) {
      if (part.unknown) pushErr('concept', 'E_IDENTITY_UNKNOWN', name, `Identity "${part.unknown}" of "${name}" is neither its property nor a relationship whose "via" it holds.`);
    }
    if (!c.properties || Object.keys(c.properties).length === 0) {
      pushErr('concept', 'E_CONCEPT_NO_PROPS', name, `Concept "${name}" has no properties.`);
    }
  }

  if (errors.length > 0) {
    return buildResult(facts, design, errors, warnings, 0);
  }

  // Layer 3: Coverage (fields + measures)
  const coveredFields = new Set();
  for (const c of Object.values(concepts)) {
    for (const prop of Object.values(c.properties || {})) {
      for (const f of propertyRefs(prop).flatMap(resolve)) coveredFields.add(f.id);
    }
  }
  for (const r of Object.values(design.relationships || {})) {
    for (const f of viaRefs(r).flatMap(resolve)) coveredFields.add(f.id);
  }
  for (const ex of design.exclude || []) {
    if (ex.field) {
      const matched = resolve(ex.field);
      if (matched.some((f) => f.reportUsageCount > 0 || f.isRelKey) && !hasReason(ex.why)) {
        pushErr('coverage', 'E_EXCLUDE_NEEDS_REASON', ex.field, `Excluding report-used or relationship-key field "${ex.field}" requires an explicit reason.`);
      }
      for (const f of matched) coveredFields.add(f.id);
    }
  }
  for (const p of design.pending || []) {
    for (const f of resolve(p.field)) coveredFields.add(f.id);
  }

  let coveredCount = 0;
  for (const f of facts.fields) {
    if (coveredFields.has(f.id)) {
      coveredCount++;
    } else {
      pushErr('coverage', 'E_FIELD_UNCOVERED', f.name, `Business field "${f.name}" (${f.occurrences.length} cols) is not mapped, excluded, or pending.`);
    }
  }

  const fieldCoverage = facts.fields.length === 0 ? 1 : coveredCount / facts.fields.length;
  if (errors.length > 0) {
    return buildResult(facts, design, errors, warnings, fieldCoverage);
  }

  // Layer 4: Relationships
  checkRelationshipNames(design, pushErr, pushWarn);
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    if (!concepts[r.from]) pushErr('relationship', 'E_REL_ENDPOINT', rName, `Relationship "${rName}" references unknown from-concept "${r.from}".`);
    if (!concepts[r.to]) pushErr('relationship', 'E_REL_ENDPOINT', rName, `Relationship "${rName}" references unknown to-concept "${r.to}".`);
    if (!concepts[r.from] || !concepts[r.to]) continue;
    const refs = viaRefs(r);
    if (refs.length === 0) {
      pushWarn('relationship', 'W_REL_NO_VIA', rName, `Relationship "${rName}" has no "via"; it cannot be bound to data.`);
      continue;
    }
    for (const ref of refs) {
      const n = resolve(ref).length;
      if (n !== 1) pushErr('relationship', 'E_REL_VIA', rName, n === 0 ? `via "${ref}" matches no business field.` : `via "${ref}" matches ${n} fields; use a field id.`);
    }
    const keyCount = identityParts(design, fkTarget(r)).length;
    if (r.cardinality !== 'many-to-many' && refs.length !== keyCount) {
      pushErr('relationship', 'E_REL_VIA', rName, `via has ${refs.length} field(s) but the identity of "${fkTarget(r)}" has ${keyCount}; list them in the same order.`);
    }
  }

  // Layer 4b: Property ownership
  checkOwnership(design, resolve, pushErr, pushWarn);

  // Layer 5: Instantiation
  for (const [name, c] of Object.entries(concepts)) {
    if (!c.instantiate || typeof c.instantiate.value !== 'boolean' || !c.instantiate.why) {
      pushErr('instantiation', 'E_INSTANTIATE_MISSING', name, `Concept "${name}" must specify instantiate: { value: boolean, why: string }.`);
    } else if (c.instantiate.value === true && (!Array.isArray(c.identity) || c.identity.length === 0)) {
      pushErr('instantiation', 'E_INSTANTIATE_NO_IDENTITY', name, `Concept "${name}" cannot be instantiable without identity.`);
    }
  }

  // Layer 6: Metrics
  for (const [mName, m] of Object.entries(design.metrics || {})) {
    if (!m.fact || !concepts[m.fact]) {
      pushErr('metric', 'E_METRIC_FACT', mName, `Metric "${mName}" references unknown fact concept "${m.fact}".`);
      continue;
    }
    const factProps = concepts[m.fact].properties || {};
    if (m.formula?.sum) {
      const col = m.formula.sum;
      if (!factProps[col]) {
        pushErr('metric', 'E_METRIC_COL', mName, `Metric "${mName}" sums unknown property "${col}" on "${m.fact}".`);
      } else if (NON_ADDITIVE_RE.test(col) && !m.additiveJustification) {
        pushErr('metric', 'E_METRIC_NON_ADDITIVE', mName, `Metric "${mName}" sums likely non-additive property "${col}" without additiveJustification.`);
      }
    }
    for (const dim of m.dimensions || []) {
      const dimConcept = dim.split('.')[0];
      if (!concepts[dimConcept]) {
        pushErr('metric', 'E_METRIC_DIM', mName, `Metric "${mName}" references unknown dimension "${dim}".`);
      }
    }
  }

  // Layer 8: Mechanical mapping warning
  const bizTables = facts.tables.filter((t) => !t.folded);
  if (bizTables.length >= 5) {
    if (mechanicalRatio(facts, design, resolve, bizTables) > 0.8) {
      pushWarn('quality', 'W_MECHANICAL_MAPPING', '_model', 'Over 80% of concepts hold exactly the fields of one source table; verify semantic refactoring.');
    }
  }

  return buildResult(facts, design, errors, warnings, fieldCoverage);
}

function buildResult(facts, design, errors, warnings, fieldCoverage) {
  const MAX_SHOW = 20;
  return {
    ok: errors.length === 0,
    totalErrors: errors.length,
    errors: errors.slice(0, MAX_SHOW),
    warnings,
    coverage: {
      fields: fieldCoverage,
      concepts: Object.keys(design.concepts || {}).length,
      relationships: Object.keys(design.relationships || {}).length,
      metrics: Object.keys(design.metrics || {}).length,
      todos: (design.todos || []).length,
    },
  };
}
