// Tiered compiler diagnostics with anti-shortcut guards.

const NON_ADDITIVE_RE = /(price|unitprice|rate|ratio|pct|percent|id$|_id$|单价|比率|比例|率$)/i;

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
      if (prop.from) coveredFields.add(prop.from);
      if (Array.isArray(prop.fromFields)) {
        for (const f of prop.fromFields) coveredFields.add(f);
      }
    }
  }
  for (const ex of design.exclude || []) {
    if (ex.field) {
      const fObj = facts.fields.find((x) => x.name === ex.field || x.id === ex.field);
      if (fObj && (fObj.reportUsageCount > 0 || fObj.isRelKey) && (!ex.why || ex.why.trim().length < 4)) {
        pushErr('coverage', 'E_EXCLUDE_NEEDS_REASON', ex.field, `Excluding report-used or relationship-key field "${ex.field}" requires an explicit reason.`);
      }
      coveredFields.add(ex.field);
    }
  }
  for (const p of design.pending || []) {
    if (p.field) coveredFields.add(p.field);
  }

  let coveredCount = 0;
  for (const f of facts.fields) {
    if (coveredFields.has(f.name) || coveredFields.has(f.id)) {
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
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    if (!concepts[r.from]) pushErr('relationship', 'E_REL_ENDPOINT', rName, `Relationship "${rName}" references unknown from-concept "${r.from}".`);
    if (!concepts[r.to]) pushErr('relationship', 'E_REL_ENDPOINT', rName, `Relationship "${rName}" references unknown to-concept "${r.to}".`);
  }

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
    const tableNameSet = new Set(bizTables.map((t) => t.name.toLowerCase()));
    const sameCount = conceptNames.filter((n) => tableNameSet.has(n.toLowerCase())).length;
    if (sameCount / conceptNames.length > 0.8) {
      pushWarn('quality', 'W_MECHANICAL_MAPPING', '_model', 'Over 80% of concepts match raw source table names; verify semantic refactoring.');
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
