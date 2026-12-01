/**
 * Shared api-side mapping layer: flattens `@ontology/aol-validator` findings
 * and parse failures into the legacy REST issue wordings.
 *
 * T13 hardening ⑥: these helpers were verbatim twins in ontology/validate.ts
 * and binding/validate.ts. Behavior is pinned by aolValidation.spec.ts plus
 * both endpoint specs; apart from the T13 rulings (①②③⑤) every wording
 * matches the pre-engine-switch contract byte-for-byte.
 */
import type { Finding } from '@ontology/aol-validator';

/** Prefix the validator engine wraps around YAML parser failures. */
export const INVALID_YAML_PREFIX = 'Invalid YAML: ';

/** Prefix of the in-memory validate pipeline's PARSE finding messages. */
export const PARSE_PREFIX = 'Failed to parse content: ';

/**
 * Deterministic message thrown by the package root guards (T13 ③). api
 * callers map it to the legacy envelope wording instead of treating it as a
 * YAML syntax failure.
 */
export const ROOT_GUARD_MESSAGE = 'Document root must be an object';

/** Legacy api envelope wording for any non-object document root. */
export const ROOT_NOT_OBJECT_ISSUE = 'The YAML root must be an object.';

/** Hard cap for engine text echoed into issues (T13 ①⑤). */
export const ENGINE_EXCERPT_MAX_CHARS = 200;

/**
 * Collapse a (possibly multi-line) engine excerpt to one bounded line. The
 * `yaml` package appends the full source snippet after its summary line on
 * line 1; echoing the tail would put raw document bytes into REST issues.
 */
export function boundedEngineExcerpt(message: string): string {
  const firstLine = message.split('\n', 1)[0].trim();
  return firstLine.slice(0, ENGINE_EXCERPT_MAX_CHARS);
}

/**
 * Ontology-side legacy wording for a YAML/parse failure. Only messages the
 * engine wraps with `Invalid YAML: ` are genuine parse failures whose
 * embedded `at line N` is trustworthy; everything else (root guards,
 * TypeErrors) keeps the plain envelope with a bounded single-line echo, so
 * an unrelated `line N` fragment can no longer fake a syntax-error line
 * number (T13 ①).
 */
export function yamlSyntaxIssue(message: string): string {
  if (message.startsWith(INVALID_YAML_PREFIX)) {
    const lineMatch = /line (\d+)/.exec(message);
    if (lineMatch) {
      return `YAML syntax error on line ${lineMatch[1]}.`;
    }
  }
  return `YAML syntax error: ${boundedEngineExcerpt(message)}`;
}

/**
 * Binding-side legacy wording: `YAML syntax error: <message>` without the
 * ontology side's `on line N` rewriting (ledger T12). The engine's
 * `Invalid YAML: ` wrapper is stripped so `<message>` stays the parser text,
 * matching the old js-yaml pass-through; multi-line engine excerpts collapse
 * to one bounded line via the same helper as the ontology fallback (T13 ⑤).
 */
export function bindingYamlSyntaxIssue(message: string): string {
  const underlying = message.startsWith(INVALID_YAML_PREFIX)
    ? message.slice(INVALID_YAML_PREFIX.length)
    : message;
  return `YAML syntax error: ${boundedEngineExcerpt(underlying)}`;
}

/**
 * Root-level SCHEMA `required` violation → the missing property name, else
 * null. Gate mirrors the dedup rule: `context.validator === 'required'` plus
 * the ajv params repr naming `missingProperty` (validator_value).
 */
export function requiredRootProperty(finding: Finding): string | null {
  if (finding.context?.validator !== 'required') {
    return null;
  }
  const repr = finding.context.validator_value;
  if (typeof repr !== 'string' || !repr.includes('missingProperty')) {
    return null;
  }
  const match = /required property '([^']+)'/.exec(finding.message);
  return match ? match[1] : null;
}

/**
 * Flatten one engine finding into the api issue wording (M10). Returns null
 * when the finding is deduped away by the metadata policy checks in the
 * callers. SCHEMA findings carry `line: -1`, so the `(line N)` suffix only
 * ever attaches to located semantic rules. PARSE findings are defensive:
 * both callers parse the content before running the engine, so the engine
 * cannot report one here.
 */
export function flattenFinding(finding: Finding, errorIssues: string[]): string | null {
  let text: string;
  if (finding.ruleId === 'PARSE' && finding.message.startsWith(PARSE_PREFIX)) {
    text = yamlSyntaxIssue(finding.message.slice(PARSE_PREFIX.length));
  } else if (finding.ruleId === 'SCHEMA' && finding.location?.key === '(root)') {
    if (finding.message === 'must be object') {
      // T13 ②: a non-object root carries the legacy envelope wording
      // (removes the last parity-table residual on the root branch).
      text = ROOT_NOT_OBJECT_ISSUE;
    } else {
      const missing = requiredRootProperty(finding);
      if (missing === null) {
        // Other root-level schema violations stay verbatim.
        text = finding.message;
      } else {
        const legacy = `${missing} is required.`;
        // Dedup: the api persistence policies already emit the legacy
        // wording for their required keys (ledger T5→11 ruling), so drop
        // the duplicate engine finding.
        if (errorIssues.includes(legacy)) {
          return null;
        }
        text = legacy;
      }
    }
  } else if (finding.ruleId === 'SCHEMA') {
    // `key` is ajv instancePath over user-controlled property names; bound it
    // like every other engine echo so a pathological document cannot put
    // MB-sized key segments into the response (T13 ④).
    text = `${boundedEngineExcerpt(finding.location?.key ?? '')}: ${finding.message}`;
  } else {
    text = finding.message;
  }
  const line = finding.location?.line ?? -1;
  if (line > 0) {
    text += ` (line ${line})`;
  }
  return text;
}
