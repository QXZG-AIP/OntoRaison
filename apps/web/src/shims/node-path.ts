/** Minimal `node:path` stub for browser-bundled validator imports. */
export function basename(input: string, ext?: string): string {
  const base = input.split(/[/\\]/).pop() ?? input;
  if (ext && base.endsWith(ext)) {
    return base.slice(0, -ext.length);
  }
  return base;
}

export function dirname(input: string): string {
  const normalized = input.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index <= 0 ? '.' : normalized.slice(0, index);
}

export function join(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/\/\.\//g, '/');
}

export function resolve(...parts: string[]): string {
  return join(...parts);
}

export function extname(input: string): string {
  const base = basename(input);
  const index = base.lastIndexOf('.');
  return index <= 0 ? '' : base.slice(index);
}

export default { basename, dirname, join, resolve, extname };
