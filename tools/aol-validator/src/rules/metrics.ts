/**
 * Top-level metric reference rules (R53–R58, R61–R62).
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/metrics.py.
 * Qualified references (`Prefix:Term`) are skipped: imported ontologies are
 * not loaded, consistent with R9 / R30 for relationship endpoints.
 *
 * Model dictionaries are own-key only (parser builds them with
 * `newDict()`), but the reference lookups below still go through
 * `hasOwn`/`getOwn` so the rules keep Python `in` / `dict.get` semantics
 * even if a caller hands in a plain-object document.
 */

import type { AolDocument, MetricDef } from '../model.js';
import { Severity, type Finding } from '../report.js';
import { register } from './base.js';

const hasOwnProp = Object.prototype.hasOwnProperty;

/** Python `ref in dict` — own keys only, never Object.prototype members. */
function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return hasOwnProp.call(obj, key);
}

/** Python `dict.get(key)` — undefined for absent keys on any container. */
function getOwn<T>(obj: Record<string, T>, key: string): T | undefined {
  return hasOwnProp.call(obj, key) ? obj[key] : undefined;
}

function isQualified(ref: string): boolean {
  // Check if a reference is qualified (contains ':').
  return ref.includes(':');
}

/** Python `str` repr for the term strings embedded in list reprs. */
function pyReprStr(value: string): string {
  if (value.includes("'") && !value.includes('"')) {
    return `"${value}"`;
  }
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Python list repr, e.g. `['amount', 'cost']` — f-strings of List[str]. */
function pyReprList(items: string[]): string {
  return `[${items.map(pyReprStr).join(', ')}]`;
}

/**
 * Base metrics of `metric`; undefined if any base is qualified or undeclared
 * (`_local_bases` returns None there).
 */
function localBases(doc: AolDocument, metric: MetricDef): MetricDef[] | undefined {
  const bases: MetricDef[] = [];
  for (const ref of metric.derivedFrom) {
    if (isQualified(ref) || !hasOwn(doc.metrics, ref)) {
      return undefined;
    }
    bases.push(doc.metrics[ref]);
  }
  return bases;
}

// ── R53 ─────────────────────────────────────────────────────────────────────

register('R53', 'Metric facts must reference declared classes', (doc: AolDocument): Finding[] => {
  const findings: Finding[] = [];
  for (const name of Object.keys(doc.metrics)) {
    const metric = doc.metrics[name];
    for (const ref of metric.facts) {
      if (isQualified(ref) || hasOwn(doc.classes, ref)) {
        continue;
      }
      findings.push({
        ruleId: 'R53',
        severity: Severity.ERROR,
        message: `Metric '${name}' fact '${ref}' does not reference a declared class.`,
        location: metric.location,
        context: { metric: name, ref, field: 'facts' },
      });
    }
  }
  return findings;
});

// ── R54 ─────────────────────────────────────────────────────────────────────

register(
  'R54',
  'Metric dimensions must reference declared classes or their data properties',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      for (const ref of metric.dimensions) {
        if (isQualified(ref)) {
          continue;
        }
        const dot = ref.indexOf('.');
        const className = dot === -1 ? ref : ref.slice(0, dot);
        const prop = dot === -1 ? '' : ref.slice(dot + 1);
        const cls = getOwn(doc.classes, className);
        let message: string;
        if (cls === undefined) {
          message = `Metric '${name}' dimension '${ref}' does not reference a declared class.`;
        } else if (prop && !hasOwn(cls.properties, prop)) {
          message =
            `Metric '${name}' dimension '${ref}': '${prop}' is not a data ` +
            `property of class '${className}'.`;
        } else {
          continue;
        }
        findings.push({
          ruleId: 'R54',
          severity: Severity.ERROR,
          message,
          location: metric.location,
          context: { metric: name, ref, field: 'dimensions' },
        });
      }
    }
    return findings;
  },
);

// ── R55 helpers ─────────────────────────────────────────────────────────────

/**
 * Return each elementary cycle found by DFS once, as a node list.
 * Port of `_find_cycles` (metrics.py:79-105). The dedup key is the frozenset
 * of cycle members, mirrored with a sorted join of the unique members.
 */
