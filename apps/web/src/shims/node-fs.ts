/** Stub `node:fs` for browser-bundled @ontology/aol-validator/browser. */
export function readFileSync(): never {
  throw new Error('node:fs is unavailable in the browser validator entry');
}

export function existsSync(): boolean {
  return false;
}

export function readdirSync(): string[] {
  return [];
}

export function realpathSync(input: string): string {
  return input;
}

export function statSync(): never {
  throw new Error('node:fs is unavailable in the browser validator entry');
}

export default {
  readFileSync,
  existsSync,
  readdirSync,
  realpathSync,
  statSync,
};
