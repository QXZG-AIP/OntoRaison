import yaml from 'js-yaml';
import {
  parseBindingContent,
  Severity,
  validateContent,
  validatePairContent,
  type BindingDocument,
} from '@ontology/aol-validator';
import {
  ROOT_GUARD_MESSAGE,
  ROOT_NOT_OBJECT_ISSUE,
  bindingYamlSyntaxIssue,
  flattenFinding,
} from '../aolValidation.js';

export const BINDING_CONTENT_MAX_BYTES: number = 1024 * 1024;

type StringMap = Record<string, unknown>;

/** Persist the platform's legacy empty-list fallback explicitly for AOL consumers. */
export function expandEmptyRelationshipJoinColumns(content: string): string {
  if (Buffer.byteLength(content, 'utf8') > BINDING_CONTENT_MAX_BYTES) return content;
  let root: StringMap | null;
  try {
    root = asStringMap(yaml.load(content));
  } catch {
    return content;
  }
  const relationships = asStringMap(root?.relationshipBindings);
  if (!relationships) return content;
  let changed = false;
  for (const rawRelationship of Object.values(relationships)) {
    const relationship = asStringMap(rawRelationship);
    for (const side of ['source', 'target'] as const) {
      const endpoint = asStringMap(relationship?.[side]);
      if (!endpoint || !Array.isArray(endpoint.joinOn) || endpoint.joinOn.length) continue;
      const rawKeys = typeof endpoint.keys === 'string' ? [endpoint.keys] : endpoint.keys;
      if (!Array.isArray(rawKeys) || !rawKeys.length || !rawKeys.every((key) => typeof key === 'string' && key.trim())) continue;
      endpoint.joinOn = rawKeys.map((key: string) => key.trim());
      changed = true;
    }
  }
  return changed ? yaml.dump(root) : content;
}

export type BindingContentMetadata = {
  bindingKey: string;
  boundOntology: string;
  boundOntologyVersion: string;
  description: string;
};

export type BindingValidationIssue = {
  code: string;
  level: 'error' | 'warning';
  path: string;
  message: string;
};

export type BindingValidationResult = {
  errors: BindingValidationIssue[];
  warnings: BindingValidationIssue[];
};

export type BindingContentParseResult = {
  metadata: BindingContentMetadata;
  hasBindings: boolean;
  structural: BindingValidationIssue[];
  issues: string[];
  errorCount: number;
};

const MAP_SECTIONS = ['datasources', 'classBindings', 'relationshipBindings'] as const;

function asStringMap(value: unknown): StringMap | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as StringMap;
}

function readString(value: unknown): string {
  if (typeof value === 'number') {
    return String(value);
  }
  return typeof value === 'string' ? value.trim() : '';
}

const EMPTY_METADATA: BindingContentMetadata = {
  bindingKey: '',
  boundOntology: '',
  boundOntologyVersion: '',
  description: '',
};

/**
 * Parses and validates a data-binding YAML against its target ontology for
 * persistence.
 *
 * Structure and the 23 binding rules run through @ontology/aol-validator
 * (`parseBindingContent` + `validatePairContent` / `validateContent`); this
 * function keeps only the api side of the contract: the 1 MiB content limit,
 * the required-metadata / boundOntology / map-section persistence policy, and
 * the flattened issue wordings REST exposes.
 */