function findCycles(graph: Map<string, string[]>): string[][] {
  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const color = new Map<string, number>();
  for (const node of graph.keys()) {
    color.set(node, WHITE);
  }
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const visit = (node: string): void => {
    color.set(node, GREY);
    stack.push(node);
    for (const nxt of graph.get(node) ?? []) {
      if (color.get(nxt) === GREY) {
        const cycle = stack.slice(stack.indexOf(nxt));
        const key = [...new Set(cycle)].sort().join('\u0000');
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(cycle);
        }
      } else if (color.get(nxt) === WHITE) {
        visit(nxt);
      }
    }
    stack.pop();
    color.set(node, BLACK);
  };

  for (const node of graph.keys()) {
    if (color.get(node) === WHITE) {
      visit(node);
    }
  }
  return cycles;
}

// ── R55 ─────────────────────────────────────────────────────────────────────

register(
  'R55',
  'Metric derivedFrom must reference declared metrics without cycles',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    const graph = new Map<string, string[]>();
    for (const name of Object.keys(doc.metrics)) {
      graph.set(name, []);
    }

    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      for (const ref of metric.derivedFrom) {
        if (isQualified(ref)) {
          continue;
        }
        let message: string;
        if (ref === name) {
          message = `Metric '${name}' is derived from itself.`;
        } else if (!hasOwn(doc.metrics, ref)) {
          message = `Metric '${name}' derivedFrom '${ref}' does not reference a declared metric.`;
        } else {
          graph.get(name)!.push(ref);
          continue;
        }
        findings.push({
          ruleId: 'R55',
          severity: Severity.ERROR,
          message,
          location: metric.location,
          context: { metric: name, ref, field: 'derivedFrom' },
        });
      }
    }

    const order = Object.keys(doc.metrics);
    for (const cycle of findCycles(graph)) {
      let start = 0;
      for (let i = 1; i < cycle.length; i++) {
        if (order.indexOf(cycle[i]) < order.indexOf(cycle[start])) {
          start = i;
        }
      }
      const rotated = [...cycle.slice(start), ...cycle.slice(0, start)];
      const head = rotated[0];
      const path = [...rotated, head];
      findings.push({
        ruleId: 'R55',
        severity: Severity.ERROR,
        message: `Metric derivation cycle: ${path.join(' -> ')}.`,
        location: doc.metrics[head].location,
        context: { metric: head, cycle: path },
      });
    }
    return findings;
  },
);

// ── R56 ─────────────────────────────────────────────────────────────────────

register(
  'R56',
  'Derived metric dimensions must be within the intersection of base metric dimensions',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      if (!metric.derivedFrom.length) {
        continue;
      }
      const bases = localBases(doc, metric);
      if (!bases || !bases.length) {
        continue;
      }
      const allowed = new Set(bases[0].dimensions);
      for (const base of bases.slice(1)) {
        const baseDims = new Set(base.dimensions);
        for (const dim of allowed) {
          if (!baseDims.has(dim)) {
            allowed.delete(dim);
          }
        }
      }
      for (const ref of metric.dimensions) {
        if (allowed.has(ref)) {
          continue;
        }
        findings.push({
          ruleId: 'R56',
          severity: Severity.ERROR,
          message:
            `Metric '${name}' dimension '${ref}' is not supported by all ` +
            `base metrics ${pyReprList(metric.derivedFrom)}.`,
          location: metric.location,
          context: { metric: name, ref, allowed: [...allowed].sort() },
        });
      }
      const allowedTime = new Set(bases[0].timeDimensions);
      for (const base of bases.slice(1)) {
        const baseTime = new Set(base.timeDimensions);
        for (const dim of allowedTime) {
          if (!baseTime.has(dim)) {
            allowedTime.delete(dim);
          }
        }
      }
      for (const ref of metric.timeDimensions) {
        if (allowedTime.has(ref)) {
          continue;
        }
        findings.push({
          ruleId: 'R56',
          severity: Severity.ERROR,
          message:
            `Metric '${name}' time dimension '${ref}' is not supported by all ` +
            `base metrics ${pyReprList(metric.derivedFrom)}.`,
          location: metric.location,
          context: { metric: name, ref, field: 'timeDimensions', allowed: [...allowedTime].sort() },
        });
      }
    }
    return findings;
  },
);

