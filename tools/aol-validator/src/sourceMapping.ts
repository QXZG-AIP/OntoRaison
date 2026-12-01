/**
 * Source location tracking for YAML documents.
 *
 * TypeScript port of $PY/src/aol_validator/source_mapping.py. The Python
 * original walks a ruamel.yaml round-trip tree and reads each collection's
 * `.lc` (line/column of the collection's *first token*); here we walk the
 * `yaml` package AST and convert `node.range[0]` offsets through a
 * precomputed line-start table. Both record a child path at the position of
 * the *enclosing* collection's first token (not the child's own key), which
 * locate() results on the shared fixtures confirm to be identical.
 */

import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { SourceLocation } from './model.js';

/**
 * Maps a dotted path like `['classes','Person','properties','name','type']`
 * to a SourceLocation.
 */
export class LineInfoMap {
  private readonly filePath: string;
  private readonly map = new Map<string, SourceLocation>();
  private readonly exact = new Map<string, { line: number; column: number }>();

  constructor(filePath: string, readonly tracksExact = false) {
    this.filePath = filePath;
  }

  add(path: readonly string[], line: number, column: number, key = ''): void {
    this.map.set(JSON.stringify(path), {
      filePath: this.filePath,
      line,
      column,
      endLine: -1,
      key,
    });
  }

  addExact(path: readonly string[], line: number, column: number): void {
    if (line > 0) this.exact.set(JSON.stringify(path), { line, column: column + 1 });
  }

  locateExact(path: readonly string[]): { line: number; column: number } | undefined {
    return this.exact.get(JSON.stringify(path));
  }

  /**
   * Get the source location for a given path.
   *
   * Falls back to parent paths if the exact path is not found.
   */
  locate(...path: string[]): SourceLocation | undefined {
    for (let n = path.length; n > 0; n--) {
      const loc = this.map.get(JSON.stringify(path.slice(0, n)));
      if (loc !== undefined) return loc;
    }
    return undefined;
  }
}

/** Precompute the offset of each line start (index 0 → line 1). */
function computeLineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 0x0a /* \n */) starts.push(i + 1);
  }
  return starts;
}

/**
 * Convert a character offset into a 1-indexed line and 0-indexed column
 * (SourceLocation contract; -1 means unknown).
 */
function offsetToPosition(
  offset: number | undefined,
  lineStarts: number[],
): { line: number; column: number } {
  if (offset === undefined || offset < 0) return { line: -1, column: -1 };
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - lineStarts[lo]! };
}

export class InvalidYamlError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly position: { line: number; column: number } | undefined,
  ) {
    super(`Invalid YAML: ${message}`);
  }
}

/**
 * Recursively walk a `yaml` AST node tree and record line numbers.
 * Mirrors `_walk_yaml_node`: for every child of a mapping/sequence, record
 * the child path at the position of the *collection's* first token
 * (ruamel `.lc.line + 1` / `.lc.col` ⇔ `range[0]` converted here), then
 * recurse into the child value. Scalars record nothing.
 */
function walkNode(
  node: unknown,
  currentPath: string[],
  lineMap: LineInfoMap,
  lineStarts: number[],
): void {
  if (isMap(node)) {
    const { line, column } = offsetToPosition(node.range?.[0], lineStarts);
    for (const pair of node.items) {
      const keyStr = String(isScalar(pair.key) ? pair.key.value : pair.key);
      const childPath = [...currentPath, keyStr];
      if (line !== -1) lineMap.add(childPath, line, column, keyStr);
      if (lineMap.tracksExact && isScalar(pair.key)) {
        const exact = offsetToPosition(pair.key.range?.[0], lineStarts);
        lineMap.addExact(childPath, exact.line, exact.column);
      }
      walkNode(pair.value, childPath, lineMap, lineStarts);
    }
  } else if (isSeq(node)) {
    const { line, column } = offsetToPosition(node.range?.[0], lineStarts);
    node.items.forEach((item, idx) => {
      const idxStr = String(idx);
      const childPath = [...currentPath, idxStr];
      if (line !== -1) lineMap.add(childPath, line, column, idxStr);
      if (lineMap.tracksExact && (isScalar(item) || isMap(item) || isSeq(item))) {
        const exact = offsetToPosition(item.range?.[0], lineStarts);
        lineMap.addExact(childPath, exact.line, exact.column);
      }
      walkNode(item, childPath, lineMap, lineStarts);
    });
  }
  // Scalars (and the Python-only plain dict/list branches, unreachable for a
  // parsed `yaml` AST) record nothing.
}

/**
 * Parse YAML content and build a line-info map from its structure.
 *
 * Mirrors `build_line_map_from_yaml`. Malformed YAML (scanner/parser errors)
 * and duplicate keys throw `Invalid YAML: ...`, matching the Python behavior
 * where ruamel raises ScannerError / DuplicateKeyError (the PyYAML fallback
 * only runs on ImportError, i.e. when ruamel is absent).
 * Empty content or a `null` root normalizes to `raw = {}`.
 *
 * Returns `{ raw, lineMap }` where `raw` is the plain object tree
 * (Python `_to_plain`, here `doc.toJS()`).
 */
export function buildLineMap(
  content: string,
  filePath: string,
  trackExact = false,
): { raw: Record<string, unknown>; lineMap: LineInfoMap } {
  const doc = parseDocument(content);
  const lineStarts = computeLineStarts(content);
  if (doc.errors.length > 0) {
    const error = doc.errors[0]!;
    const { line, column } = offsetToPosition(error.pos[0], lineStarts);
    throw new InvalidYamlError(error.message, error.code, line > 0 ? { line, column: column + 1 } : undefined);
  }
  const lineMap = new LineInfoMap(filePath, trackExact);
  const root = doc.contents;

  if (root === null || root === undefined) {
    return { raw: {}, lineMap };
  }

  walkNode(root, [], lineMap, lineStarts);

  const plain = doc.toJS() as Record<string, unknown> | null;
  return { raw: plain ?? {}, lineMap };
}
