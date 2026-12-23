import { loadYaml, loadValidator, collectFindings } from './runtime.mjs';

const AOL_TYPES = new Set(['string', 'integer', 'number', 'boolean', 'date', 'datetime']);

function mapPropType(t) {
  const s = String(t || 'string').toLowerCase();
  if (AOL_TYPES.has(s)) return s;
  if (s === 'int64' || s === 'int') return 'integer';
  if (s === 'double' || s === 'decimal' || s === 'float') return 'number';
  return 'string';
}

export async function compileOntology(design, facts, { version = design.version || '0.1.0', bindingStatus = '未绑定（等待数据源）' } = {}) {
  const YAML = loadYaml();
  const validator = await loadValidator();

  const classes = {};
  for (const [cName, c] of Object.entries(design.concepts || {})) {
    const properties = {};
    for (const [pName, p] of Object.entries(c.properties || {})) {
      properties[pName] = {
        type: mapPropType(p.type),
        ...(Array.isArray(c.identity) && c.identity.includes(pName) ? { required: true } : {}),
        ...(p.description ? { description: p.description } : {}),
      };
    }
    // Identity made only of properties is already visible as required properties;
    // spell it out when part of it is reached through a relationship.
    const identity = Array.isArray(c.identity) ? c.identity : [];
    const identityText = identity.some((i) => !c.properties?.[i]) ? ` | 唯一标识：${identity.join(' + ')}` : '';
    classes[cName] = {
      ...(c.displayName ? { displayName: c.displayName } : {}),
      description: `${c.grain || ''}${identityText}${c.instantiate?.why ? ` | 实例化决策(${c.instantiate.value}): ${c.instantiate.why}` : ''}`.trim(),
      instantiable: Boolean(c.instantiate?.value),
      properties,
    };
  }

  const relationships = {};
  for (const [rName, r] of Object.entries(design.relationships || {})) {
    relationships[rName] = {
      ...(r.displayName ? { displayName: r.displayName } : {}),
      from: r.from,
      to: r.to,
      cardinality: r.cardinality || 'many-to-one',
      ...(r.description ? { description: r.description } : {}),
    };
  }

  const metrics = {};
  for (const [mName, m] of Object.entries(design.metrics || {})) {
    const statusPrefix = m.origin === 'pending'
      ? `口径状态：待确认（${m.todoId || 'TODO'}），不得作为正式口径\n`
      : '';
    const formulaText = m.formula ? JSON.stringify(m.formula) : m.expression || '';
    metrics[mName] = {
      ...(m.displayName ? { displayName: m.displayName } : {}),
      description: `${statusPrefix}来源：${m.origin || 'designed'}；事实概念：${m.fact}`.trim(),
      guidance: `${statusPrefix}公式：${formulaText}${m.guidance ? '\n' + m.guidance : ''}`.trim(),
      facts: [m.fact],
      ...(Array.isArray(m.dimensions) && m.dimensions.length > 0 ? { dimensions: m.dimensions.map((d) => d.split('.')[0]) } : {}),
    };
  }

  const doc = {
    ontology: design.ontology,
    version,
    ...(design.displayName ? { displayName: design.displayName } : {}),
    description: `状态：草稿 | 绑定状态：${bindingStatus} | 验证状态：第一阶段本体门禁通过 | 源模型指纹：${facts.fingerprint}`,
    classes,
    ...(Object.keys(relationships).length > 0 ? { relationships } : {}),
    ...(Object.keys(metrics).length > 0 ? { metrics } : {}),
  };

  const yaml = YAML.stringify(doc, { lineWidth: 120 });
  const rawVal = validator.validateContent(yaml, 'ontology.aol.yaml');
  const { errors, warnings } = collectFindings(rawVal);
  return {
    doc,
    yaml,
    validation: {
      valid: errors.length === 0,
      errors,
      warnings,
    },
  };
}
