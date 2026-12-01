/**
 * Validation report data structures.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/report.py
 * (format_text / to_dict output is character-for-character identical).
 */

import type { SourceLocation } from './model.js';

export const Severity = { ERROR: 'error', WARNING: 'warning' } as const;
export type Severity = (typeof Severity)[keyof typeof Severity];

export interface FindingDiagnostic {
  path: readonly string[];
  keyword?: string;
  params?: Record<string, unknown>;
  /** Exact, one-based source coordinates. */
  line?: number;
  column?: number;
}

/** A single validation finding (error or warning). */
export interface Finding {
  /** e.g. "R24", "R30" */
  ruleId: string;
  severity: Severity;
  /** Human-readable description */
  message: string;
  location?: SourceLocation;
  context: Record<string, unknown>;
  diagnostic?: FindingDiagnostic;
}

/** Validation results for a single file. */
export class FileReport {
  filePath: string;
  findings: Finding[];

  constructor(filePath: string, findings: Finding[] = []) {
    this.filePath = filePath;
    this.findings = findings;
  }

  get errors(): Finding[] {
    return this.findings.filter((f) => f.severity === Severity.ERROR);
  }

  get warnings(): Finding[] {
    return this.findings.filter((f) => f.severity === Severity.WARNING);
  }

  get errorCount(): number {
    return this.errors.length;
  }

  get warningCount(): number {
    return this.warnings.length;
  }
}

/** Aggregated validation results for one or more files. */
export class ValidationReport {
  fileReports: FileReport[];

  constructor(fileReports: FileReport[] = []) {
    this.fileReports = fileReports;
  }

  get errorCount(): number {
    return this.fileReports.reduce((sum, fr) => sum + fr.errorCount, 0);
  }

  get warningCount(): number {
    return this.fileReports.reduce((sum, fr) => sum + fr.warningCount, 0);
  }

  /** True if there are zero errors (warnings are OK). */
  get isValid(): boolean {
    return this.errorCount === 0;
  }

  get allFindings(): Finding[] {
    return this.fileReports.flatMap((fr) => fr.findings);
  }

  /** Convert to a JSON-serializable dict (snake_case keys, per report.py to_dict). */
  toDict(): Record<string, unknown> {
    const findingToDict = (f: Finding) => ({
      rule_id: f.ruleId,
      severity: f.severity,
      message: f.message,
      location: {
        line: f.location ? f.location.line : -1,
        column: f.location ? f.location.column : -1,
        key: f.location ? f.location.key : '',
      },
      context: f.context,
    });
    return {
      files: this.fileReports.map((fr) => ({
        path: fr.filePath,
        errors: fr.errors.map(findingToDict),
        warnings: fr.warnings.map(findingToDict),
      })),
      summary: {
        total_files: this.fileReports.length,
        total_errors: this.errorCount,
        total_warnings: this.warningCount,
      },
    };
  }

  /** Format the report as human-readable text (verbatim port of format_text). */
  formatText(): string {
    const lines: string[] = [];
    for (const fr of this.fileReports) {
      lines.push(`── ${fr.filePath} ──`);

      if (fr.errors.length > 0) {
        lines.push(`\n  === ${fr.errorCount} Error${fr.errorCount !== 1 ? 's' : ''} ===\n`);
        for (const f of fr.errors) {
          const loc = ValidationReport.formatLocation(f);
          lines.push(`  [ERROR] ${f.ruleId}${loc}`);
          lines.push(`          ${f.message}`);
          lines.push('');
        }
      }

      if (fr.warnings.length > 0) {
        lines.push(`  === ${fr.warningCount} Warning${fr.warningCount !== 1 ? 's' : ''} ===\n`);
        for (const f of fr.warnings) {
          const loc = ValidationReport.formatLocation(f);
          lines.push(`  [WARN]  ${f.ruleId}${loc}`);
          lines.push(`          ${f.message}`);
          lines.push('');
        }
      }

      if (fr.findings.length === 0) {
        lines.push('  ✓ No issues found.\n');
      }
    }

    lines.push(
      `Validation complete: ${this.errorCount} error(s), ` +
        `${this.warningCount} warning(s) in ${this.fileReports.length} file(s).`,
    );
    return lines.join('\n');
  }

  /** Format a source location for display. */
  private static formatLocation(finding: Finding): string {
    const loc = finding.location;
    if (loc && loc.line > 0) {
      return loc.key ? ` (${loc.key}:${loc.line}:${loc.column})` : ` (line ${loc.line})`;
    }
    return '';
  }
}
