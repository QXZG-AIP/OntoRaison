import { describe, expect, it } from 'vitest';
import type { SourceLocation } from '../src/model.js';
import { FileReport, Finding, Severity, ValidationReport } from '../src/report.js';

// Expected strings derived verbatim from the Python reference implementation
// ($PY/src/aol_validator/report.py format_text / to_dict f-strings).

function loc(line: number, column: number, key: string): SourceLocation {
  return { filePath: 'a.aol.yaml', line, column, endLine: -1, key };
}

function finding(
  ruleId: string,
  severity: Severity,
  message: string,
  location?: SourceLocation,
): Finding {
  return { ruleId, severity, message, location, context: {} };
}

describe('Severity', () => {
  it('has error and warning values', () => {
    expect(Severity.ERROR).toBe('error');
    expect(Severity.WARNING).toBe('warning');
  });
});

describe('FileReport', () => {
  it('splits findings into errors and warnings', () => {
    const fr = new FileReport('a.aol.yaml', [
      finding('R18', Severity.ERROR, 'e1'),
      finding('R22', Severity.WARNING, 'w1'),
      finding('R10', Severity.ERROR, 'e2'),
    ]);
    expect(fr.errors.map((f) => f.ruleId)).toEqual(['R18', 'R10']);
    expect(fr.warnings.map((f) => f.ruleId)).toEqual(['R22']);
    expect(fr.errorCount).toBe(2);
    expect(fr.warningCount).toBe(1);
  });

  it('defaults findings to an empty list', () => {
    const fr = new FileReport('a.aol.yaml');
    expect(fr.findings).toEqual([]);
    expect(fr.errorCount).toBe(0);
    expect(fr.warningCount).toBe(0);
  });
});

describe('ValidationReport.formatText', () => {
  it('renders a single error block with a keyless location', () => {
    const report = new ValidationReport([
      new FileReport('a.aol.yaml', [
        finding(
          'R18',
          Severity.ERROR,
          'Relationship from/to must reference declared classes',
          loc(3, 0, ''),
        ),
      ]),
    ]);
    expect(report.formatText()).toBe(`── a.aol.yaml ──

  === 1 Error ===

  [ERROR] R18 (line 3)
          Relationship from/to must reference declared classes

Validation complete: 1 error(s), 0 warning(s) in 1 file(s).`);
  });

  it('renders a single warning block with a keyed location', () => {
    const report = new ValidationReport([
      new FileReport('a.aol.yaml', [
        finding('R22', Severity.WARNING, 'Class has no properties', loc(10, 2, 'classes.Person')),
      ]),
    ]);
    expect(report.formatText()).toBe(`── a.aol.yaml ──
  === 1 Warning ===

  [WARN]  R22 (classes.Person:10:2)
          Class has no properties

Validation complete: 0 error(s), 1 warning(s) in 1 file(s).`);
  });

  it('renders an empty file report', () => {
    const report = new ValidationReport([new FileReport('b.aol.yaml')]);
    expect(report.formatText()).toBe(`── b.aol.yaml ──
  ✓ No issues found.

Validation complete: 0 error(s), 0 warning(s) in 1 file(s).`);
  });

  it('omits the location suffix when a finding has no location', () => {
    const report = new ValidationReport([
      new FileReport('c.aol.yaml', [finding('R10', Severity.ERROR, 'Name collision')]),
    ]);
    expect(report.formatText()).toBe(`── c.aol.yaml ──

  === 1 Error ===

  [ERROR] R10
          Name collision

Validation complete: 1 error(s), 0 warning(s) in 1 file(s).`);
  });

  it('renders mixed error and warning blocks for one file', () => {
    const report = new ValidationReport([
      new FileReport('a.aol.yaml', [
        finding(
          'R18',
          Severity.ERROR,
          'Relationship from/to must reference declared classes',
          loc(3, 0, ''),
        ),
        finding('R22', Severity.WARNING, 'Class has no properties', loc(10, 2, 'classes.Person')),
      ]),
    ]);
    expect(report.formatText()).toBe(`── a.aol.yaml ──

  === 1 Error ===

  [ERROR] R18 (line 3)
          Relationship from/to must reference declared classes

  === 1 Warning ===

  [WARN]  R22 (classes.Person:10:2)
          Class has no properties

Validation complete: 1 error(s), 1 warning(s) in 1 file(s).`);
  });

  it('pluralizes block headers and aggregates across files', () => {
    const report = new ValidationReport([
      new FileReport('x.yaml', [
        finding('R1', Severity.ERROR, 'e1'),
        finding('R2', Severity.ERROR, 'e2'),
      ]),
      new FileReport('y.yaml', [finding('W1', Severity.WARNING, 'w1')]),
    ]);
    expect(report.formatText()).toBe(`── x.yaml ──

  === 2 Errors ===

  [ERROR] R1
          e1

  [ERROR] R2
          e2

── y.yaml ──
  === 1 Warning ===

  [WARN]  W1
          w1

Validation complete: 2 error(s), 1 warning(s) in 2 file(s).`);
  });

  it('renders a report with no file reports', () => {
    const report = new ValidationReport();
    expect(report.formatText()).toBe('Validation complete: 0 error(s), 0 warning(s) in 0 file(s).');
  });
});

