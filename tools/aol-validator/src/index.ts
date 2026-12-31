/**
 * AOL Validator — public API surface.
 *
 * Verbatim TypeScript port of $PY/src/aol_validator/__init__.py
 * (validate / validate_pair / list_rules / _validate_ontology_file /
 * _validate_binding_file), plus the memory entry points Python has no
 * counterpart for (validateContent / validatePairContent) required by the
 * ontology workspace SDK.
 *
 * Rule registration is triggered by the side-effect import of
 * `./rules/index.js` below (mirroring `__init__.py:35-44`); Tasks 7–9
 * append further rule modules there. `tests/index.spec.ts` pins the
 * registered set.
 */

import { basename } from 'node:path';
import type { AolDocument } from './model.js';
import type { BindingDocument } from './bindingModel.js';
import { loadAolFile, parseAolContent } from './parser.js';
import { loadBindingFile, parseBindingContent } from './bindingParser.js';
import {
  FileReport,
  Severity,
  ValidationReport,
  type Finding,
} from './report.js';
import {
  SchemaValidator,
  bundledBindingSchemaPath,
  bundledOntologySchemaPath,
} from './schemaValidator.js';
import { SemanticValidator } from './semanticValidator.js';
// Import all rule modules to trigger registration (__init__.py:35-44).
import './rules/index.js';
import { exceptionText, getAllRules } from './rules/base.js';

export const VERSION = '0.1.0';

// ── Public option shapes ─────────────────────────────────────────────────────

/** Options mirroring the Python `validate()` kwargs. */
export interface ValidateOptions {
  /** Specific rule IDs to run. Omitted runs all registered rules. */
  rules?: string[];
  /** Rule IDs to exclude (takes precedence over `rules`). */
  excludeRules?: string[];
  /** Continue to semantic validation even if structural errors exist. */
  continueOnSchemaErrors?: boolean;
  /** Custom JSON Schema path for ontology files. Default: bundled. */
  schemaPath?: string;
  /** Custom JSON Schema path for binding files. Default: bundled. */
  bindingSchemaPath?: string;
}

/** Options for `validateContent()` — ValidateOptions plus memory-mode knobs. */
export interface ValidateContentOptions extends ValidateOptions {
  /** Report label / type-detection hint. Default `<content>`. */
  filePath?: string;
  /** Document type; `auto` decides from `filePath`. Default `auto`. */
  type?: 'auto' | 'ontology' | 'binding';
  /**
   * Ontology content for cross-document binding validation. When given with
   * a binding document, the call runs validatePairContent semantics (two
   * FileReports). Ignored for ontology documents.
   */
  ontologyContent?: string;
  /** Report label for `ontologyContent`. Default `<ontology>`. */
  ontologyPath?: string;
}

// ── Type dispatch ────────────────────────────────────────────────────────────

