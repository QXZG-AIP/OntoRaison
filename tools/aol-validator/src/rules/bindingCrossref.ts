/**
 * Binding cross-document rules: checks that require the bound ontology file.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/binding_crossref.py
 * (resolveOntology ← `_resolve_ontology` :29-90, collectProperties ←
 * `_collect_properties` :93-97, B1, B27 [after B1], B2, B4, B7, B11, B12,
 * B13, B29, B31, B34, B37). Python `None` maps to `null` for the resolution `doc`; the
 * `_`-prefix on the Python discovery helper is dropped for the export that
 * semanticValidator.ts's file-path branch consumes.
 *
 * Controller ruling (Task 9): every rule here starts with
 * `if (!bindingDoc.ontologyResolution) return []` — an explicit `null`
 * resolution is the memory API's "no ontology" signal (M8: no cross-document
 * findings, no disk). Inside the validator flow the resolution is only null
 * when `validateBinding(doc, null)` was called (or when a file-path binding
 * has an empty `boundOntology`, the degenerate case Python signals with an
 * AttributeError crash — the guard makes that a graceful no-findings pass).
 *
 * Model dictionaries are own-key only (the parsers build them with
 * `newDict()`), but lookups below still go through `hasOwn`/`getOwn` so the
 * rules keep Python `in` / `dict.get` semantics even if a caller hands in a
 * plain-object document.
 */

import { readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { AolDocument, ClassDef, PropertyConstraint } from '../model.js';
import type { BindingDocument, OntologyResolution } from '../bindingModel.js';
import { Severity, type Finding } from '../report.js';
import { loadAolFile } from '../parser.js';
import { register, type BindingRuleFn } from './base.js';

const hasOwnProp = Object.prototype.hasOwnProperty;

/** Python `key in dict` — own keys only, never Object.prototype members. */
function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return hasOwnProp.call(obj, key);
}

/** Python `dict.get(key)` — undefined for absent keys on any container. */
function getOwn<T>(obj: Record<string, T>, key: string): T | undefined {
  return hasOwnProp.call(obj, key) ? obj[key] : undefined;
}

// ── Ontology resolution ──────────────────────────────────────────────────────

/**
 * Locate ontologies whose `ontology` field equals `boundOntology`.
 *
 * Search strategy (`_resolve_ontology` :47-81):
 * 1. Same directory as the binding file
 * 2. Parent directories (up to 3 levels)
 *
 * `OntologyResolution.doc` is the candidate whose `version` equals
 * `boundOntologyVersion`. If the name matches but no version does, `doc`
 * stays null and `nameMatches` lists every candidate so B27 can report them
 * without letting other rules use an arbitrary file.
 *
 * Returns `null` when `boundOntology` itself is empty (Python `return None`
 * :51-53) — the B1 "empty" message is unreachable through the validator
 * because the binding schema requires `boundOntology`; direct rule callers
 * must set `ontologyResolution` explicitly (Task 9 contract).
 */
export function resolveOntology(bindingDoc: BindingDocument): OntologyResolution | null {
  const target = bindingDoc.boundOntology;
  if (!target) {
    return null;
  }

  const bindingDir = bindingDoc.location
    ? dirname(bindingDoc.location.filePath)
    : '.';

  // Collect candidate directories (Python: binding dir + up to 3 parents).
  const dirsToSearch = [bindingDir];
  let current = bindingDir;
  for (let i = 0; i < 3; i++) {
    const parent = dirname(current);
    if (parent !== current) {
      dirsToSearch.push(parent);
      current = parent;
    }
  }

  // Python glob patterns, in order. Path.glob does NOT exclude dot-prefixed
  // names — fnmatch treats a leading '.' as ordinary (reviewer-probed on
  // Python 3.11: `.draft.aol.yaml` matches `*.aol.yaml`/`*.yaml`) — and
  // sorted() orders candidates by name per pattern/directory ('.draft' first).
  const patterns = ['.aol.yaml', '.aol.json', '.yaml', '.yml', '.json'];
  const nameMatches: AolDocument[] = [];
  const seen = new Set<string>();
  for (const searchDir of dirsToSearch) {
    let entries: string[];
    try {
      entries = readdirSync(searchDir);
    } catch {
      continue; // directory missing/unreadable
    }
    for (const suffix of patterns) {
      const candidates = entries
        .filter((name) => name.endsWith(suffix))
        .sort();
      for (const name of candidates) {
        if (name.toLowerCase().includes('.aol.binding.')) {
          continue; // Skip binding files
        }
        const candidate = resolve(join(searchDir, name));
        const resolved = safeRealpath(candidate);
        if (seen.has(resolved)) {
          continue;
        }
        seen.add(resolved);
        try {
          const doc = loadAolFile(candidate);
          if (doc.ontology === target) {
            nameMatches.push(doc);
          }
        } catch {
          continue;
        }
      }
    }
  }

  if (nameMatches.length === 0) {
    return { doc: null, nameMatches: [] };
  }

  const wanted = bindingDoc.boundOntologyVersion;
  let chosen: AolDocument | null = null;
  if (wanted) {
    for (const doc of nameMatches) {
      if (doc.version === wanted) {
        chosen = doc;
        break;
      }
    }
  }
  return { doc: chosen, nameMatches };
}

