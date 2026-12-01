import yaml from 'js-yaml';
import {
  parseAolContent,
  Severity,
  validateContent,
  type AolDocument,
} from '@ontology/aol-validator';
import {
  ROOT_GUARD_MESSAGE,
  ROOT_NOT_OBJECT_ISSUE,
  flattenFinding,
  yamlSyntaxIssue,
} from '../aolValidation.js';

export const ONTOLOGY_CONTENT_MAX_BYTES: number = 2 * 1024 * 1024;

export type OntologyContentMetadata = {
  ontologyKey: string;
  version: string;
  displayName: string;
  description: string;
};

export type OntologyContentStats = {
  classCount: number;
  relationshipCount: number;
};

export type OntologyContentParseResult = {
  metadata: OntologyContentMetadata;
  stats: OntologyContentStats;
  classNames: string[];
  /** Error wordings first, then warnings — `issues[0]` is the first error. */
  issues: string[];
  /** Number of error-level entries in `issues` (U6 gate; warnings excluded). */
  errorCount: number;
};

function utf8ByteLength(source: string): number {
  return Buffer.byteLength(source, 'utf8');
}

/** AOL `$defs/moduleName` grammar (schema-enforced for the `ontology:` key). */
const ONTOLOGY_MODULE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const ONTOLOGY_MODULE_NAME_FALLBACK = 'new-ontology';

/**
 * Derive a schema-valid `ontology:` module name from any display-name-like
 * seed (controller ruling A). Runs the usual `slugifyOntologyValue` +
 * dash→dot pipeline, then constrains the result to the AOL module grammar:
 * lowercase ASCII only (non-ASCII runs collapse to '-'), leading/trailing
 * '-' trimmed, an `o-` prefix added when the head character would break
 * `^[A-Za-z_]`, and a final 'new-ontology' fallback when nothing survives.
 * DB `slug`/`displayName` keep their Unicode behaviour untouched.
 */
export function deriveOntologyModuleName(displayName: string): string {
  const dotted = slugifyOntologyValue(displayName, ONTOLOGY_MODULE_NAME_FALLBACK).replace(/-/g, '.');
  const ascii = dotted
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const guarded = /^[a-z_]/.test(ascii) ? ascii : ascii ? `o-${ascii}` : '';
  return ONTOLOGY_MODULE_NAME_PATTERN.test(guarded) ? guarded : ONTOLOGY_MODULE_NAME_FALLBACK;
}

/**
 * Parses and validates AOL YAML content for persistence.
 *
 * Structure and the 42 semantic rules run through @ontology/aol-validator
 * (`parseAolContent` + `validateContent`); this function keeps only the api
 * side of the contract: the 2 MiB content limit, the required-metadata
 * persistence policy, and the flattened issue wordings REST exposes.
 */
export function parseAndValidateOntologyContent(content: string): OntologyContentParseResult {
  const errors: string[] = [];
  if (utf8ByteLength(content) > ONTOLOGY_CONTENT_MAX_BYTES) {
    errors.push('Ontology content exceeds the 2 MiB limit.');
  }

  let doc: AolDocument;
  try {
    doc = parseAolContent(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // T13 ③: the package root guard is a deterministic TypeError, not a YAML
    // syntax failure — it carries the legacy non-object-root wording.
    errors.push(
      message === ROOT_GUARD_MESSAGE ? ROOT_NOT_OBJECT_ISSUE : yamlSyntaxIssue(message),
    );
    // Everything collected so far (limit + syntax wording) is error level.
    return {
      metadata: { ontologyKey: '', version: '', displayName: '', description: '' },
      stats: { classCount: 0, relationshipCount: 0 },
      classNames: [],
      issues: errors,
      errorCount: errors.length,
    };
  }

  const metadata: OntologyContentMetadata = {
    ontologyKey: doc.ontology,
    version: doc.version ?? '',
    displayName: doc.displayName ?? '',
    description: doc.description ?? '',
  };

  // API persistence policy, legacy order — the engine's root `required
  // ontology` SCHEMA finding is deduped against these (flattenFinding).
  if (!metadata.ontologyKey) {
    errors.push('ontology is required.');
  }
  if (!metadata.version) {
    errors.push('version is required.');
  }
  if (!metadata.displayName) {
    errors.push('displayName is required.');
  }

  const report = validateContent(content);
  const warnings: string[] = [];
  for (const finding of report.allFindings) {
    const text = flattenFinding(finding, errors);
    if (text === null) {
      continue;
    }
    (finding.severity === Severity.ERROR ? errors : warnings).push(text);
  }

  return {
    metadata,
    // v0.8.0 single-endpoint semantics: one relationship counts as 1; the
    // old pairs/array cross-product counting is gone with the engine switch.
    stats: {
      classCount: Object.keys(doc.classes).length,
      relationshipCount: Object.keys(doc.relationships).length,
    },
    classNames: Object.keys(doc.classes),
    issues: [...errors, ...warnings],
    errorCount: errors.length,
  };
}

export function slugifyOntologyValue(value: string, fallback = 'ontology'): string {
  const slug = value
    .trim()
    .toLowerCase()
    .normalize('NFKC')
    // Keep unicode letters/numbers so Chinese display names produce distinct keys.
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return slug || fallback;
}

export function createEmptyOntologyYaml(displayName = 'New Ontology'): string {
  const trimmed = displayName.trim() || 'New Ontology';
  const key = deriveOntologyModuleName(trimmed);
  // Dump via js-yaml so scalars like "true" / "123" / "a: b" stay quoted strings.
  return yaml.dump(
    {
      ontology: key,
      version: '1.0.0',
      displayName: trimmed,
      description: '',
      classes: {},
      relationships: {},
    },
    { lineWidth: -1, noRefs: true },
  );
}
