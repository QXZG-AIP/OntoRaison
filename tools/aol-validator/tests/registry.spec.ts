/**
 * Rule registry + SemanticValidator behavior tests.
 *
 * Port-level counterparts of the base.py / semantic_validator.py semantics
 * (topological order, cycle skip, missing-dependency skip, registration-order
 * stability, exclude precedence, per-rule exception isolation, ontology
 * resolution branches). Python has no unit spec for these two modules alone —
 * they surface through test_*.py; this file pins them directly.
 *
 * The registry is module-global (same as Python's `_registry` dict) and each
 * spec file runs in its own vitest module graph, so the `T-` rules registered
 * here never leak into other spec files. Assertions within this file filter
 * by the `T-` prefix so earlier registrations never disturb later ones.
 */
import { describe, expect, it } from 'vitest';
import type { AolDocument } from '../src/model.js';
import type { BindingDocument, OntologyResolution } from '../src/bindingModel.js';
import type { Finding } from '../src/report.js';
import { Severity } from '../src/report.js';
import { loadAolFile } from '../src/parser.js';
import { loadBindingFile } from '../src/bindingParser.js';
import { getAllRules, getRule, getRuleIds, register } from '../src/rules/base.js';
import { SemanticValidator } from '../src/semanticValidator.js';
import { fixturesDir, loadFixture } from './helpers.js';

// ── Test rules (registered once; all return [] unless noted) ────────────────

const noop = (): Finding[] => [];

/** Records the (bindingDoc, ontologyDoc) args it receives. */
const bindingCalls: { ontologyDoc: AolDocument | null; resolution: OntologyResolution | null | undefined }[] = [];

register('T-REG', 'registry smoke (first version)', noop);
register('T-REG-2', 'plain rule', noop);

// Order pair: T-ORD-2 registered BEFORE T-ORD-1 but declares it as a
// dependency — the topological sort must move T-ORD-1 first.
register('T-ORD-2', 'depends on T-ORD-1', noop, { after: ['T-ORD-1'] });
register('T-ORD-1', 'base of T-ORD-2', noop);

// Mutual cycle: visit(T-CYC-1) → dep T-CYC-2 → dep T-CYC-1 (temp mark) → skip.
// Python result order: [T-CYC-2, T-CYC-1] (dependency emitted before its
// dependee because the cyclic edge is ignored).
register('T-CYC-1', 'cycle member', noop, { after: ['T-CYC-2'] });
register('T-CYC-2', 'cycle member', noop, { after: ['T-CYC-1'] });

// Dependency that is never registered — skipped, no phantom rule.
register('T-GHOST-1', 'depends on unregistered rule', noop, { after: ['T-NEVER-REGISTERED'] });

// Binding-type rule recording its invocation args.
register('T-BIND-PROBE', 'binding probe', (bindingDoc, ontologyDoc) => {
  bindingCalls.push({ ontologyDoc, resolution: bindingDoc.ontologyResolution });
  return [];
}, { ruleType: 'binding' });

// Exception-isolation rules.
register('T-THROW', 'always throws', () => {
  throw new Error('boom');
});
register(
  'T-SURVIVE',
  'runs after the throwing rule',
  () => [{ ruleId: 'T-SURVIVE', severity: Severity.WARNING, message: 'kept running', context: {} }],
);

register('T-BIND-THROW', 'binding rule that throws', () => {
  throw new Error('kaboom');
}, { ruleType: 'binding' });

// ── Registry lookups ────────────────────────────────────────────────────────

describe('register / getRule', () => {
  it('stores metadata in registration order', () => {
    const info = getRule('T-REG');
    expect(info).toBeDefined();
    expect(info!.ruleId).toBe('T-REG');
    expect(info!.description).toBe('registry smoke (first version)');
    expect(info!.dependencies).toEqual([]);
    expect(info!.ruleType).toBe('core');
    expect(typeof info!.fn).toBe('function');
  });

  it('re-registering the same ID replaces the entry in place', () => {
    register('T-REG', 'registry smoke (second version)', noop);
    expect(getRule('T-REG')!.description).toBe('registry smoke (second version)');
    // Position preserved (Python dict re-assignment keeps insertion order):
    // T-REG still precedes T-REG-2.
    const ids = getRuleIds().filter((id) => id.startsWith('T-REG'));
    expect(ids).toEqual(['T-REG', 'T-REG-2']);
  });

  it('returns undefined for an unknown rule', () => {
    expect(getRule('T-DOES-NOT-EXIST')).toBeUndefined();
  });
});

