import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

/**
 * Emits `dist/*.d.ts` for the public API by walking relative imports from
 * `src/index.ts`. Uses `transpileDeclaration` (isolated declarations), so it
 * does not type-check the whole app and fails if a public export lacks an
 * explicit type.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const outDir = path.join(root, 'dist');
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];
const compilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  isolatedDeclarations: true,
};

function resolveSource(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const match = EXTENSIONS.map((ext) => base + ext).find((file) => fs.existsSync(file));
  if (!match) {
    throw new Error(`Cannot resolve "${specifier}" from ${path.relative(root, fromFile)}`);
  }
  return match;
}

function relativeSpecifiers(declaration) {
  const source = ts.createSourceFile('out.d.ts', declaration, ts.ScriptTarget.ES2022);
  return source.statements
    .filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    .map((node) => node.moduleSpecifier)
    .filter((specifier) => specifier && ts.isStringLiteral(specifier))
    .map((specifier) => specifier.text)
    .filter((specifier) => specifier.startsWith('.') && !specifier.endsWith('.css'));
}

function formatDiagnostics(diagnostics) {
  return ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => root,
    getNewLine: () => '\n',
  });
}

const queue = [path.join(srcDir, 'index.ts')];
const visited = new Set();
const errors = [];

while (queue.length > 0) {
  const file = queue.shift();
  if (visited.has(file)) {
    continue;
  }
  visited.add(file);

  const { outputText, diagnostics = [] } = ts.transpileDeclaration(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions,
  });
  if (diagnostics.length > 0) {
    errors.push(formatDiagnostics(diagnostics));
    continue;
  }

  const target = path.join(outDir, path.relative(srcDir, file)).replace(/\.tsx?$/, '.d.ts');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, outputText);
  relativeSpecifiers(outputText).forEach((specifier) => queue.push(resolveSource(file, specifier)));
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`[types] emitted ${visited.size} declaration file(s)`);
