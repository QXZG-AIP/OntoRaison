// Compile design todos & pending metrics into OntoRaison confirmation units
// compatible with PUT /api/ontologies/:id/confirmations.

const DEFAULT_WORTH = {
  uncertainty: 0.8,
  impactVisibility: 0.8,
  reuse: 0.8,
  tier: 'high',
};

function resolveTodoAnchor(on, design) {
  if (!on || typeof on !== 'string') return null;
  const [head, tail] = on.trim().split('.');
  if (!head) return null;

  if (design.concepts?.[head]) {
    if (tail && design.concepts[head].properties?.[tail]) {
      return { kind: 'class', ref: head, item: tail, itemKind: 'property' };
    }
    return { kind: 'class', ref: head };
  }
  if (design.metrics?.[head]) {
    return { kind: 'metric', ref: head, field: tail === 'dimensions' ? 'dimensions' : 'guidance' };
  }
  if (design.relationships?.[head]) {
    return { kind: 'relationship', ref: head };
  }
  return null;
}

export function compileConfirmations(design) {
  const units = [];
  const seen = new Set();
  const todoById = new Map();

  for (const todo of design.todos || []) {
    if (todo.id) todoById.set(todo.id, todo);
    const anchor = resolveTodoAnchor(todo.on, design);
    if (!anchor) continue;

    const unitId = todo.id
      ? String(todo.id).trim()
      : `todo:${anchor.kind}:${anchor.ref}${anchor.item ? `:${anchor.item}` : ''}`;
    if (seen.has(unitId)) continue;
    seen.add(unitId);

    const statement = todo.assume
      ? `${todo.ask}（当前按：${todo.assume}）`
      : String(todo.ask || '').trim();
    if (!statement) continue;

    units.push({
      unitId,
      anchor,
      statement,
      impact: todo.basis ? String(todo.basis) : '',
      status: 'inferred',
      worth: { ...DEFAULT_WORTH },
    });
  }

  for (const [mName, m] of Object.entries(design.metrics || {})) {
    if (m.origin !== 'pending') continue;
    const unitId = `metric:${mName}:guidance`;
    if (seen.has(unitId)) continue;
    seen.add(unitId);

    const linked = m.todoId ? todoById.get(m.todoId) : null;
    const label = m.displayName || mName;
    const statement = linked
      ? `${label}：${linked.ask}${linked.assume ? `（当前按：${linked.assume}）` : ''}`
      : `${label}：${m.description || '口径待确认'}`;

    units.push({
      unitId,
      anchor: { kind: 'metric', ref: mName, field: 'guidance' },
      statement,
      impact: linked?.basis ? String(linked.basis) : '',
      status: 'inferred',
      worth: { ...DEFAULT_WORTH },
    });
  }

  return units;
}
