/**
 * CLI integration tests.
 *
 * Verbatim TypeScript port of $PY/tests/test_cli.py (10 cases:
 * TestCollectFiles ×2 + TestCLI ×8). CliRunner.invoke(main, argv) becomes
 * `runCli(argv, io)` with in-memory capture (CliRunner merges stdout+stderr
 * into `result.output`; here none of the translated cases write to stderr on
 * the asserted path, so stdout captures cover the same substrings, and
 * stderr assertions are made explicitly). tmp_path → mkdtempSync.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { collectFiles, runCli, type CliIo } from '../src/cli.js';
import { fixturesDir } from './helpers.js';

/** In-memory CliIo: each io.stdout/io.stderr call appends one chunk. */
function captureIo(): { io: CliIo; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { stdout: (s: string) => out.push(s), stderr: (s: string) => err.push(s) }, out, err };
}

describe('collectFiles (TestCollectFiles)', () => {
  const tmpDirs: string[] = [];
  function mkTmp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'aol-cli-'));
    tmpDirs.push(dir);
    return dir;
  }
  afterEach(() => {
    while (tmpDirs.length > 0) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  });

  it('collects AOL files in a non-recursive directory scan and skips unrelated files', () => {
    // test_collect_files_directory_non_recursive
    const dir = mkTmp();
    writeFileSync(join(dir, 'org.aol.yaml'), 'a: 1\n');
    writeFileSync(join(dir, 'erp.aol.binding.yaml'), 'a: 1\n');
    writeFileSync(join(dir, 'notes.txt'), 'not an aol file\n');

    const files = collectFiles(dir, false);

    expect(files.map((f) => basename(f)).sort()).toEqual([
      'erp.aol.binding.yaml',
      'org.aol.yaml',
    ]);
  });

  it('collects AOL files in nested subdirectories recursively', () => {
    // test_collect_files_directory_recursive
    const dir = mkTmp();
    const nested = join(dir, 'a');
    mkdirSync(nested);
    writeFileSync(join(nested, 'org.aol.yaml'), 'a: 1\n');
    const deep = join(dir, 'b', 'sub');
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(deep, 'erp.aol.binding.yaml'), 'a: 1\n');

    const files = collectFiles(dir, true);

    expect(files.map((f) => basename(f)).sort()).toEqual([
      'erp.aol.binding.yaml',
      'org.aol.yaml',
    ]);
  });
});

describe('collectFiles pathlib dot/symlink semantics (python3 probe)', () => {
  // Recorded probe conclusions (Python 3.11.4, /tmp layout below):
  //   * `*` and `**` match dot-prefixed FILES ('.hidden.aol.yaml' matched).
  //   * `**` descends into dot-prefixed DIRECTORIES ('.dotdir/inner.aol.yaml'
  //     matched) and matches files directly in the start dir (`**` = zero or
  //     more directories).
  //   * `**` does NOT recurse into symlinked directories ('symdir/*' entries
  //     absent from the match list), but a symlinked FILE is matched and
  //     `is_file()` follows it — realpath dedup then keeps the first path in
  //     sorted order ('link.aol.yaml' < 'org.aol.yaml').
  const tmpDirs: string[] = [];
  function mkTmp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'aol-cli-dot-'));
    tmpDirs.push(dir);
    return dir;
  }
  afterEach(() => {
    while (tmpDirs.length > 0) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  });

  it('matches dot-prefixed files non-recursively, without descending into dot dirs', () => {
    const dir = mkTmp();
    writeFileSync(join(dir, 'org.aol.yaml'), 'a: 1\n');
    writeFileSync(join(dir, '.hidden.aol.yaml'), 'a: 1\n');
    const dotdir = join(dir, '.dotdir');
    mkdirSync(dotdir);
    writeFileSync(join(dotdir, 'inner.aol.yaml'), 'a: 1\n');

    expect(collectFiles(dir, false).map((f) => basename(f)).sort()).toEqual([
      '.hidden.aol.yaml',
      'org.aol.yaml',
    ]);
  });

  it('descends into dot-prefixed directories when recursive', () => {
    const dir = mkTmp();
    writeFileSync(join(dir, 'org.aol.yaml'), 'a: 1\n');
    writeFileSync(join(dir, '.hidden.aol.yaml'), 'a: 1\n');
    const dotdir = join(dir, '.dotdir');
    mkdirSync(dotdir);
    writeFileSync(join(dotdir, 'inner.aol.yaml'), 'a: 1\n');

    expect(collectFiles(dir, true).map((f) => basename(f)).sort()).toEqual([
      '.hidden.aol.yaml',
      'inner.aol.yaml',
      'org.aol.yaml',
    ]);
  });

  it('deduplicates a symlinked file by realpath, keeping the sorted-first path', () => {
    const dir = mkTmp();
    writeFileSync(join(dir, 'org.aol.yaml'), 'a: 1\n');
    symlinkSync(join(dir, 'org.aol.yaml'), join(dir, 'link.aol.yaml'));

    // Python: sorted() puts 'link.aol.yaml' before 'org.aol.yaml'; resolve()
    // is identical for both, so the link survives and the real file is dropped.
    expect(collectFiles(dir, false).map((f) => basename(f))).toEqual(['link.aol.yaml']);
  });

  it('does not recurse into symlinked directories', () => {
    const dir = mkTmp();
    const sub = join(dir, 'sub');
    mkdirSync(sub);
    writeFileSync(join(sub, 'x.aol.yaml'), 'a: 1\n');
    symlinkSync(sub, join(dir, 'symdir'), 'dir');

    expect(collectFiles(dir, true).map((f) => basename(f))).toEqual(['x.aol.yaml']);
  });
});