/** Return true if the file is a binding file (.aol.binding.*). */
export function isBindingFileName(fileName: string): boolean {
  return fileName.toLowerCase().includes('.aol.binding.');
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * High-level API: validate a single AOL ontology or binding file.
 * File type is auto-detected from the filename extension.
 */
export function validate(filePath: string, opts?: ValidateOptions): ValidationReport {
  const semantic = new SemanticValidator({
    ruleIds: opts?.rules,
    excludeIds: opts?.excludeRules,
  });
  const continueOnSchemaErrors = opts?.continueOnSchemaErrors ?? false;

  let fileReport: FileReport;
  if (isBindingFileName(basename(filePath))) {
    const bindingSchema = new SchemaValidator(
      opts?.bindingSchemaPath ?? bundledBindingSchemaPath(),
    );
    fileReport = validateBindingFile(filePath, bindingSchema, semantic, continueOnSchemaErrors);
  } else {
    // schemaPath undefined → SchemaValidator falls back to the bundled schema.
    const schemaValidator = new SchemaValidator(opts?.schemaPath);
    fileReport = validateOntologyFile(filePath, schemaValidator, semantic, continueOnSchemaErrors);
  }

  return new ValidationReport([fileReport]);
}

/**
 * In-memory counterpart of `validate()`: no filesystem access at all (M8).
 *
 * `type: 'auto'` decides from `filePath` (default `<content>`). A binding
 * document with `ontologyContent` runs pair semantics (two FileReports,
 * explicit ontology doc — never disk discovery). Otherwise the single-memory
 * document path runs: the binding variant calls `validateBinding(doc, null)`
 * so cross-document rules receive `ontologyDoc: null` and, per the
 * semanticValidator.ts contract, must return [] — memory validation can
 * therefore never produce cross-document findings or touch the filesystem.
 */
export function validateContent(
  content: string,
  opts?: ValidateContentOptions,
): ValidationReport {
  const filePath = opts?.filePath ?? '<content>';
  const kind = opts?.type ?? 'auto';
  const effectiveKind =
    kind === 'auto' ? (isBindingFileName(basename(filePath)) ? 'binding' : 'ontology') : kind;

  if (effectiveKind === 'binding' && opts?.ontologyContent !== undefined) {
    // Pair mode: the report paths are the labels (default '<ontology>' and
    // the effective binding label, i.e. `filePath` — '<content>' unless the
    // caller set it). Pair semantics pin their own schema/validator options,
    // mirroring Python validate_pair (no configurable kwargs).
    return validatePairContent(opts.ontologyContent, content, {
      ontologyPath: opts?.ontologyPath ?? '<ontology>',
      bindingPath: filePath,
    });
  }

  const semantic = new SemanticValidator({
    ruleIds: opts?.rules,
    excludeIds: opts?.excludeRules,
  });
  const continueOnSchemaErrors = opts?.continueOnSchemaErrors ?? false;

  const { fileReport } =
    effectiveKind === 'binding'
      ? validateBindingContent(
          content,
          filePath,
          new SchemaValidator(opts?.bindingSchemaPath ?? bundledBindingSchemaPath()),
          semantic,
          continueOnSchemaErrors,
        )
      : validateOntologyContent(
          content,
          filePath,
          new SchemaValidator(opts?.schemaPath),
          semantic,
          continueOnSchemaErrors,
        );

  return new ValidationReport([fileReport]);
}

/**
 * Validate exactly two files without discovering other ontology candidates
 * (port of `validate_pair`). Any failure loading, schema-checking or
 * semantically validating the binding side lands as one PARSE finding on the
 * binding report (message verbatim, __init__.py:122-126).
 */
export function validatePair(ontologyPath: string, bindingPath: string): ValidationReport {
  const semantic = new SemanticValidator();
  const ontologyReport = validateOntologyFile(
    ontologyPath,
    new SchemaValidator(bundledOntologySchemaPath()),
    semantic,
    false,
  );

  const bindingReport = new FileReport(bindingPath);
  try {
    const bindingDoc = loadBindingFile(bindingPath);
    bindingReport.findings.push(
      ...new SchemaValidator(bundledBindingSchemaPath()).validate(bindingDoc.rawData, bindingPath),
    );
    if (ontologyReport.errors.length === 0 && bindingReport.errors.length === 0) {
      const ontologyDoc = loadAolFile(ontologyPath);
      bindingReport.findings.push(...semantic.validateBinding(bindingDoc, ontologyDoc));
    }
  } catch (exc) {
    bindingReport.findings.push({
      ruleId: 'PARSE',
      severity: Severity.ERROR,
      message: `Failed to validate explicit document pair: ${exceptionText(exc)}`,
      // Python sets no context here (Finding default {}).
      context: {},
    });
  }

  return new ValidationReport([ontologyReport, bindingReport]);
}

/**
 * In-memory counterpart of `validatePair()` (TS addition — Python has no
 * memory pair entry). Default labels `<ontology>` / `<binding>`. Any
 * error-level finding on either side (schema / PARSE / semantic) skips binding
 * semantics, mirroring the
 * `if not ontology_report.errors and not binding_report.errors` gate
 * (validate_pair, __init__.py:119).
 */
export function validatePairContent(
  ontologyContent: string,
  bindingContent: string,
  opts?: { ontologyPath?: string; bindingPath?: string },
): ValidationReport {
  const ontologyPath = opts?.ontologyPath ?? '<ontology>';
  const bindingPath = opts?.bindingPath ?? '<binding>';

  const semantic = new SemanticValidator();
  const { fileReport: ontologyReport, doc: ontologyDoc } = validateOntologyContent(
    ontologyContent,
    ontologyPath,
    new SchemaValidator(bundledOntologySchemaPath()),
    semantic,
    false,
  );

  const bindingReport = new FileReport(bindingPath);
  try {
    const bindingDoc = parseBindingContent(bindingContent, bindingPath);
    bindingReport.findings.push(
      ...new SchemaValidator(bundledBindingSchemaPath()).validate(bindingDoc.rawData, bindingPath),
    );
    if (ontologyReport.errors.length === 0 && bindingReport.errors.length === 0) {
      // ontologyDoc is non-null whenever the ontology report is error-free
      // (it parsed; otherwise PARSE would be an error) — pair semantics use
      // the explicit document, never disk discovery.
      bindingReport.findings.push(...semantic.validateBinding(bindingDoc, ontologyDoc as AolDocument));
    }
  } catch (exc) {
    bindingReport.findings.push({
      ruleId: 'PARSE',
      severity: Severity.ERROR,
      message: `Failed to validate explicit document pair: ${exceptionText(exc)}`,
      context: {},
    });
  }

  return new ValidationReport([ontologyReport, bindingReport]);
}

/** Return all registered semantic rules as `{ ruleId: description }`. */
export function listRules(ruleType?: 'core' | 'binding'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of getAllRules(ruleType)) {
    out[rule.ruleId] = rule.description;
  }
  return out;
}