describe('ValidationReport.toDict', () => {
  it('produces the full JSON shape with snake_case keys', () => {
    const report = new ValidationReport([
      new FileReport('a.aol.yaml', [
        finding(
          'R18',
          Severity.ERROR,
          'Relationship from/to must reference declared classes',
          loc(3, 0, ''),
        ),
        finding('R22', Severity.WARNING, 'Class has no properties', loc(10, 2, 'classes.Person')),
      ]),
    ]);
    expect(report.toDict()).toEqual({
      files: [
        {
          path: 'a.aol.yaml',
          errors: [
            {
              rule_id: 'R18',
              severity: 'error',
              message: 'Relationship from/to must reference declared classes',
              location: { line: 3, column: 0, key: '' },
              context: {},
            },
          ],
          warnings: [
            {
              rule_id: 'R22',
              severity: 'warning',
              message: 'Class has no properties',
              location: { line: 10, column: 2, key: 'classes.Person' },
              context: {},
            },
          ],
        },
      ],
      summary: { total_files: 1, total_errors: 1, total_warnings: 1 },
    });
  });

  it('defaults location to line/column -1 and empty key when absent', () => {
    const report = new ValidationReport([
      new FileReport('c.aol.yaml', [finding('R10', Severity.ERROR, 'Name collision')]),
    ]);
    expect(report.toDict()).toEqual({
      files: [
        {
          path: 'c.aol.yaml',
          errors: [
            {
              rule_id: 'R10',
              severity: 'error',
              message: 'Name collision',
              location: { line: -1, column: -1, key: '' },
              context: {},
            },
          ],
          warnings: [],
        },
      ],
      summary: { total_files: 1, total_errors: 1, total_warnings: 0 },
    });
  });
});

describe('ValidationReport aggregation', () => {
  const report = new ValidationReport([
    new FileReport('x.yaml', [
      finding('R1', Severity.ERROR, 'e1'),
      finding('R2', Severity.ERROR, 'e2'),
    ]),
    new FileReport('y.yaml', [finding('W1', Severity.WARNING, 'w1')]),
  ]);

  it('sums errorCount and warningCount across file reports', () => {
    expect(report.errorCount).toBe(2);
    expect(report.warningCount).toBe(1);
  });

  it('flattens allFindings across file reports', () => {
    expect(report.allFindings.map((f) => f.ruleId)).toEqual(['R1', 'R2', 'W1']);
  });

  it('is invalid when any error exists', () => {
    expect(report.isValid).toBe(false);
  });

  it('is valid with warnings only', () => {
    const warnOnly = new ValidationReport([
      new FileReport('y.yaml', [finding('W1', Severity.WARNING, 'w1')]),
    ]);
    expect(warnOnly.isValid).toBe(true);
    expect(warnOnly.errorCount).toBe(0);
    expect(warnOnly.warningCount).toBe(1);
  });

  it('is valid when empty', () => {
    expect(new ValidationReport().isValid).toBe(true);
  });
});
