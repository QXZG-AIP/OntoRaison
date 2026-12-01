/** Minimal `node:url` stub for browser-bundled validator imports. */
export function fileURLToPath(input: string | URL): string {
  return String(input);
}

export default { fileURLToPath };