// ── Internal pipelines (Python _validate_ontology_file / _validate_binding_file) ─

function hasSchemaErrors(findings: Finding[]): boolean {
  return findings.some((f) => f.severity === Severity.ERROR);
}

function parseFailure(message: string, exc: unknown, context: Record<string, unknown>): Finding {
  return {
    ruleId: 'PARSE',
    severity: Severity.ERROR,
    message: `${message}${exceptionText(exc)}`,
    context,
  };
}

/** Validate an ontology file: parse → JSON Schema → semantic (unless blocked). */
function validateOntologyFile(
  filePath: string,
  schemaValidator: SchemaValidator,
  semantic: SemanticValidator,
  continueOnSchemaErrors: boolean,
): FileReport {
  const fileReport = new FileReport(filePath);

  let doc: AolDocument;
  try {
    doc = loadAolFile(filePath);
  } catch (exc) {
    fileReport.findings.push(
      parseFailure('Failed to parse file: ', exc, { exception: exceptionText(exc) }),
    );
    return fileReport;
  }

  // Pass 1: JSON Schema
  const schemaFindings = schemaValidator.validate(doc.rawData, filePath);
  fileReport.findings.push(...schemaFindings);

  if (hasSchemaErrors(schemaFindings) && !continueOnSchemaErrors) {
    return fileReport;
  }

  // Pass 2: Semantic
  fileReport.findings.push(...semantic.validate(doc));

  return fileReport;
}

/** Validate a binding file (port of `_validate_binding_file`). */
function validateBindingFile(
  filePath: string,
  bindingSchema: SchemaValidator,
  semantic: SemanticValidator,
  continueOnSchemaErrors: boolean,
): FileReport {
  const fileReport = new FileReport(filePath);

  let doc: BindingDocument;
  try {
    doc = loadBindingFile(filePath);
  } catch (exc) {
    fileReport.findings.push(
      parseFailure('Failed to parse binding file: ', exc, { exception: exceptionText(exc) }),
    );
    return fileReport;
  }

  // Pass 1: JSON Schema (binding schema)
  const schemaFindings = bindingSchema.validate(doc.rawData, filePath);
  fileReport.findings.push(...schemaFindings);

  if (hasSchemaErrors(schemaFindings) && !continueOnSchemaErrors) {
    return fileReport;
  }

  // Pass 2: Semantic (binding rules). `undefined` → resolveOntology disk
  // discovery — the ONLY validateBinding branch that touches the filesystem.
  fileReport.findings.push(...semantic.validateBinding(doc));

  return fileReport;
}

