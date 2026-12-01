/**
 * CLI entry point for the AOL validator.
 *
 * Behavior-faithful TypeScript port of $PY/src/aol_validator/cli.py.
 * click is replaced by node:util `parseArgs` plus hand-written usage/error
 * text (click's UsageException wording is NOT a verbatim obligation — brief
 * 钉死 3); `runCli` returns the exit code instead of calling process.exit,
 * so tests drive it in-process like click's CliRunner.
 */

import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  VERSION,
  SemanticValidator,
  Severity,
  ValidationReport,
  isBindingFileName,
  validate,
  type ValidateOptions,
} from './index.js';
import { exceptionText } from './rules/base.js';

/** Output sinks for `runCli`; one call = one line (the default io appends the newline, mirroring `click.echo`). */
export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
}

// ── File collection (cli.py:20-51) ───────────────────────────────────────────

const ONTOLOGY_EXTENSIONS = ['.aol.yaml', '.aol.json', '.yaml', '.yml', '.json'];
const BINDING_EXTENSIONS = ['.aol.binding.yaml', '.aol.binding.json'];

function isFilePath(p: string): boolean {
  // Path.is_file(): follows symlinks, false (not raising) for missing paths.
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function hasAolExtension(name: string): boolean {
  for (const ext of ONTOLOGY_EXTENSIONS) if (name.endsWith(ext)) return true;
  for (const ext of BINDING_EXTENSIONS) if (name.endsWith(ext)) return true;
  return false;
}

// Collect all AOL ontology and binding files from a path (port of
// `_collect_files`). Return order = cli.py:46-50: path strings sorted
// ascending (Python `sorted(Path)` compares the rendered path string; JS'
// default code-unit sort matches), then deduped by realpath keeping the
// first occurrence — binding files also match `*.yaml`, so dedup is what
// collapses the two glob passes' duplicates.
//
// pathlib glob semantics, recorded from a python3 3.11.4 probe over a tmp
// layout (`.hidden.aol.yaml`, `.dotdir/inner.aol.yaml`, a symlinked file,
// a symlinked dir) before writing this function:
//   - `*` and the recursive glob DO match dot-prefixed files, and `**`
//     descends into dot-prefixed directories — readdirSync already lists
//     dot entries, so no filtering is applied here.
//   - the recursive pattern also matches files directly in the start
//     directory (`**` = zero or more directories) — the walk always scans
//     the target itself.
//   - `**` does NOT recurse into symlinked directories — recursion below
//     only enters Dirent.isDirectory() entries that are not symlinks.
//   - A symlinked FILE matches and `is_file()` follows it: the realpath
//     dedup then keeps whichever of link/target sorts first (the link when
//     its name is smaller — pinned in tests/cli.spec.ts).

export function collectFiles(targetPath: string, recursive: boolean): string[] {
  // cli.py:22-23 — a single file is collected verbatim, no sort/dedup pass.
  if (isFilePath(targetPath)) return [targetPath];

  const files: string[] = [];
  const queue: string[] = [targetPath];
  while (queue.length > 0) {
    const dir = queue.shift()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue; // Path.glob() over a missing/unreadable dir yields nothing.
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (recursive) queue.push(full);
        continue; // cli.py:34 — is_file() never accepts a plain directory.
      }
      // Files, symlinks and symlinked dirs all go through the pattern test;
      // isFilePath() (stat-based, follows links) reproduces f.is_file().
      if (hasAolExtension(entry.name) && isFilePath(full)) files.push(full);
    }
  }

  files.sort();
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const f of files) {
    // Path.resolve() is strict=False: an unresolvable path resolves to
    // itself; realpathSync throws instead, so fall back to the raw path.
    let rp: string;
    try {
      rp = realpathSync(f);
    } catch {
      rp = f;
    }
    if (!seen.has(rp)) {
      seen.add(rp);
      unique.push(f);
    }
  }
  return unique;
}

// ── Usage text (click generates this automatically; no verbatim duty) ────────

const USAGE = 'Usage: aol-validate [OPTIONS] PATH';
const TRY_HELP = "Try 'aol-validate --help' for help.";

const HELP_TEXT = [
  USAGE,
  '',
  '  Validate AOL ontology (.aol.yaml / .aol.json) and binding',
  '  (.aol.binding.yaml / .aol.binding.json) files.',
  '',
  '  PATH can be a single file or a directory. File type is auto-detected from',
  '  the filename extension.',
  '',
  'Options:',
  '  -r, --recursive                Recursively search directories for AOL',
  '                                 files.',
  '  -o, --output [text|json]       Output format.  [default: text]',
  '  --rules TEXT                   Comma-separated rule IDs to run',
  '                                 (default: all registered rules).',
  '  --exclude-rules TEXT           Comma-separated rule IDs to exclude.',
  '  -q, --quiet                    Only show errors, not warnings.',
  '  --schema PATH                  Custom JSON Schema file path for ontology',
  '                                 files.',
  '  --binding-schema PATH          Custom JSON Schema file path for binding',
  '                                 files.',
  '  --continue-on-schema-errors    Continue to semantic validation even if',
  '                                 schema errors exist.',
  '  --version                      Show the version and exit.',
  '  --help                         Show this message and exit.',
].join('\n');

// ── Argument parsing ─────────────────────────────────────────────────────────

function parseCliArgs(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      options: {
        recursive: { type: 'boolean', short: 'r' },
        output: { type: 'string', short: 'o' },
        rules: { type: 'string' },
        'exclude-rules': { type: 'string' },
        quiet: { type: 'boolean', short: 'q' },
        schema: { type: 'string' },
        'binding-schema': { type: 'string' },
        'continue-on-schema-errors': { type: 'boolean' },
        version: { type: 'boolean' },
        help: { type: 'boolean' },
      },
      allowPositionals: true,
    });
  } catch (exc) {
    // Unknown option / option value missing — the caller reports + exits 2,
    // like click's UsageException.
    return { parseError: exceptionText(exc), values: {}, positionals: [] as string[] };
  }
}