export function parseAndValidateBindingContent(
  content: string,
  ontologyKey: string,
  ontologyContent?: string,
): BindingContentParseResult {
  const errors: string[] = [];
  const structural: BindingValidationIssue[] = [];
  if (Buffer.byteLength(content, 'utf8') > BINDING_CONTENT_MAX_BYTES) {
    pushSchemaError(errors, structural, 'Binding content exceeds the 1 MiB limit.');
    return { metadata: EMPTY_METADATA, hasBindings: false, structural, issues: errors, errorCount: errors.length };
  }

  let doc: BindingDocument;
  try {
    doc = parseBindingContent(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === ROOT_GUARD_MESSAGE) {
      // T13 ③: the package root guard replaced the old V8 `Cannot use 'in'
      // operator` crash for scalar and array roots alike.
      pushSchemaError(errors, structural, ROOT_NOT_OBJECT_ISSUE);
    } else {
      pushSchemaError(errors, structural, bindingYamlSyntaxIssue(message));
    }
    return { metadata: EMPTY_METADATA, hasBindings: false, structural, issues: errors, errorCount: errors.length };
  }

  // The package root guard (T13 ③) makes `rawData` an object here: scalar
  // and array roots threw in `parseBindingContent` above, and the engine
  // normalizes empty/null documents to `{}`.
  const root = doc.rawData;

  const metadata: BindingContentMetadata = {
    bindingKey: readString(root.binding),
    boundOntology: readString(root.boundOntology),
    boundOntologyVersion: readString(root.boundOntologyVersion),
    description: readString(root.description),
  };

  // API persistence policy, legacy order — matching root `required` SCHEMA
  // findings are deduped against these strings (flattenFinding).
  const hasBindings = rootHasBindings(root);
  if (!metadata.bindingKey) {
    pushSchemaError(errors, structural, 'binding is required.');
  }
  if (!metadata.boundOntology) {
    pushSchemaError(errors, structural, 'boundOntology is required.');
  } else if (metadata.boundOntology !== ontologyKey) {
    pushSchemaError(
      errors,
      structural,
      `boundOntology “${metadata.boundOntology}” does not match ontology “${ontologyKey}”.`,
    );
    // Skip the validator: in pair mode B1/B27 would restate the same
    // mismatch in engine wordings (ledger T12 pre-ruling).
    return { metadata, hasBindings, structural, issues: errors, errorCount: errors.length };
  }

  for (const section of MAP_SECTIONS) {
    if (root[section] != null && !asStringMap(root[section])) {
      pushSchemaError(errors, structural, `${section} must be an object.`);
    }
  }

  // Binding-side findings only (M11: ontology-side findings never surface
  // through this endpoint). Pair mode gates binding semantics when EITHER
  // side carries any error-level findings (schema / PARSE / semantic),
  // mirroring Python `validate_pair`; a
  // schema-valid binding paired with an invalid ontology then yields zero
  // findings and the binding content passes — a direct consequence of that
  // semantic; the pair-gate warning below makes the skip visible for stored
  // legacy content that only the new engine rejects. Single-content mode
  // passes `ontologyDoc: null`, so cross-document rules (B1/B2/…) produce nothing
  // and no filesystem discovery happens (M8).
  const report =
    ontologyContent !== undefined
      ? validatePairContent(ontologyContent, content)
      : validateContent(content, { type: 'binding', filePath: '<binding>' });
  const findings =
    ontologyContent !== undefined ? report.fileReports[1].findings : report.fileReports[0].findings;

  const warnings: string[] = [];
  for (const finding of findings) {
    const text = flattenFinding(finding, errors);
    if (text === null) {
      continue;
    }
    (finding.severity === Severity.ERROR ? errors : warnings).push(text);
    structural.push({
      code: finding.ruleId,
      level: finding.severity === Severity.ERROR ? 'error' : 'warning',
      path: finding.location?.key ?? '',
      message: text,
    });
  }

  // T13 ④: pair-gate visibility. Binding semantics only run when the
  // ontology side is error-free; for stored legacy content that the new
  // engine rejects, the skipped cross-document checks must stay visible.
  // The warning never raises `errorCount`, so creation remains allowed.
  if (ontologyContent !== undefined && report.fileReports[0].errors.length > 0) {
    const message = `Ontology "${ontologyKey}" failed validation; cross-document binding checks were skipped.`;
    warnings.push(message);
    structural.push({ code: 'BINDING_SCHEMA', level: 'warning', path: '', message });
  }

  return {
    metadata,
    hasBindings,
    structural,
    issues: [...errors, ...warnings],
    errorCount: errors.length,
  };
}

function rootHasBindings(root: StringMap): boolean {
  const classes = asStringMap(root.classBindings);
  const relationships = asStringMap(root.relationshipBindings);
  return Object.keys(classes ?? {}).length > 0 || Object.keys(relationships ?? {}).length > 0;
}

function pushSchemaError(
  errors: string[],
  structural: BindingValidationIssue[],
  message: string,
): void {
  errors.push(message);
  structural.push({ code: 'BINDING_SCHEMA', level: 'error', path: '', message });
}
