/**
 * Read-only SQL guard shared by the platform API and the aol-db CLI.
 *
 * Port of `ontology-specification/tools/aol-db/src/aol_db/query.py`:
 * comments and string literals are blanked out with equal-length spaces so
 * token positions survive, then the remaining code is checked for write
 * keywords and a leading-keyword whitelist. The scan is deliberately
 * syntax-level: it blocks writes, not data exfiltration (see the design's
 * known limitations).
 */

export const SQL_WRITE_KEYWORDS: readonly string[] = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'TRUNCATE',
  'REPLACE',
  'MERGE',
  'GRANT',
  'REVOKE',
];

export const SQL_READONLY_LEAD_KEYWORDS: readonly string[] = [
  'SELECT',
  'WITH',
  'SHOW',
  'DESCRIBE',
  'DESC',
  'EXPLAIN',
  'PRAGMA',
];

const LEAD_KEYWORDS_REASON =
  'only SELECT, WITH, SHOW, DESCRIBE, EXPLAIN or PRAGMA statements are allowed';

const WRITE_KEYWORD_RE = new RegExp(`\\b(${SQL_WRITE_KEYWORDS.join('|')})\\b`, 'i');

export type ReadonlyVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Blanks `--` line comments and `/* *\/` block comments. `'...'` literals are
 * scanned so a `--` inside a string is not mistaken for a comment; depending on
 * `blankStrings` their contents are either preserved or replaced with spaces.
 * The input length and every newline are preserved. Unterminated constructs run
 * to the end of the input.
 */
function blankSql(sql: string, blankStrings: boolean): string {
  const chars = sql.split('');
  let index = 0;

  while (index < sql.length) {
    const char = sql[index];

    if (char === '-' && sql[index + 1] === '-') {
      while (index < sql.length && sql[index] !== '\n') {
        chars[index] = ' ';
        index += 1;
      }
      continue;
    }

    if (char === '/' && sql[index + 1] === '*') {
      chars[index] = ' ';
      chars[index + 1] = ' ';
      index += 2;
      while (index < sql.length) {
        if (sql[index] === '*' && sql[index + 1] === '/') {
          chars[index] = ' ';
          chars[index + 1] = ' ';
          index += 2;
          break;
        }
        chars[index] = ' ';
        index += 1;
      }
      continue;
    }

    if (char === "'") {
      const start = index;
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'") {
          if (sql[index + 1] === "'") {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        index += 1;
      }
      if (blankStrings) {
        for (let offset = start; offset < index; offset += 1) {
          chars[offset] = ' ';
        }
      }
      continue;
    }

    index += 1;
  }

  return chars.join('');
}

/**
 * Replaces `--` line comments, `/* *\/` block comments and `'...'` literals
 * (`''` escapes a quote) with spaces, preserving the input length and every
 * newline. Unterminated constructs run to the end of the input.
 */
export function stripSqlCommentsAndStrings(sql: string): string {
  return blankSql(sql, true);
}

/**
 * Removes comments while leaving string literals intact. Used by the row-cap
 * wrapper: a trailing `--` comment would otherwise swallow the closing paren,
 * and comment-blanking keeps the guard and the executed SQL consistent.
 */
export function stripSqlComments(sql: string): string {
  return blankSql(sql, false);
}

export function checkReadonlySql(sql: string): ReadonlyVerdict {
  const stripped = stripSqlCommentsAndStrings(sql).trim();
  if (stripped === '') {
    return { ok: false, reason: 'empty statement' };
  }

  const withoutTrailingSemicolon = stripped.replace(/;\s*$/, '').trimEnd();
  if (withoutTrailingSemicolon.includes(';')) {
    return { ok: false, reason: 'multiple statements are not allowed' };
  }

  const writeKeyword = WRITE_KEYWORD_RE.exec(withoutTrailingSemicolon);
  if (writeKeyword) {
    return {
      ok: false,
      reason: `${writeKeyword[1].toUpperCase()} is not allowed in a read-only query`,
    };
  }

  const lead = /^([A-Za-z]+)/.exec(withoutTrailingSemicolon)?.[1] ?? '';
  if (!SQL_READONLY_LEAD_KEYWORDS.includes(lead.toUpperCase())) {
    return { ok: false, reason: LEAD_KEYWORDS_REASON };
  }

  return { ok: true };
}
