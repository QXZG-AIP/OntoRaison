// Shared resolution of design field references, foreign keys and identities.

import { normalizeFieldName } from '../source/fields.mjs';

// Resolve a design reference (field id, field name, source column name, or a
// name differing only in case/separators) to business fields. A name can match
// several fields when the source uses it with different types.
export function createFieldResolver(facts) {
  const cache = new Map();
  return (ref) => {
    if (ref === undefined || ref === null || ref === '') return [];
    if (!cache.has(ref)) {
      const norm = normalizeFieldName(ref);
      const matchers = [
        (f) => f.id === ref,
        (f) => f.name === ref,
        (f) => (f.occurrences || []).some((o) => o.column === ref),
        (f) => norm !== '' && normalizeFieldName(f.name) === norm,
      ];
      let hit = [];
      for (const m of matchers) {
        hit = facts.fields.filter(m);
        if (hit.length > 0) break;
      }
      cache.set(ref, hit);
    }
    return cache.get(ref);
  };
}

export function viaRefs(rel) {
  if (rel?.via === undefined || rel?.via === null || rel.via === '') return [];
  return Array.isArray(rel.via) ? rel.via : [rel.via];
}

// The foreign key sits on the many side.
export function fkHolder(rel) {
  return rel.cardinality === 'one-to-many' ? rel.to : rel.from;
}

export function fkTarget(rel) {
  return rel.cardinality === 'one-to-many' ? rel.from : rel.to;
}

export function propertyRefs(prop) {
  return [prop?.from, ...(Array.isArray(prop?.fromFields) ? prop.fromFields : [])].filter(Boolean);
}

// An identity entry is a property of the concept, or a relationship whose
// foreign key the concept holds. Unknown entries yield { unknown }.
export function identityParts(design, cName) {
  const concept = design.concepts?.[cName];
  const parts = [];
  for (const item of concept?.identity || []) {
    if (concept.properties?.[item]) {
      parts.push({ property: item, ref: concept.properties[item].from });
      continue;
    }
    const rel = design.relationships?.[item];
    const refs = rel && fkHolder(rel) === cName ? viaRefs(rel) : [];
    if (refs.length === 0) parts.push({ unknown: item });
    for (const ref of refs) parts.push({ relationship: item, ref });
  }
  return parts;
}

// Column that exposes a foreign-key field in the concept's binding query:
// the property that already maps it, otherwise a join-only column.
export function fkColumn(concept, field, resolve) {
  for (const [pName, p] of Object.entries(concept?.properties || {})) {
    if (resolve(p.from).some((f) => f.id === field.id)) return pName;
  }
  return `fk_${field.id}`;
}