/**
 * Memory twin of `validateOntologyFile`. PARSE message is
 * `Failed to parse content: <err>` — a deliberate TS addition (Python has no
 * memory entry point; controller ruling 3). Also returns the parsed doc (or
 * null) so pair callers avoid a second parse.
 */
function validateOntologyContent(
  content: string,
  filePath: string,
  schemaValidator: SchemaValidator,
  semantic: SemanticValidator,
  continueOnSchemaErrors: boolean,
): { fileReport: FileReport; doc: AolDocument | null } {
  const fileReport = new FileReport(filePath);

  let doc: AolDocument;
  try {
    doc = parseAolContent(content, filePath);
  } catch (exc) {
    fileReport.findings.push(
      parseFailure('Failed to parse content: ', exc, { exception: exceptionText(exc) }),
    );
    return { fileReport, doc: null };
  }

  // Pass 1: JSON Schema
  const schemaFindings = schemaValidator.validate(doc.rawData, filePath);
  fileReport.findings.push(...schemaFindings);

  if (hasSchemaErrors(schemaFindings) && !continueOnSchemaErrors) {
    return { fileReport, doc };
  }

  // Pass 2: Semantic
  fileReport.findings.push(...semantic.validate(doc));

  return { fileReport, doc };
}

/**
 * Memory twin of `validateBindingFile`. Binding semantics are called with an
 * explicit `null` ontology document (M8 — memory validation NEVER touches the
 * filesystem): validateBinding stores a null `ontologyResolution`, every
 * cross-document rule guards on it, and the disk-discovery branch is
 * unreachable from here (see the branch contract in semanticValidator.ts).
 */
function validateBindingContent(
  content: string,
  filePath: string,
  bindingSchema: SchemaValidator,
  semantic: SemanticValidator,
  continueOnSchemaErrors: boolean,
): { fileReport: FileReport; doc: BindingDocument | null } {
  const fileReport = new FileReport(filePath);

  let doc: BindingDocument;
  try {
    doc = parseBindingContent(content, filePath);
  } catch (exc) {
    fileReport.findings.push(
      parseFailure('Failed to parse content: ', exc, { exception: exceptionText(exc) }),
    );
    return { fileReport, doc: null };
  }

  // Pass 1: JSON Schema (binding schema)
  const schemaFindings = bindingSchema.validate(doc.rawData, filePath);
  fileReport.findings.push(...schemaFindings);

  if (hasSchemaErrors(schemaFindings) && !continueOnSchemaErrors) {
    return { fileReport, doc };
  }

  // Pass 2: Semantic (binding rules, memory contract — explicit null).
  fileReport.findings.push(...semantic.validateBinding(doc, null));

  return { fileReport, doc };
}

// ── Re-exports (surface mirrors __init__.py __all__) ─────────────────────────

export { loadAolFile, parseAolContent } from './parser.js';
export { loadBindingFile, parseBindingContent } from './bindingParser.js';
export { FileReport, Severity, ValidationReport } from './report.js';
export type { Finding } from './report.js';
export { SchemaValidator } from './schemaValidator.js';
export { SemanticValidator } from './semanticValidator.js';
export type {
  AolDocument,
  ClassDef,
  FunctionDef,
  ImportDef,
  IndividualDef,
  MetricDef,
  PropertyConstraint,
  RelationshipDef,
  SourceLocation,
  StandardDef,
} from './model.js';
export type {
  BindingDocument,
  ClassBindingDef,
  ColumnDef,
  DatasourceDef,
  KeysDef,
  QueryDef,
  ResourceDef,
} from './bindingModel.js';
