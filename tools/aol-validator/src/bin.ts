#!/usr/bin/env node
/**
 * aol-validate executable entry (the `node scripts` counterpart of the
 * `console_scripts`/`click` entry point in $PY pyproject). tsc keeps the
 * shebang at line 1 of dist/bin.js.
 *
 * runCli never calls process.exit (in-process testability); assigning
 * process.exitCode additionally lets pending stdout writes flush before
 * Node exits, unlike process.exit.
 */

import { runCli } from './cli.js';

process.exitCode = runCli(process.argv.slice(2));
