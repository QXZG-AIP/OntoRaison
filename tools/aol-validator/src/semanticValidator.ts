/**
 * Semantic validator orchestrator — runs all registered rules.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/semantic_validator.py.
 * exclude-ids take precedence over rule-ids; each rule runs independently —
 * one rule's exception never prevents others from running.
 */

import type { AolDocument } from './model.js';
import type { BindingDocument, OntologyResolution } from './bindingModel.js';
import { Severity, type Finding } from './report.js';
import { exceptionText, getAllRules, type CoreRuleFn, type BindingRuleFn, type RuleInfo } from './rules/base.js';
import { resolveOntology } from './rules/bindingCrossref.js';

/** Constructor options mirroring the Python `rule_ids` / `exclude_ids` kwargs. */
export interface SemanticValidatorOptions {
  /** Specific rule IDs to run. Omitted means all registered rules. */
  ruleIds?: string[];
  /** Rule IDs to exclude. Takes precedence over `ruleIds`. */
  excludeIds?: string[];
}

export class SemanticValidator {
  private readonly rules: RuleInfo[];

  constructor(opts?: SemanticValidatorOptions) {
    const allRules = getAllRules();

    const ruleSet =
      opts?.ruleIds !== undefined
        ? new Set(opts.ruleIds)
        : new Set(allRules.map((r) => r.ruleId));

    if (opts?.excludeIds !== undefined) {
      for (const id of opts.excludeIds) {
        ruleSet.delete(id);
      }
    }

    this.rules = allRules.filter((r) => ruleSet.has(r.ruleId));
  }

  get ruleCount(): number {
    return this.rules.length;
  }

  get ruleIds(): string[] {
    return this.rules.map((r) => r.ruleId);
  }

  /**
   * Run all selected core semantic rules and return findings.
   *
   * Each rule runs independently — one rule's exception does not prevent
   * others from running.
   */
  validate(doc: AolDocument): Finding[] {
    const allFindings: Finding[] = [];

    for (const rule of this.rules) {
      if (rule.ruleType !== 'core') {
        continue; // Skip binding rules — use validateBinding() for those
      }
      try {
        allFindings.push(...(rule.fn as CoreRuleFn)(doc));
      } catch (exc) {
        allFindings.push({
          ruleId: rule.ruleId,
          severity: Severity.ERROR,
          message: `Rule '${rule.ruleId}' failed with error: ${exceptionText(exc)}`,
          location: doc.location,
          context: { exception: exceptionText(exc) },
        });
      }
    }

    return allFindings;
  }

  /**
   * Run all selected binding semantic rules and return findings.
   *
   * Resolves the bound ontology for cross-document rules (B1, B27, B2, B4,
   * B7, B11, B12, B13, B29, B31) and writes the resolution back to
   * `bindingDoc.ontologyResolution`. Runs each binding rule independently.
   *
   * `ontologyDoc` branch contract (Task 9 controller ruling — supersedes the
   * Task 5 text that pinned memory calls to an empty resolution OBJECT; the
   * null signal is what bindingCrossref rules guard on):
   * - explicit `null` → the memory API's "no ontology" signal (M8):
   *   `ontologyResolution = null`, NO disk discovery ever runs for this
   *   call, and every cross-document rule starts with
   *   `if (!bindingDoc.ontologyResolution) return []` — memory single-
   *   binding validation can therefore never produce cross-document findings.
   * - omitted (`undefined`) → file-path callers only: disk discovery via
   *   `resolveOntology` (binding_crossref.py:29-90). The stored value is
   *   whatever discovery returns — normally a resolution object (possibly
   *   with empty `nameMatches`), but `null` when `boundOntology` is empty
   *   (Python `return None`, binding_crossref.py:51-53). Python crashes with
   *   AttributeError on `resolution.doc` for that degenerate combination
   *   (semantic_validator.py:107); the binding schema requires
   *   `boundOntology`, so it is unreachable there, and TS degrades it to a
   *   null-resolution no-findings pass instead of mirroring the crash.
   * - explicit AolDocument → name/version match builds the resolution; on
   *   mismatch `doc` stays null so cross-document rules never validate
   *   against an arbitrary file (semantic_validator.py:104-108). Unchanged.
   */
  validateBinding(bindingDoc: BindingDocument, ontologyDoc?: AolDocument | null): Finding[] {
    const allFindings: Finding[] = [];

    let resolution: OntologyResolution | null;
    if (ontologyDoc === null) {
      // Memory API contract: no ontology, no disk, forever (M8).
      resolution = null;
    } else if (ontologyDoc === undefined) {
      // File-path callers only: resolveOntology disk discovery (Task 9).
      resolution = resolveOntology(bindingDoc);
    } else {
      const nameMatches =
        ontologyDoc.ontology === bindingDoc.boundOntology ? [ontologyDoc] : [];
      const exact = nameMatches.length > 0 && ontologyDoc.version === bindingDoc.boundOntologyVersion;
      resolution = { doc: exact ? ontologyDoc : null, nameMatches };
    }
    bindingDoc.ontologyResolution = resolution;
    const resolvedOntology = resolution === null ? null : resolution.doc;

    for (const rule of this.rules) {
      if (rule.ruleType !== 'binding') {
        continue; // Skip core rules — use validate() for those
      }
      try {
        allFindings.push(...(rule.fn as BindingRuleFn)(bindingDoc, resolvedOntology));
      } catch (exc) {
        allFindings.push({
          ruleId: rule.ruleId,
          severity: Severity.ERROR,
          message: `Rule '${rule.ruleId}' failed with error: ${exceptionText(exc)}`,
          location: bindingDoc.location,
          context: { exception: exceptionText(exc) },
        });
      }
    }

    return allFindings;
  }
}
