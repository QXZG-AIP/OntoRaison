/**
 * Semantic validation rule base and registry.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/rules/base.py. The
 * Python decorator factory becomes `register(ruleId, description, fn, opts)`
 * — same registry semantics: module-global insertion-ordered map, re-register
 * replaces in place, topological sort tolerates cycles and unregistered
 * dependencies by skipping the offending edge.
 */

import type { AolDocument } from '../model.js';
import type { BindingDocument } from '../bindingModel.js';
import type { Finding } from '../report.js';

// ── Rule function types ──────────────────────────────────────────────────────

/** Core rule: takes an AolDocument, returns findings. */
export type CoreRuleFn = (doc: AolDocument) => Finding[];

/** Binding rule: `(BindingDocument, ontology doc or null)` → findings. */
export type BindingRuleFn = (doc: BindingDocument, ontologyDoc: AolDocument | null) => Finding[];

/** Discriminator mirroring RuleInfo.rule_type. */
export type RuleType = 'core' | 'binding';

// ── Rule info ────────────────────────────────────────────────────────────────

/** Metadata for a registered rule. */
export interface RuleInfo {
  /** Unique rule identifier (e.g. "R24", "B1"). */
  ruleId: string;
  /** One-line human-readable description. */
  description: string;
  /** Rule body — CoreRuleFn for core rules, BindingRuleFn for binding rules. */
  fn: CoreRuleFn | BindingRuleFn;
  /** Rule IDs that must run before this one. */
  dependencies: string[];
  /** Rule category — "core" (ontology) or "binding". */
  ruleType: RuleType;
}

// ── Registry ─────────────────────────────────────────────────────────────────

/** Insertion-ordered global registry (Python `_registry` dict). */
const registry = new Map<string, RuleInfo>();

/** Options mirroring the Python `register(*, after, rule_type)` kwargs. */
export interface RegisterOptions {
  /** Rule IDs that must run before this one. */
  after?: string[];
  /** Rule category — defaults to "core". */
  ruleType?: RuleType;
}

/**
 * Register a semantic rule. Re-registering an ID replaces the entry in place
 * (the original position is kept, same as Python dict re-assignment).
 */
export function register(
  ruleId: string,
  description: string,
  fn: CoreRuleFn | BindingRuleFn,
  opts?: RegisterOptions,
): void {
  registry.set(ruleId, {
    ruleId,
    description,
    fn,
    dependencies: opts?.after ?? [],
    ruleType: opts?.ruleType ?? 'core',
  });
}

/** Get a single rule by ID. */
export function getRule(ruleId: string): RuleInfo | undefined {
  return registry.get(ruleId);
}

/**
 * Return all registered rules, topologically sorted by dependencies.
 * `ruleType` filters by category; omitted returns all rules.
 */
export function getAllRules(ruleType?: RuleType): RuleInfo[] {
  const rules = [...registry.values()];
  const filtered = ruleType !== undefined ? rules.filter((r) => r.ruleType === ruleType) : rules;
  return topologicalSort(filtered);
}

/** Return all registered rule IDs, optionally filtered by type. */
export function getRuleIds(ruleType?: RuleType): string[] {
  return getAllRules(ruleType).map((r) => r.ruleId);
}

/**
 * Sort rules so that dependencies come before dependents.
 * Port of `_topological_sort` (base.py:91-120): cycles are skipped (the
 * cyclic edge is ignored, both rules still run), dependencies that are not
 * part of the filtered set are skipped without error, and independent rules
 * keep stable registration order.
 */
function topologicalSort(rules: RuleInfo[]): RuleInfo[] {
  const ruleMap = new Map<string, RuleInfo>(rules.map((r) => [r.ruleId, r]));
  const visited = new Set<string>();
  const tempMark = new Set<string>();
  const result: RuleInfo[] = [];

  const visit = (ruleId: string): void => {
    if (visited.has(ruleId)) {
      return;
    }
    if (tempMark.has(ruleId)) {
      return; // Cycle detected — skip the dependency
    }
    const rule = ruleMap.get(ruleId);
    if (rule === undefined) {
      // Dependency not registered — skip
      visited.add(ruleId);
      return;
    }

    tempMark.add(ruleId);
    for (const depId of rule.dependencies) {
      visit(depId);
    }
    tempMark.delete(ruleId);
    visited.add(ruleId);
    result.push(rule);
  };

  for (const rule of rules) {
    if (!visited.has(rule.ruleId)) {
      visit(rule.ruleId);
    }
  }

  return result;
}

// ── Exception text (shared by the validator layers) ──────────────────────────

/**
 * Text used where Python interpolates an exception into a finding message
 * (`f"... {exc}"` — i.e. `str(exc)`). `${err}` in TypeScript would prefix the
 * error class name ("Error: boom"), so Error instances contribute `.message`
 * and anything else is stringified.
 */
export function exceptionText(exc: unknown): string {
  return exc instanceof Error ? exc.message : String(exc);
}
