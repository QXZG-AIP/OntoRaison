/**
 * Browser-safe ontology validation entry.
 *
 * Uses an inlined JSON Schema (no `node:fs` read at call time) and the same
 * parse → schema → semantic pipeline as `validateContent` for ontology docs.
 * Callers that bundle for the browser must stub any transitive `node:*`
 * imports pulled in by the shared parser/rules graph (see apps/web Vite
 * aliases).
 */

import ontologySchema from './schemas/aol.schema.json' with { type: 'json' };
import bindingSchema from './schemas/aol.binding.schema.json' with { type: 'json' };
import { parseBindingDocument } from './bindingParser.js';
import type { AolDocument } from './model.js';
import { parseAolDocument } from './parser.js';
import { exceptionText } from './rules/base.js';
import { FileReport, Severity, ValidationReport, type Finding } from './report.js';
import { SchemaValidator } from './schemaValidator.js';
import { SemanticValidator } from './semanticValidator.js';
import { buildLineMap, InvalidYamlError } from './sourceMapping.js';
// Trigger rule registration (same side-effect as the package root).
import './rules/index.js';

export type ValidateOntologyContentBrowserOptions = {
  filePath?: string;
  continueOnSchemaErrors?: boolean;
};

function hasSchemaErrors(findings: Finding[]): boolean {
  return findings.some((f) => f.severity === Severity.ERROR);
}

function parseDiagnostic(error: unknown): Finding['diagnostic'] {
  return {
    path: [],
    keyword: error instanceof InvalidYamlError ? error.code
      : error instanceof TypeError && error.message === 'Document root must be an object'
        ? 'DOCUMENT_ROOT' : 'PARSE',
    ...(error instanceof InvalidYamlError && error.position),
  };
}

/**
 * In-memory ontology validation for browser / web clients.
 * Finding shape matches Node `validateContent` for ontology documents.
 */
export function validateOntologyContentBrowser(
  content: string,
  opts?: ValidateOntologyContentBrowserOptions,
): ValidationReport {
  const filePath = opts?.filePath ?? '<content>';
  const continueOnSchemaErrors = opts?.continueOnSchemaErrors ?? false;
  const fileReport = new FileReport(filePath);
  const schemaValidator = SchemaValidator.fromObject(
    ontologySchema as Record<string, unknown>,
  );
  const semantic = new SemanticValidator();

  let doc;
  let lineMap;
  try {
    const parsed = buildLineMap(content, filePath, true);
    lineMap = parsed.lineMap;
    doc = parseAolDocument(parsed.raw, filePath, lineMap);
  } catch (exc) {
    fileReport.findings.push({
      ruleId: 'PARSE',
      severity: Severity.ERROR,
      message: `Failed to parse content: ${exceptionText(exc)}`,
      context: { exception: exceptionText(exc) },
      diagnostic: parseDiagnostic(exc),
    });
    return new ValidationReport([fileReport]);
  }

  const schemaFindings = schemaValidator.validate(doc.rawData, filePath, lineMap);
  fileReport.findings.push(...schemaFindings);

  if (hasSchemaErrors(schemaFindings) && !continueOnSchemaErrors) {
    return new ValidationReport([fileReport]);
  }

  fileReport.findings.push(...semantic.validate(doc));
  return new ValidationReport([fileReport]);
}

export type ValidatePairContentBrowserOptions = {
  ontologyPath?: string;
  bindingPath?: string;
};

/**
 * In-memory ontology+binding pair validation for browser / web clients.
 * Finding shape matches Node `validatePairContent`. Schemas are inlined;
 * binding semantics run only when both sides are free of error-level findings.
 */
export function validatePairContentBrowser(
  ontologyContent: string,
  bindingContent: string,
  opts?: ValidatePairContentBrowserOptions,
): ValidationReport {
  const ontologyPath = opts?.ontologyPath ?? '<ontology>';
  const bindingPath = opts?.bindingPath ?? '<binding>';
  const semantic = new SemanticValidator();
  const ontologySchemaValidator = SchemaValidator.fromObject(
    ontologySchema as Record<string, unknown>,
  );
  const bindingSchemaValidator = SchemaValidator.fromObject(
    bindingSchema as Record<string, unknown>,
  );

  const ontologyReport = new FileReport(ontologyPath);
  let ontologyDoc: AolDocument | null = null;
  let ontologyLineMap;
  try {
    const parsed = buildLineMap(ontologyContent, ontologyPath, true);
    ontologyLineMap = parsed.lineMap;
    ontologyDoc = parseAolDocument(parsed.raw, ontologyPath, ontologyLineMap);
  } catch (exc) {
    ontologyReport.findings.push({
      ruleId: 'PARSE',
      severity: Severity.ERROR,
      message: `Failed to parse content: ${exceptionText(exc)}`,
      context: { exception: exceptionText(exc) },
      diagnostic: parseDiagnostic(exc),
    });
  }

  if (ontologyDoc) {
    const schemaFindings = ontologySchemaValidator.validate(ontologyDoc.rawData, ontologyPath, ontologyLineMap);
    ontologyReport.findings.push(...schemaFindings);
    if (!hasSchemaErrors(schemaFindings)) {
      ontologyReport.findings.push(...semantic.validate(ontologyDoc));
    }
  }

  const bindingReport = new FileReport(bindingPath);
  try {
    const parsed = buildLineMap(bindingContent, bindingPath, true);
    const bindingDoc = parseBindingDocument(parsed.raw, bindingPath, parsed.lineMap);
    bindingReport.findings.push(
      ...bindingSchemaValidator.validate(bindingDoc.rawData, bindingPath, parsed.lineMap),
    );
    if (ontologyReport.errors.length === 0 && bindingReport.errors.length === 0) {
      bindingReport.findings.push(
        ...semantic.validateBinding(bindingDoc, ontologyDoc as AolDocument),
      );
    }
  } catch (exc) {
    bindingReport.findings.push({
      ruleId: 'PARSE',
      severity: Severity.ERROR,
      message: `Failed to validate explicit document pair: ${exceptionText(exc)}`,
      context: {},
      diagnostic: parseDiagnostic(exc),
    });
  }

  return new ValidationReport([ontologyReport, bindingReport]);
}

export { Severity, ValidationReport, FileReport } from './report.js';
export type { Finding, FindingDiagnostic } from './report.js';