describe('runCli (TestCLI)', () => {
  it('validates a valid file with exit code 0 and no errors', () => {
    // test_validate_valid_file
    const { io, out } = captureIo();
    const code = runCli([join(fixturesDir, 'valid_basic.yaml')], io);
    expect(code).toBe(0);
    expect(out.join('')).toContain('0 error(s)');
  });

  it('validates an invalid file with exit code 1', () => {
    // test_validate_invalid_file
    const { io } = captureIo();
    const code = runCli([join(fixturesDir, 'invalid_min_gt_max.yaml')], io);
    expect(code).toBe(1);
  });

  it('emits valid JSON with the expected structure for --output json', () => {
    // test_json_output
    const { io, out } = captureIo();
    const code = runCli([join(fixturesDir, 'valid_basic.yaml'), '--output', 'json'], io);
    expect(code).toBe(0);
    const data = JSON.parse(out.join(''));
    expect('files' in data).toBe(true);
    expect('summary' in data).toBe(true);
    expect(data.summary.total_errors).toBe(0);
  });

  it('prints the version for --version', () => {
    // test_version
    const { io, out } = captureIo();
    const code = runCli(['--version'], io);
    expect(code).toBe(0);
    expect(out.join('')).toContain('v0.1.0');
  });

  it('exits 2 for a non-existent PATH', () => {
    // test_nonexistent_file
    const { io, err } = captureIo();
    const code = runCli(['nonexistent_file.yaml'], io);
    expect(code).toBe(2);
    expect(err.join('')).toContain("does not exist");
  });

  it('suppresses warnings in quiet mode', () => {
    // test_quiet_mode — min>max is an error (R18), not a warning, so it still shows
    const { io, out } = captureIo();
    const code = runCli([join(fixturesDir, 'invalid_min_gt_max.yaml'), '--quiet'], io);
    expect(code).toBe(1);
    expect(out.join('')).toContain('[ERROR]');
  });

  it('runs only the selected rules for --rules', () => {
    // test_rules_filter
    const { io, out } = captureIo();
    const code = runCli([join(fixturesDir, 'invalid_min_gt_max.yaml'), '--rules', 'R18'], io);
    expect(code).toBe(1);
    expect(out.join('')).toContain('R18');
  });

  it('drops excluded rules for --exclude-rules', () => {
    // test_exclude_rules — without R18 and R9 no semantic errors should fire
    // (the schema validator may still report structural findings).
    const { io, out } = captureIo();
    runCli([join(fixturesDir, 'invalid_min_gt_max.yaml'), '--exclude-rules', 'R18,R9'], io);
    expect(out.join('')).not.toContain('R18');
  });

  it('exits 2 on an invalid --output choice and on an unknown option', () => {
    // TS-side pin of the parseArgs contract (brief 钉死 3): bad choice / unknown
    // option / missing PATH all land on exit code 2 with stderr diagnostics.
    const bad = captureIo();
    expect(runCli([join(fixturesDir, 'valid_basic.yaml'), '--output', 'xml'], bad.io)).toBe(2);
    expect(bad.err.join('')).toContain('--output');

    const unknown = captureIo();
    expect(runCli(['--bogus', '.'], unknown.io)).toBe(2);
    expect(unknown.err.join('')).toContain('--bogus');

    const missing = captureIo();
    expect(runCli([], missing.io)).toBe(2);
    expect(missing.err.join('')).toContain('PATH');
  });

  it('prints the No AOL files found message and exits 2 for an empty directory', () => {
    // cli.py:195-197 — directory without candidates.
    const dir = mkdtempSync(join(tmpdir(), 'aol-cli-empty-'));
    try {
      const { io, err } = captureIo();
      const code = runCli([dir], io);
      expect(code).toBe(2);
      expect(err).toEqual([`No AOL files found in: ${dir}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
