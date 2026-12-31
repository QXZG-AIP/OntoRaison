/**
 * Individual property-value rules (R60).
 *
 * Validates that an individual's `properties` values conform to the owning
 * class's property constraints. Qualified `type` references are skipped
 * (imported classes are not loaded, consistent with R9/R30/R59).
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/individuals.py.
 *
 * shortcut: v1 does not check array items, array length/uniqueness, object
 * nesting, minCount/maxCount; upgrade when R60 grows those checks in Python.
 */

import type { AolDocument, PropertyConstraint } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register } from './base.js';

function isQualified(ref: string): boolean {
  return ref.includes(':');
}

/** Python `type(value).__name__` for values that appear in individual properties. */
function pyTypeName(value: unknown): string {
  if (value === null) return 'NoneType';
  if (Array.isArray(value)) return 'list';
  switch (typeof value) {
    case 'boolean':
      return 'bool';
    case 'number':
      return Number.isInteger(value) ? 'int' : 'float';
    case 'string':
      return 'str';
    case 'object':
      return 'dict';
    default:
      return typeof value;
  }
}

/** Python `str` repr. */
function pyReprStr(value: string): string {
  if (value.includes("'") && !value.includes('"')) {
    return `"${value}"`;
  }
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Python `repr(value)` for finding messages (`!r` / list dumps). */
function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return pyReprStr(value);
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{${entries.map(([k, v]) => `${pyReprStr(k)}: ${pyRepr(v)}`).join(', ')}}`;
  }
  return String(value);
}

function valueViolation(pc: PropertyConstraint, value: unknown): string | undefined {
  // Return a human-readable violation reason, or undefined if the value conforms.
  const t = pc.typeRef;
  if (t === 'integer') {
    if (typeof value === 'boolean' || typeof value !== 'number' || !Number.isInteger(value)) {
      return `expected integer, got ${pyTypeName(value)}`;
    }
  } else if (t === 'number') {
    if (typeof value === 'boolean' || typeof value !== 'number') {
      return `expected number, got ${pyTypeName(value)}`;
    }
  } else if (t === 'boolean') {
    if (typeof value !== 'boolean') {
      return `expected boolean, got ${pyTypeName(value)}`;
    }
  } else if (t === 'string' || t === 'date' || t === 'datetime' || t === 'uri' || t === 'enum') {
    if (typeof value !== 'string') {
      return `expected string, got ${pyTypeName(value)}`;
    }
  } else if (t === 'array') {
    if (!Array.isArray(value)) {
      return `expected array, got ${pyTypeName(value)}`;
    }
  } else if (t === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return `expected object, got ${pyTypeName(value)}`;
    }
  }

  if (typeof value === 'number' && typeof value !== 'boolean') {
    if (pc.minVal !== undefined && value < pc.minVal) {
      return `value ${value} < min ${pc.minVal}`;
    }
    if (pc.maxVal !== undefined && value > pc.maxVal) {
      return `value ${value} > max ${pc.maxVal}`;
    }
  }
  if (typeof value === 'string') {
    if (pc.minLength !== undefined && value.length < pc.minLength) {
      return `length ${value.length} < minLength ${pc.minLength}`;
    }
    if (pc.maxLength !== undefined && value.length > pc.maxLength) {
      return `length ${value.length} > maxLength ${pc.maxLength}`;
    }
    if (pc.pattern !== undefined && new RegExp(pc.pattern).test(value) === false) {
      return `value ${pyRepr(value)} does not match pattern ${pyRepr(pc.pattern)}`;
    }
  }
  if (pc.values !== undefined && !pc.values.includes(value)) {
    return `value ${pyRepr(value)} not in enum values ${pyRepr(pc.values)}`;
  }
  return undefined;
}

register(
  'R60',
  'Individual properties must conform to the owning class constraints',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const indName of Object.keys(doc.individuals)) {
      const ind = doc.individuals[indName];
      if (isQualified(ind.typeRef)) {
        continue;
      }
      const cls = Object.prototype.hasOwnProperty.call(doc.classes, ind.typeRef)
        ? doc.classes[ind.typeRef]
        : undefined;
      if (cls === undefined) {
        continue; // R59 handles undeclared type
      }
      for (const propName of Object.keys(cls.properties)) {
        const pc = cls.properties[propName];
        if (pc.required && !Object.prototype.hasOwnProperty.call(ind.properties, propName)) {
          findings.push({
            ruleId: 'R60',
            severity: Severity.ERROR,
            message:
              `Individual '${indName}' is missing required ` +
              `property '${ind.typeRef}.${propName}'.`,
            location: ind.location,
            context: { individual: indName, property: propName },
          });
        }
      }
      for (const propName of Object.keys(ind.properties)) {
        const value = ind.properties[propName];
        const pc = Object.prototype.hasOwnProperty.call(cls.properties, propName)
          ? cls.properties[propName]
          : undefined;
        if (pc === undefined) {
          findings.push({
            ruleId: 'R60',
            severity: Severity.ERROR,
            message:
              `Individual '${indName}' property '${propName}' ` +
              `is not declared on class '${ind.typeRef}'.`,
            location: ind.location,
            context: { individual: indName, property: propName },
          });
          continue;
        }
        const reason = valueViolation(pc, value);
        if (reason !== undefined) {
          findings.push({
            ruleId: 'R60',
            severity: Severity.ERROR,
            message: `Individual '${indName}' property '${propName}': ${reason}.`,
            location: ind.location,
            context: { individual: indName, property: propName, reason },
          });
        }
      }
    }
    return findings;
  },
);