/** cli.py:202,206 — `[r.strip() for r in s.split(',') if r.strip()]`. */
function splitRuleList(spec: string): string[] {
  return spec
    .split(',')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
}

// ── main() (cli.py:177-260) ──────────────────────────────────────────────────

const defaultIo: CliIo = {
  // click.echo() appends a newline. Built on process streams rather than
  // console.log so report text never passes through %-format interpolation.
  stdout: (s) => process.stdout.write(s + '\n'),
  stderr: (s) => process.stderr.write(s + '\n'),
};

/** Run the CLI; returns the process exit code. Never touches process.exit. */
export function runCli(argv: string[], io: CliIo = defaultIo): number {
  const parsed = parseCliArgs(argv);
  if ('parseError' in parsed) {
    io.stderr(`Error: ${parsed.parseError}`);
    io.stderr(TRY_HELP);
    return 2;
  }
  const { values, positionals } = parsed;

  // click eager params: --help/--version answer before PATH is validated.
  if (values.help) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (values.version) {
    // cli.py:176 @click.version_option(message='%(prog)s v%(version)s')
    io.stdout(`aol-validate v${VERSION}`);
    return 0;
  }

  const output = values.output ?? 'text';
  if (output !== 'text' && output !== 'json') {
    io.stderr(
      `Error: Invalid value for '-o' / '--output': '${output}' is not one of 'text', 'json'.`,
    );
    io.stderr(TRY_HELP);
    return 2;
  }

  // click.Path(exists=True) — cli.py:140,164,169.
  if (positionals.length === 0) {
    io.stderr("Error: Missing argument 'PATH'.");
    io.stderr(TRY_HELP);
    return 2;
  }
  if (positionals.length > 1) {
    io.stderr(`Error: Got unexpected extra arguments (${positionals.slice(1).join(' ')})`);
    io.stderr(TRY_HELP);
    return 2;
  }
  const targetPath = positionals[0];
  if (!existsSync(targetPath)) {
    io.stderr(`Error: Invalid value for 'PATH': Path '${targetPath}' does not exist.`);
    return 2;
  }
  if (values.schema !== undefined && !existsSync(values.schema)) {
    io.stderr(`Error: Invalid value for '--schema': Path '${values.schema}' does not exist.`);
    return 2;
  }
  if (values['binding-schema'] !== undefined && !existsSync(values['binding-schema'])) {
    io.stderr(
      `Error: Invalid value for '--binding-schema': Path '${values['binding-schema']}' does not exist.`,
    );
    return 2;
  }

  // ── cli.py:193-260 main body ──
  const files = collectFiles(targetPath, values.recursive ?? false);
  if (files.length === 0) {
    io.stderr(`No AOL files found in: ${targetPath}`);
    return 2;
  }

  const ruleIds = values.rules !== undefined && values.rules !== '' ? splitRuleList(values.rules) : undefined;
  const excludeIds =
    values['exclude-rules'] !== undefined && values['exclude-rules'] !== ''
      ? splitRuleList(values['exclude-rules'])
      : undefined;

  // Structural deviation (brief 钉死 5), behavior-equivalent: cli.py builds
  // both SchemaValidators (208-212) and one SemanticValidator (214-218)
  // up-front and reuses them across files; the custom-schema exists checks
  // above already reject bad paths with exit 2, so cli.py:209-212 has no
  // observable TS counterpart. Here index.validate() rebuilds validators per
  // file with identical filter options — same findings. The probe instance
  // below only reproduces cli.py:214-218: semantic-validator init failure
  // aborts before any file work with exit code 3.
  try {
    new SemanticValidator({ ruleIds, excludeIds });
  } catch (exc) {
    io.stderr(`Error initializing semantic validator: ${exceptionText(exc)}`);
    return 3;
  }

  const validateOpts: ValidateOptions = {
    rules: ruleIds,
    excludeRules: excludeIds,
    continueOnSchemaErrors: values['continue-on-schema-errors'] ?? false,
    schemaPath: values.schema,
    bindingSchemaPath: values['binding-schema'],
  };

  // cli.py:220-222 — split by type; ontology batch first, bindings second.
  const ontologyFiles = files.filter((f) => !isBindingFileName(basename(f)));
  const bindingFiles = files.filter((f) => isBindingFileName(basename(f)));

  const report = new ValidationReport([]);
  for (const f of [...ontologyFiles, ...bindingFiles]) {
    // cli.py:228-241 _validate_one_file / _validate_one_binding_file are
    // exactly index.validate()'s pipelines (PARSE pass + JSON Schema pass +
    // semantic pass, continue-on-schema-errors honored).
    const fileReport = validate(f, validateOpts).fileReports[0];
    // cli.py:231-247 quiet — in-place replace findings with ERROR-only.
    if (values.quiet) {
      fileReport.findings = fileReport.findings.filter((x) => x.severity === Severity.ERROR);
    }
    report.fileReports.push(fileReport);
  }

  // cli.py:251-254: click.echo of json.dumps(indent=2, ensure_ascii=False)
  // or format_text(). JSON.stringify leaves non-ASCII raw like
  // ensure_ascii=False; the default io adds click.echo's trailing newline.
  if (output === 'json') {
    io.stdout(JSON.stringify(report.toDict(), null, 2));
  } else {
    io.stdout(report.formatText());
  }

  return report.errorCount > 0 ? 1 : 0;
}