describe('getAllRules topological sort (base.py:91-120)', () => {
  const tIds = (): string[] => getRuleIds().filter((id) => id.startsWith('T-'));

  it('orders dependencies before dependents regardless of registration order', () => {
    const filtered = getRuleIds().filter((id) => id.startsWith('T-ORD-'));
    expect(filtered).toEqual(['T-ORD-1', 'T-ORD-2']);
  });

  it('skips cycles without throwing and keeps every reachable rule once', () => {
    expect(() => getAllRules()).not.toThrow();
    const filtered = getRuleIds().filter((id) => id.startsWith('T-CYC-'));
    expect(filtered).toEqual(['T-CYC-2', 'T-CYC-1']);
  });

  it('skips dependencies that are not registered', () => {
    const filtered = tIds().filter((id) => id.startsWith('T-GHOST-') || id === 'T-NEVER-REGISTERED');
    expect(filtered).toEqual(['T-GHOST-1']);
    // Every returned entry is a real registered rule (no undefined holes).
    expect(getAllRules().every((r) => r !== undefined && getRule(r.ruleId) === r)).toBe(true);
  });

  it('is stable in registration order among independent rules', () => {
    const idxReg = tIds().indexOf('T-REG');
    const idxReg2 = tIds().indexOf('T-REG-2');
    expect(idxReg).toBeLessThan(idxReg2);
  });

  it('filters by ruleType', () => {
    const binding = getAllRules('binding');
    expect(binding.map((r) => r.ruleId)).toContain('T-BIND-PROBE');
    expect(binding.every((r) => r.ruleType === 'binding')).toBe(true);
    expect(getRuleIds('binding')).toEqual(binding.map((r) => r.ruleId));

    const core = getRuleIds('core');
    expect(core).not.toContain('T-BIND-PROBE');
    expect(core).toContain('T-ORD-1');
  });
});

// ── SemanticValidator selection ─────────────────────────────────────────────

describe('SemanticValidator rule selection', () => {
  it('exclude takes precedence over ruleIds (semantic_validator.py:30-42)', () => {
    const v = new SemanticValidator({
      ruleIds: ['T-REG'],
      excludeIds: ['T-REG'],
    });
    expect(v.ruleCount).toBe(0);
    expect(v.ruleIds).toEqual([]);
  });

  it('keeps only ruleIds entries minus excludeIds', () => {
    const v = new SemanticValidator({
      ruleIds: ['T-REG', 'T-REG-2', 'T-BIND-PROBE'],
      excludeIds: ['T-REG'],
    });
    expect(v.ruleIds).toContain('T-REG-2');
    expect(v.ruleIds).toContain('T-BIND-PROBE');
    expect(v.ruleIds).not.toContain('T-REG');
    expect(v.ruleCount).toBe(2);
  });

  it('selecting only an unregistered rule ID yields zero rules and zero findings (Review Focus 5)', () => {
    const v = new SemanticValidator({ ruleIds: ['R999'] });
    expect(v.ruleCount).toBe(0);
    expect(v.validate(loadFixture('valid_basic.yaml'))).toEqual([]);
  });
});

// ── SemanticValidator core execution ────────────────────────────────────────

describe('SemanticValidator.validate', () => {
  it('wraps a failing rule without interrupting the others', () => {
    const doc = loadFixture('valid_basic.yaml');
    const findings = new SemanticValidator({ ruleIds: ['T-THROW', 'T-SURVIVE'] }).validate(doc);

    expect(findings).toHaveLength(2);
    const [thrown, survived] = findings;

    expect(thrown.ruleId).toBe('T-THROW');
    expect(thrown.severity).toBe(Severity.ERROR);
    // Message verbatim from semantic_validator.py:66.
    expect(thrown.message).toBe("Rule 'T-THROW' failed with error: boom");
    expect(thrown.location).toEqual(doc.location);
    expect(thrown.context).toEqual({ exception: 'boom' });

    expect(survived.ruleId).toBe('T-SURVIVE');
    expect(survived.severity).toBe(Severity.WARNING);
  });

  it('skips binding rules — validate() runs core only', () => {
    const before = bindingCalls.length;
    const v = new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] });
    expect(v.validate(loadFixture('valid_basic.yaml'))).toEqual([]);
    expect(bindingCalls).toHaveLength(before);
  });
});

// ── SemanticValidator.validateBinding: ontology resolution ──────────────────