// ── R57 ─────────────────────────────────────────────────────────────────────

register(
  'R57',
  'Derived metric facts should cover the facts of its base metrics',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      if (!metric.derivedFrom.length) {
        continue;
      }
      const bases = localBases(doc, metric);
      if (!bases || !bases.length) {
        continue;
      }
      const required = new Set<string>();
      for (const base of bases) {
        for (const fact of base.facts) {
          required.add(fact);
        }
      }
      for (const fact of metric.facts) {
        required.delete(fact);
      }
      const missing = [...required].sort();
      if (!missing.length) {
        continue;
      }
      findings.push({
        ruleId: 'R57',
        severity: Severity.WARNING,
        message:
          `Metric '${name}' facts do not include ${pyReprList(missing)} required by ` +
          `its base metrics.`,
        location: metric.location,
        context: { metric: name, missing },
      });
    }
    return findings;
  },
);

// ── R58 ─────────────────────────────────────────────────────────────────────

register(
  'R58',
  'Metric judgedBy must reference declared standards',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      for (const ref of metric.judgedBy) {
        if (isQualified(ref) || hasOwn(doc.standards, ref)) {
          continue;
        }
        findings.push({
          ruleId: 'R58',
          severity: Severity.ERROR,
          message:
            `Metric '${name}' judgedBy '${ref}' does not reference a ` +
            `declared standard.`,
          location: metric.location,
          context: { metric: name, ref, field: 'judgedBy' },
        });
      }
    }
    return findings;
  },
);

// ── R61 ─────────────────────────────────────────────────────────────────────

register(
  'R61',
  'Metric timeDimensions must reference declared date/datetime data properties',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      for (const ref of metric.timeDimensions) {
        if (isQualified(ref)) {
          continue;
        }
        const dot = ref.indexOf('.');
        const className = dot === -1 ? ref : ref.slice(0, dot);
        const prop = dot === -1 ? '' : ref.slice(dot + 1);
        const cls = getOwn(doc.classes, className);
        let message: string;
        if (cls === undefined) {
          message = `Metric '${name}' time dimension '${ref}' does not reference a declared class.`;
        } else if (!hasOwn(cls.properties, prop)) {
          message =
            `Metric '${name}' time dimension '${ref}': '${prop}' is not a data ` +
            `property of class '${className}'.`;
        } else if (
          cls.properties[prop].typeRef !== 'date' &&
          cls.properties[prop].typeRef !== 'datetime'
        ) {
          message =
            `Metric '${name}' time dimension '${ref}': '${prop}' is not a ` +
            `date/datetime data property of class '${className}'.`;
        } else {
          continue;
        }
        findings.push({
          ruleId: 'R61',
          severity: Severity.ERROR,
          message,
          location: metric.location,
          context: { metric: name, ref, field: 'timeDimensions' },
        });
      }
    }
    return findings;
  },
);

// ── R62 ─────────────────────────────────────────────────────────────────────

register(
  'R62',
  'Metric dimensions must not contain local date/datetime property references',
  (doc: AolDocument): Finding[] => {
    const findings: Finding[] = [];
    for (const name of Object.keys(doc.metrics)) {
      const metric = doc.metrics[name];
      for (const ref of metric.dimensions) {
        if (isQualified(ref)) {
          continue;
        }
        const dot = ref.indexOf('.');
        const className = dot === -1 ? ref : ref.slice(0, dot);
        const prop = dot === -1 ? '' : ref.slice(dot + 1);
        const cls = getOwn(doc.classes, className);
        if (cls === undefined || !prop || !hasOwn(cls.properties, prop)) {
          continue; // 存在性问题归 R54
        }
        const typeRef = cls.properties[prop].typeRef;
        if (typeRef === 'date' || typeRef === 'datetime') {
          findings.push({
            ruleId: 'R62',
            severity: Severity.ERROR,
            message:
              `Metric '${name}' dimension '${ref}' is a date/datetime data ` +
              `property; move it to timeDimensions.`,
            location: metric.location,
            context: { metric: name, ref, field: 'dimensions' },
          });
        }
      }
    }
    return findings;
  },
);
