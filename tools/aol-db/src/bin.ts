#!/usr/bin/env node
/**
 * aol-db executable. runCli never calls process.exit; assigning
 * process.exitCode lets pending stdout writes flush first.
 */

import { runCli } from './cli.js';

/**
 * `aol-db tables | head -2` closes the pipe mid-write. Without a handler Node
 * reports the EPIPE as an unhandled error and exits 1 with a stack trace, which
 * would make an ordinary shell pipeline look like a CLI failure. This lives in
 * the executable rather than the library so importing the CLI cannot install
 * process-wide handlers.
 */
function ignoreEpipe(stream: NodeJS.WriteStream): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exit(0);
    }
    throw error;
  });
}

ignoreEpipe(process.stdout);
ignoreEpipe(process.stderr);

runCli(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
