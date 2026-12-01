import { describe, expect, it } from 'vitest';
import { checkReadonlySql, stripSqlComments, stripSqlCommentsAndStrings } from '../src/sqlReadonly.js';

const LEAD_KEYWORDS_REASON =
  'only SELECT, WITH, SHOW, DESCRIBE, EXPLAIN or PRAGMA statements are allowed';

function allows(sql: string): void {
  expect(checkReadonlySql(sql)).toEqual({ ok: true });
}

function rejects(sql: string, reason: string): void {
  expect(checkReadonlySql(sql)).toEqual({ ok: false, reason });
}

describe('checkReadonlySql', () => {
  it('allows a plain SELECT', () => {
    allows('SELECT 1');
  });

  it('is case insensitive for the leading keyword', () => {
    allows('select 1');
    allows('SeLeCt 1');
  });

  it('allows WITH queries', () => {
    allows('WITH x AS (SELECT 1) SELECT * FROM x');
  });

  it('allows SHOW, DESCRIBE and EXPLAIN', () => {
    allows('SHOW TABLES');
    allows('DESCRIBE t');
    allows('EXPLAIN SELECT 1');
  });

  it('allows a single trailing semicolon', () => {
    allows('SELECT 1;');
    allows('SELECT 1 ;  ');
  });

  it('ignores write keywords inside string literals', () => {
    allows("SELECT '-- DROP TABLE t'");
    allows("SELECT a FROM t WHERE b = 'it''s'");
  });

  it('ignores write keywords inside comments', () => {
    allows('SELECT /* INSERT */ 1');
    allows('SELECT 1 -- DELETE FROM t');
  });

  it('rejects DELETE', () => {
    rejects('DELETE FROM t', 'DELETE is not allowed in a read-only query');
  });

  it('rejects INSERT', () => {
    rejects('INSERT INTO t VALUES (1)', 'INSERT is not allowed in a read-only query');
  });

  it('rejects UPDATE', () => {
    rejects('UPDATE t SET a = 1', 'UPDATE is not allowed in a read-only query');
  });

  it('rejects DROP', () => {
    rejects('DROP TABLE t', 'DROP is not allowed in a read-only query');
  });

  it('rejects multiple statements', () => {
    rejects('SELECT 1; DROP TABLE t', 'multiple statements are not allowed');
    rejects('SELECT 1; SELECT 2;', 'multiple statements are not allowed');
  });

  it('rejects a write keyword behind EXPLAIN', () => {
    rejects(
      'EXPLAIN INSERT INTO t SELECT 1',
      'INSERT is not allowed in a read-only query',
    );
  });

  it('rejects empty and comment-only input', () => {
    rejects('', 'empty statement');
    rejects('   ', 'empty statement');
    rejects('-- only a comment', 'empty statement');
  });

  it('rejects a leading keyword outside the whitelist', () => {
    rejects('CALL foo()', LEAD_KEYWORDS_REASON);
  });
});

describe('stripSqlCommentsAndStrings', () => {
  it('preserves the length of the input', () => {
    const sql = 'SELECT 1 -- x';
    const stripped = stripSqlCommentsAndStrings(sql);
    expect(stripped).toHaveLength(sql.length);
    expect(stripped.slice(9)).toBe('    ');
    expect(stripped.slice(0, 8)).toBe('SELECT 1');
  });

  it('replaces string literals with spaces', () => {
    const stripped = stripSqlCommentsAndStrings("SELECT 'ab'");
    expect(stripped).toHaveLength(11);
    expect(stripped.slice(7, 11)).toBe('    ');
  });

  it('handles block comments and escaped quotes', () => {
    const block = stripSqlCommentsAndStrings('SELECT /* INSERT */ 1');
    expect(block).toHaveLength('SELECT /* INSERT */ 1'.length);
    expect(block).toContain('SELECT');
    expect(block).not.toContain('INSERT');

    expect(stripSqlCommentsAndStrings("SELECT 'it''s'")).not.toContain('it');
  });
});

describe('stripSqlComments', () => {
  it('blanks line and block comments but keeps string literals', () => {
    expect(stripSqlComments('SELECT 1 -- note')).toBe('SELECT 1        ');
    expect(stripSqlComments('SELECT 1 /* note */')).toBe('SELECT 1           ');
    expect(stripSqlComments("SELECT '-- keep me' AS x")).toBe(
      "SELECT '-- keep me' AS x",
    );
  });

  it('preserves length so callers can rely on offsets', () => {
    const sql = "SELECT 'a--b' /* c */ X";
    expect(stripSqlComments(sql)).toHaveLength(sql.length);
  });

  it('treats an escaped quote as part of the literal', () => {
    expect(stripSqlComments("SELECT 'it''s -- not a comment'")).toBe(
      "SELECT 'it''s -- not a comment'",
    );
  });
});