/** Python `Path.resolve()` never throws for in-glob entries; mirror that. */
function safeRealpath(candidate: string): string {
  try {
    return realpathSync(candidate);
  } catch {
    return candidate;
  }
}

/**
 * Collect properties declared on the class itself (no inheritance) —
 * `_collect_properties` :93-97. `ontologyDoc` is carried verbatim from
 * Python but never read there (no inheritance support yet).
 */
function collectProperties(clsDef: ClassDef, _ontologyDoc: AolDocument): Record<string, PropertyConstraint> {
  return { ...clsDef.properties };
}

// ── B1: boundOntology must point to an existing ontology ────────────────────

register(
  'B1',
  'boundOntology must point to an existing ontology file',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Verify that the value of `boundOntology` resolves to an existing
     * ontology file whose `ontology` field matches. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!bindingDoc.boundOntology) {
      findings.push({
        ruleId: 'B1',
        severity: Severity.ERROR,
        message: 'boundOntology is empty or missing.',
        location: bindingDoc.location,
        context: {},
      });
      return findings;
    }

    const resolution = bindingDoc.ontologyResolution;
    if (!ontologyDoc && resolution.nameMatches.length > 0) {
      return findings; // 名字对上了、版本不对：B27 报，B1 不把「找不到本体」再报一遍
    }

    if (!ontologyDoc) {
      findings.push({
        ruleId: 'B1',
        severity: Severity.ERROR,
        message: `Cannot find ontology '${bindingDoc.boundOntology}' — ` +
          `no matching .aol.yaml/.aol.json file found in binding file ` +
          `directory or parent directories.`,
        location: bindingDoc.location,
        context: { bound_ontology: bindingDoc.boundOntology },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B27: boundOntologyVersion must match the ontology's version ─────────────

register(
  'B27',
  "boundOntologyVersion must match the bound ontology's version",
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Verify that `boundOntologyVersion` equals the resolved ontology's
     * `version`. Binding nodes are pinned to one ontology version, so a
     * stale version number silently binds to the wrong TBox. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    const declared = bindingDoc.boundOntologyVersion;
    if (!declared) {
      findings.push({
        ruleId: 'B27',
        severity: Severity.ERROR,
        message: 'boundOntologyVersion is empty or missing.',
        location: bindingDoc.location,
        context: { bound_ontology: bindingDoc.boundOntology },
      });
      return findings;
    }

    const matches = [...bindingDoc.ontologyResolution.nameMatches];
    if (!ontologyDoc) {
      if (matches.length === 0) {
        return findings; // B1 已报本体缺失，不重复报同一根因
      }
      if (matches.length === 1 && !matches[0].version) {
        findings.push({
          ruleId: 'B27',
          severity: Severity.ERROR,
          message: `Ontology '${bindingDoc.boundOntology}' declares no version; ` +
            `boundOntologyVersion cannot be pinned.`,
          location: bindingDoc.location,
          context: {
            bound_ontology: bindingDoc.boundOntology,
            declared_version: declared,
          },
        });
        return findings;
      }
      const found = matches.map((doc) => doc.version || '<none>').join(', ');
      findings.push({
        ruleId: 'B27',
        severity: Severity.ERROR,
        message: `boundOntologyVersion '${declared}' does not match ontology ` +
          `'${bindingDoc.boundOntology}'. Found versions: ${found}.`,
        location: bindingDoc.location,
        context: {
          bound_ontology: bindingDoc.boundOntology,
          declared_version: declared,
          found_versions: found,
        },
      });
      return findings;
    }

    const actual = ontologyDoc.version;
    if (actual === undefined || actual === '') {
      findings.push({
        ruleId: 'B27',
        severity: Severity.ERROR,
        message: `Ontology '${bindingDoc.boundOntology}' declares no version; ` +
          `boundOntologyVersion cannot be pinned.`,
        location: bindingDoc.location,
        context: {
          bound_ontology: bindingDoc.boundOntology,
          declared_version: declared,
        },
      });
      return findings;
    }

    if (declared !== actual) {
      findings.push({
        ruleId: 'B27',
        severity: Severity.ERROR,
        message: `boundOntologyVersion '${declared}' does not match ontology ` +
          `'${bindingDoc.boundOntology}' version '${actual}'.`,
        location: bindingDoc.location,
        context: {
          bound_ontology: bindingDoc.boundOntology,
          declared_version: declared,
          actual_version: actual,
        },
      });
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding', after: ['B1'] },
);

// ── B2: classBindings keys must exist in ontology ────────────────────────────

register(
  'B2',
  'classBindings keys must exist as classes in the ontology',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Check that every key in `classBindings` is a class defined in the
     * bound ontology. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings; // B1 already reported
    }

    for (const class_name of Object.keys(bindingDoc.classBindings)) {
      if (!hasOwn(ontologyDoc.classes, class_name)) {
        findings.push({
          ruleId: 'B2',
          severity: Severity.ERROR,
          message: `Class '${class_name}' in classBindings is not defined ` +
            `in ontology '${ontologyDoc.ontology}'.`,
          location: bindingDoc.classBindings[class_name].location,
          context: { class_name: class_name, ontology: ontologyDoc.ontology },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B4: mappings keys must be properties of the target class ─────────────────

register(
  'B4',
  'mappings keys must be properties of the target class',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Check that every key in `mappings` is a declared property on the
     * target class. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    for (const [class_name, cb] of Object.entries(bindingDoc.classBindings)) {
      const cls_def = getOwn(ontologyDoc.classes, class_name);
      if (cls_def === undefined) {
        continue; // B2 handles this
      }

      const all_props = collectProperties(cls_def, ontologyDoc);
      for (const prop_name of Object.keys(cb.mappings)) {
        if (!hasOwn(all_props, prop_name)) {
          findings.push({
            ruleId: 'B4',
            severity: Severity.ERROR,
            message: `Mapping key '${prop_name}' is not a property of class ` +
              `'${class_name}'.`,
            location: cb.location,
            context: { class_name: class_name, property: prop_name },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B7: Required properties missing from mappings ────────────────────────────

register(
  'B7',
  'Required property absent from mappings',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Warn when a required data property is not listed in `mappings` —
     * the instantiated value will be null. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    for (const [class_name, cb] of Object.entries(bindingDoc.classBindings)) {
      const cls_def = getOwn(ontologyDoc.classes, class_name);
      if (cls_def === undefined) {
        continue;
      }

      const all_props = collectProperties(cls_def, ontologyDoc);
      const mapped_props = new Set(Object.keys(cb.mappings));

      for (const [prop_name, prop] of Object.entries(all_props)) {
        if (!prop.required) {
          continue;
        }
        if (!mapped_props.has(prop_name)) {
          findings.push({
            ruleId: 'B7',
            severity: Severity.WARNING,
            message: `Required data property '${class_name}.${prop_name}' ` +
              `is not listed in mappings. Its value will be null at ` +
              `instantiation time.`,
            location: cb.location,
            context: { class_name: class_name, property: prop_name },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B11: relationshipBindings keys must exist in ontology ─────────────────────

register(
  'B11',
  'relationshipBindings keys must exist in ontology relationships',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Check that every key in `relationshipBindings` is a relationship
     * defined in the bound ontology. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings; // B1 already reported
    }

    for (const [rel_name, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      if (!hasOwn(ontologyDoc.relationships, rel_name)) {
        findings.push({
          ruleId: 'B11',
          severity: Severity.ERROR,
          message: `Relationship '${rel_name}' in relationshipBindings is not ` +
            `defined in ontology '${ontologyDoc.ontology}'.`,
          location: rb.location,
          context: {
            relationship: rel_name,
            ontology: ontologyDoc.ontology,
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B12: source.class must match relationship from ──────────────────────────

register(
  'B12',
  "source.class must match the relationship's from",
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Check that `source.class` matches the relationship's `from` class. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    for (const [rel_name, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      if (rb.source === undefined) {
        continue;
      }
      const rel = getOwn(ontologyDoc.relationships, rel_name);
      if (rel === undefined) {
        continue; // B11 handles this
      }

      const source_class = rb.source.className;

      if (source_class !== rel.fromClass) {
        findings.push({
          ruleId: 'B12',
          severity: Severity.ERROR,
          message: `source.class '${source_class}' does not match ` +
            `relationship '${rel_name}' from: '${rel.fromClass}'.`,
          location: rb.source.location ?? rb.location,
          context: {
            relationship: rel_name,
            source_class: source_class,
            relationship_from: rel.fromClass,
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B13: target.class must match relationship to ────────────────────────────

register(
  'B13',
  "target.class must match the relationship's to",
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Check that `target.class` matches the relationship's `to` class. */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    for (const [rel_name, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      if (rb.target === undefined) {
        continue;
      }
      const rel = getOwn(ontologyDoc.relationships, rel_name);
      if (rel === undefined) {
        continue; // B11 handles this
      }

      const target_class = rb.target.className;

      if (target_class !== rel.toClass) {
        findings.push({
          ruleId: 'B13',
          severity: Severity.ERROR,
          message: `target.class '${target_class}' does not match ` +
            `relationship '${rel_name}' to: '${rel.toClass}'.`,
          location: rb.target.location ?? rb.location,
          context: {
            relationship: rel_name,
            target_class: target_class,
            relationship_to: rel.toClass,
          },
        });
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B29: props.mappings keys must be edge properties of the relationship ─────

register(
  'B29',
  'props.mappings keys must be edge properties of the relationship',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Every props.mappings key must be declared in the ontology
     * relationship's `properties` block (mirrors B4 for edge properties). */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    for (const [rel_name, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      const props = rb.props;
      if (props === undefined) {
        continue;
      }
      const rel_def = getOwn(ontologyDoc.relationships, rel_name);
      if (rel_def === undefined) {
        continue; // B11 handles this
      }
      for (const prop_name of Object.keys(props.mappings)) {
        if (!hasOwn(rel_def.properties, prop_name)) {
          findings.push({
            ruleId: 'B29',
            severity: Severity.ERROR,
            message: `props mapping key '${prop_name}' is not an edge ` +
              `property of relationship '${rel_name}'.`,
            location: props.location ?? rb.location,
            context: { relationship: rel_name, property: prop_name },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B31: Required edge property absent from props.mappings ───────────────────

register(
  'B31',
  'Required edge property absent from props.mappings',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    /** Warn when a required edge property is not mapped — the instantiated
     * edge will lack the attribute (mirrors B7 for edge properties). */
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal

    if (!ontologyDoc) {
      return findings;
    }

    // Mirrors B7: no props block means every edge property is unmapped.
    for (const [rel_name, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      const props = rb.props;
      const rel_def = getOwn(ontologyDoc.relationships, rel_name);
      if (rel_def === undefined) {
        continue; // B11 handles this
      }
      const mapped = props !== undefined ? props.mappings : {};
      for (const [prop_name, pc] of Object.entries(rel_def.properties)) {
        if (!pc.required) {
          continue;
        }
        if (!hasOwn(mapped, prop_name)) {
          findings.push({
            ruleId: 'B31',
            severity: Severity.WARNING,
            message: `Required edge property '${rel_name}.${prop_name}' ` +
              `is not listed in props.mappings. The attribute will be ` +
              `absent on instantiated edges.`,
            location: (props !== undefined ? props.location : undefined) ?? rb.location,
            context: { relationship: rel_name, property: prop_name },
          });
        }
      }
    }

    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

/** Python list repr for the term strings embedded in B37 messages. */
function pyReprList(items: string[]): string {
  return (
    '[' +
    items
      .map((value) =>
        value.includes("'") && !value.includes('"')
          ? `"${value}"`
          : `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
      )
      .join(', ') +
    ']'
  );
}

function hasValueMap(vm: Record<string, string> | undefined): vm is Record<string, string> {
  return vm !== undefined && Object.keys(vm).length > 0;
}

// ── B34: value-map values must be declared individuals of the endpoint class ─

register(
  'B34',
  'value-map values must be declared individuals of the endpoint class',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal
    if (!ontologyDoc) {
      return findings;
    }

    for (const [relName, rb] of Object.entries(bindingDoc.relationshipBindings)) {
      for (const role of ['target', 'source'] as const) {
        const end = role === 'target' ? rb.target : rb.source;
        if (end === undefined) {
          continue;
        }
        const vm = role === 'target' ? end.toValueMap : end.fromValueMap;
        if (!hasValueMap(vm)) {
          continue;
        }
        const valid = new Set(
          Object.entries(ontologyDoc.individuals)
            .filter(([, ind]) => ind.typeRef === end.className)
            .map(([name]) => name),
        );
        for (const [srcVal, indName] of Object.entries(vm)) {
          if (!valid.has(indName)) {
            findings.push({
              ruleId: 'B34',
              severity: Severity.ERROR,
              message:
                `Value-map ${role} of relationship '${relName}': ` +
                `'${indName}' is not a declared individual of class ` +
                `'${end.className}'.`,
              location: end.location ?? rb.location,
              context: {
                relationship: relName,
                side: role,
                source_value: srcVal,
                individual: indName,
              },
            });
          }
        }
      }
    }
    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);

// ── B37: individuals of composite-primary-key classes cannot materialize ─────

register(
  'B37',
  'individuals of composite-primary-key classes cannot be materialized',
  ((bindingDoc: BindingDocument, ontologyDoc: AolDocument | null): Finding[] => {
    const findings: Finding[] = [];
    if (!bindingDoc.ontologyResolution) return findings; // M8 memory signal
    if (!ontologyDoc) {
      return findings;
    }

    for (const [indName, ind] of Object.entries(ontologyDoc.individuals)) {
      const cls = getOwn(ontologyDoc.classes, ind.typeRef);
      if (cls === undefined || !cls.instantiable) {
        continue; // undeclared type → R59; concept class → not materialized, ok
      }
      const cb = getOwn(bindingDoc.classBindings, ind.typeRef);
      if (cb === undefined) {
        continue;
      }
      let primary = cb.keys?.primary && cb.keys.primary.length > 0 ? [...cb.keys.primary] : [];
      if (primary.length === 0 && cb.source) {
        const first = cb.source.indexOf('.');
        const second = first === -1 ? -1 : cb.source.indexOf('.', first + 1);
        if (first !== -1 && second !== -1) {
          const dsName = cb.source.slice(0, first);
          const rtype = cb.source.slice(first + 1, second);
          const rname = cb.source.slice(second + 1);
          const ds = getOwn(bindingDoc.datasources, dsName);
          const bucket =
            ds === undefined
              ? undefined
              : rtype === 'tables'
                ? ds.tables
                : rtype === 'views'
                  ? ds.views
                  : rtype === 'queries'
                    ? ds.queries
                    : undefined;
          const res = bucket !== undefined ? getOwn(bucket, rname) : undefined;
          if (res?.keys?.primary && res.keys.primary.length > 0) {
            primary = [...res.keys.primary];
          }
        }
      }
      if (primary.length >= 2) {
        findings.push({
          ruleId: 'B37',
          severity: Severity.ERROR,
          message:
            `Individual '${indName}' belongs to class '${ind.typeRef}' ` +
            `with composite primary key ${pyReprList(primary)}; individuals require ` +
            `a single primary key (v1 limitation).`,
          location: ind.location,
          context: { individual: indName, class: ind.typeRef, primary: [...primary] },
        });
      }
    }
    return findings;
  }) satisfies BindingRuleFn,
  { ruleType: 'binding' },
);