/** A binding doc whose boundOntology is `test.binding` @ `1.0.0` (fresh parse per call). */
function loadBindingFixture(): BindingDocument {
  return loadBindingFile(`${fixturesDir}/binding/valid_basic.aol.binding.yaml`);
}

/** A fresh parse of the ontology that matches the binding fixture by name+version. */
function loadMatchingOntology(): AolDocument {
  return loadAolFile(`${fixturesDir}/binding/test_ontology.aol.yaml`);
}

describe('SemanticValidator.validateBinding resolution branches', () => {
  it('exact name+version match → resolution.doc is the explicit ontology', () => {
    bindingCalls.length = 0;
    const bdoc = loadBindingFixture();
    const odoc = loadMatchingOntology();
    new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] }).validateBinding(bdoc, odoc);

    expect(bdoc.ontologyResolution).toBeDefined();
    expect(bdoc.ontologyResolution!.doc).toBe(odoc);
    expect(bdoc.ontologyResolution!.nameMatches).toEqual([odoc]);
    expect(bindingCalls).toHaveLength(1);
    expect(bindingCalls[0].ontologyDoc).toBe(odoc);
  });

  it('name mismatch → doc null, nameMatches [] (semantic_validator.py:104-108)', () => {
    const bdoc = loadBindingFixture();
    const odoc = loadFixture('valid_basic.yaml'); // ontology 'test.basic' ≠ boundOntology 'test.binding'
    new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] }).validateBinding(bdoc, odoc);

    expect(bdoc.ontologyResolution).toEqual({ doc: null, nameMatches: [] });
  });

  it('name match with wrong version → doc null, nameMatches [ontology]', () => {
    const bdoc = loadBindingFixture();
    const odoc = loadMatchingOntology();
    const wrongVersion: AolDocument = { ...odoc, version: '9.9.9' };
    new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] }).validateBinding(bdoc, wrongVersion);

    expect(bdoc.ontologyResolution).toEqual({ doc: null, nameMatches: [wrongVersion] });
  });

  it('ontologyDoc omitted → resolveOntology disk discovery (Task 9 contract)', () => {
    bindingCalls.length = 0;
    const bdoc = loadBindingFixture();
    new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] }).validateBinding(bdoc);

    // The fixture lives in tests/fixtures/binding; discovery searches the
    // binding dir plus 3 parents and finds exactly test_ontology.aol.yaml.
    const resolution = bdoc.ontologyResolution!;
    expect(resolution).not.toBeNull();
    expect(resolution.nameMatches.map((d) => d.ontology)).toEqual(['test.binding']);
    expect(resolution.doc).not.toBeNull(); // boundOntologyVersion 1.0.0 matches exactly
    expect(resolution.doc!.version).toBe('1.0.0');
    expect(bindingCalls[0].ontologyDoc).toBe(resolution.doc);
    expect(bindingCalls[0].resolution).toBe(resolution);
  });

  it('explicit null ontologyDoc → ontologyResolution null, never disk (memory-API M8 contract)', () => {
    bindingCalls.length = 0;
    const bdoc = loadBindingFixture();
    new SemanticValidator({ ruleIds: ['T-BIND-PROBE'] }).validateBinding(bdoc, null);

    // Null (not an empty resolution object) is the memory "no ontology"
    // signal; bindingCrossref rules guard `if (!ontologyResolution) return []`.
    expect(bdoc.ontologyResolution).toBeNull();
    expect(bindingCalls[0].ontologyDoc).toBeNull();
    expect(bindingCalls[0].resolution).toBeNull();
  });

  it('wraps a failing binding rule without interrupting others', () => {
    const bdoc = loadBindingFixture();
    const findings = new SemanticValidator({ ruleIds: ['T-BIND-THROW'] }).validateBinding(bdoc, loadMatchingOntology());

    expect(findings).toHaveLength(1);
    expect(findings[0].ruleId).toBe('T-BIND-THROW');
    expect(findings[0].severity).toBe(Severity.ERROR);
    expect(findings[0].message).toBe("Rule 'T-BIND-THROW' failed with error: kaboom");
    expect(findings[0].location).toEqual(bdoc.location);
    expect(findings[0].context).toEqual({ exception: 'kaboom' });
  });

  it('validateBinding skips core rules', () => {
    const bdoc = loadBindingFixture();
    const findings = new SemanticValidator({ ruleIds: ['T-SURVIVE'] }).validateBinding(bdoc, loadMatchingOntology());
    expect(findings).toEqual([]);
  });
});
