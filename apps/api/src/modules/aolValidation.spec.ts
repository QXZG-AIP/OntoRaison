import { Severity, type Finding } from '@ontology/aol-validator';
import {
  ENGINE_EXCERPT_MAX_CHARS,
  bindingYamlSyntaxIssue,
  flattenFinding,
  yamlSyntaxIssue,
} from './aolValidation';

const SYNTAX_ENVELOPE = 'YAML syntax error: ';

describe('yamlSyntaxIssue (T13 hardening ①)', () => {
  it('rewrites engine-wrapped parse failures to the legacy line wording', () => {
    expect(yamlSyntaxIssue('Invalid YAML: Unexpected end of the flow at line 2, column 1:')).toBe(
      'YAML syntax error on line 2.',
    );
  });

  it('never fakes a line number for messages the engine did not wrap', () => {
    // Regression: the old unconditional /line (\d+)/ probe turned TypeError
    // echoes (which can embed arbitrary scalar text) into bogus line numbers.
    expect(
      yamlSyntaxIssue("Cannot use 'in' operator to search for 'imports' in oops line 42 nope"),
    ).toBe("YAML syntax error: Cannot use 'in' operator to search for 'imports' in oops line 42 nope");
  });

  it('collapses multi-line fallbacks to one bounded single line', () => {
    const issue = yamlSyntaxIssue(`boom line 9 ${'x'.repeat(ENGINE_EXCERPT_MAX_CHARS + 300)}\nrest`);
    expect(issue.startsWith(SYNTAX_ENVELOPE)).toBe(true);
    expect(issue).not.toContain('\n');
    expect(issue.length).toBe(SYNTAX_ENVELOPE.length + ENGINE_EXCERPT_MAX_CHARS);
  });

  it('keeps short fallback messages verbatim', () => {
    expect(yamlSyntaxIssue('Document root must be an object')).toBe(
      'YAML syntax error: Document root must be an object',
    );
  });
});

describe('bindingYamlSyntaxIssue (T13 hardening ⑤)', () => {
  it('strips the engine wrapper and collapses the excerpt to its first line', () => {
    const engine =
      'Invalid YAML: Map keys must be unique at line 2, column 1:\n\nbinding: a\nbinding: b\n^\n';
    expect(bindingYamlSyntaxIssue(engine)).toBe(
      'YAML syntax error: Map keys must be unique at line 2, column 1:',
    );
  });

  it('caps the echoed excerpt at the shared engine-excerpt bound', () => {
    const issue = bindingYamlSyntaxIssue(`Invalid YAML: ${'y'.repeat(ENGINE_EXCERPT_MAX_CHARS + 120)}`);
    expect(issue).not.toContain('\n');
    expect(issue.length).toBe(SYNTAX_ENVELOPE.length + ENGINE_EXCERPT_MAX_CHARS);
  });
});

describe('flattenFinding (T13 hardening ②)', () => {
  const rootFinding = (message: string): Finding => ({
    ruleId: 'SCHEMA',
    severity: Severity.ERROR,
    message,
    location: { filePath: 'x.aol.yaml', line: -1, column: -1, endLine: -1, key: '(root)' },
    context: {},
  });

  it('maps the root type violation to the legacy envelope wording', () => {
    expect(flattenFinding(rootFinding('must be object'), [])).toBe(
      'The YAML root must be an object.',
    );
  });

  it('keeps other unmapped root findings on the verbatim message', () => {
    expect(flattenFinding(rootFinding('must be array'), [])).toBe('must be array');
  });

  it('still dedups root required findings against the api policy strings', () => {
    const finding: Finding = {
      ruleId: 'SCHEMA',
      severity: Severity.ERROR,
      message: "must have required property 'version'",
      location: { filePath: 'x.aol.yaml', line: -1, column: -1, endLine: -1, key: '(root)' },
      context: { validator: 'required', validator_value: "params: missingProperty: 'version'" },
    };
    expect(flattenFinding(finding, ['version is required.'])).toBeNull();
    expect(flattenFinding(finding, [])).toBe('version is required.');
  });

  it('caps an over-long or multi-line non-root schema key at the shared excerpt bound', () => {
    // The key comes from ajv instancePath — user-controlled property names.
    // A pathological 2 MiB document must not echo MB-sized segments into the
    // response (T13 ④).
    const longKey = `/props/${'k'.repeat(ENGINE_EXCERPT_MAX_CHARS + 400)}`;
    const finding: Finding = {
      ruleId: 'SCHEMA',
      severity: Severity.ERROR,
      message: 'must be object',
      location: { filePath: 'x.aol.yaml', line: -1, column: -1, endLine: -1, key: longKey },
      context: {},
    };
    expect(flattenFinding(finding, [])).toBe(
      `${longKey.slice(0, ENGINE_EXCERPT_MAX_CHARS)}: must be object`,
    );

    const multiline: Finding = { ...finding, location: { ...finding.location, key: '/a\nb'.repeat(300) } };
    const issue = flattenFinding(multiline, [])!;
    expect(issue).not.toContain('\n');
    expect(issue.length).toBeLessThanOrEqual(ENGINE_EXCERPT_MAX_CHARS + ': must be object'.length);
  });
});
