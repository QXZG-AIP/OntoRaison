import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateOntologyContentBrowser, validatePairContentBrowser } from '../src/browser.js';
import { validateContent, validatePairContent } from '../src/index.js';
import { fixturesDir } from './helpers.js';

const sample = `ontology: demo
version: "1"
displayName: Demo
classes:
  Order:
    displayName: Order
metrics:
  BadMetric:
    displayName: Bad
    facts: [MissingClass]
`;

describe('validateOntologyContentBrowser', () => {
  it('pinpoints invalid and unknown fields without inventing a position for missing fields', () => {
    const findings = validateOntologyContentBrowser(`ontology: demo
classes:
  Order:
    properties:
      amount: { type: decimal, typo: true }
      label: { description: Missing type }
`).allFindings;
    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ diagnostic: expect.objectContaining({
        path: ['classes', 'Order', 'properties', 'amount', 'type'],
        keyword: 'enum',
        params: expect.objectContaining({
          actual: 'decimal',
          allowedValues: expect.arrayContaining(['number', 'integer']),
        }),
        line: 5,
        column: 17,
      }) }),
      expect.objectContaining({ diagnostic: expect.objectContaining({
        path: ['classes', 'Order', 'properties', 'amount', 'typo'],
        keyword: 'additionalProperties',
        line: 5,
      }) }),
    ]));
    const missing = findings.find((finding) => finding.diagnostic?.keyword === 'required');
    expect(missing?.diagnostic?.path).toEqual(['classes', 'Order', 'properties', 'label', 'type']);
    expect(missing?.diagnostic?.line).toBeUndefined();
  });

  it('keeps a duplicate YAML key parser code and position', () => {
    const [finding] = validateOntologyContentBrowser('ontology: demo\nontology: other\n').allFindings;
    expect(finding.diagnostic).toMatchObject({ keyword: 'DUPLICATE_KEY', line: 2, column: 1 });
  });

  it('matches Node validateContent on severity, ruleId, and metric context', () => {
    const node = validateContent(sample);
    const browser = validateOntologyContentBrowser(sample);
    expect(browser.errorCount).toBe(node.errorCount);
    const pick = (report: typeof node) =>
      report.allFindings
        .map((f) => ({
          ruleId: f.ruleId,
          severity: f.severity,
          metric: f.context?.metric ?? null,
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    expect(pick(browser)).toEqual(pick(node));
  });
});

const bindingFixtureContent = (): string =>
  readFileSync(`${fixturesDir}/binding/valid_basic.aol.binding.yaml`, 'utf-8');
const matchingOntologyContent = (): string =>
  readFileSync(`${fixturesDir}/binding/test_ontology.aol.yaml`, 'utf-8');

function findingKey(report: {
  allFindings: { ruleId: string; severity: string; message: string }[];
  fileReports: { filePath: string }[];
}) {
  return {
    paths: report.fileReports.map((fr) => fr.filePath),
    findings: report.allFindings
      .map((f) => ({ ruleId: f.ruleId, severity: f.severity, message: f.message }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  };
}

describe('validatePairContentBrowser', () => {
  it('keeps the document and array index for independent schema errors', () => {
    const { fileReports } = validatePairContentBrowser(
      'ontology: demo\nclasses:\n  Order:\n    aliases: [Order, 42]\n',
      'binding: invalid\n',
      { ontologyPath: 'orders.yaml', bindingPath: 'orders.binding.yaml' },
    );
    expect(fileReports.map((report) => report.filePath)).toEqual(['orders.yaml', 'orders.binding.yaml']);
    expect(fileReports[0].findings).toContainEqual(expect.objectContaining({
      diagnostic: expect.objectContaining({ path: ['classes', 'Order', 'aliases', '1'], line: 4 }),
    }));
    expect(fileReports[1].errorCount).toBeGreaterThan(0);
  });

  it('matches Node validatePairContent on a valid ontology+binding pair', () => {
    const ontology = matchingOntologyContent();
    const binding = bindingFixtureContent();
    const node = validatePairContent(ontology, binding);
    const browser = validatePairContentBrowser(ontology, binding);
    expect(browser.errorCount).toBe(0);
    expect(browser.errorCount).toBe(node.errorCount);
    expect(findingKey(browser)).toEqual(findingKey(node));
  });

  it('reports errors for an illegal binding, matching Node validatePairContent', () => {
    const ontology = matchingOntologyContent();
    const binding = 'binding: x\n';
    const node = validatePairContent(ontology, binding);
    const browser = validatePairContentBrowser(ontology, binding);
    expect(browser.fileReports[1].errorCount).toBeGreaterThan(0);
    expect(findingKey(browser)).toEqual(findingKey(node));
  });

  it('reports ontology errors and skips binding semantics when the ontology is invalid', () => {
    const ontology = 'ontology: x\nunknown_field: 1\n';
    const binding = bindingFixtureContent();
    const node = validatePairContent(ontology, binding);
    const browser = validatePairContentBrowser(ontology, binding);
    expect(browser.fileReports[0].errorCount).toBeGreaterThan(0);
    expect(browser.fileReports[1].findings.filter((f) => /^B\d+$/.test(f.ruleId))).toEqual([]);
    expect(findingKey(browser)).toEqual(findingKey(node));
  });
});
