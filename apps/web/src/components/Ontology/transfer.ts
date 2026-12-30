import { parseDocument, stringify } from 'yaml';
import { Unzip, UnzipInflate, UnzipPassThrough, zipSync } from 'fflate';
import { parseOntology } from './model';
import { evaluateOntologyGate, pairPrecheck } from './validationGate';
import type { LocatedIssue } from './diagnostics/types';

export const ONTOLOGY_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export type OntologyBindingTransfer = {
  bindingKey: string;
  boundOntology: string;
  content: string;
  fileName?: string;
};

/** A custom view as it travels inside an export file. */
export type OntologyViewTransfer = {
  id: string;
  name: string;
  code: string;
  entityNames: string[];
  createdAt?: string;
  updatedAt?: string;
};

/** File name of the custom-view list written next to the ontology in an export. */
export const ONTOLOGY_VIEWS_FILE_NAME = 'views.yaml';

export function isViewsFileName(fileName: string): boolean {
  return /(^|[\\/])views\.ya?ml$/i.test(fileName.trim());
}

export type ImportError = (
  | { code: 'invalid_format' }
  | { code: 'too_large' }
  | { code: 'missing_ontology' }
  | { code: 'invalid_archive' }
  | { code: 'invalid_binding'; issues: string[] }
  | { code: 'syntax'; line?: number }
  | {
      code: 'schema';
      issues: string[];
      dangling?: { relation: string; missing: string };
    }
) & { fileName?: string; diagnostics?: LocatedIssue[] };

export type ImportParseSuccess = {
  ok: true;
  kind: 'ontology' | 'binding' | 'bundle';
  source: string;
  bindings: OntologyBindingTransfer[];
  entityCount: number;
  relationCount: number;
  fileName?: string;
  /** Custom views the file carried; absent when it carried none. */
  views?: OntologyViewTransfer[];
  /** The file carried a view list that could not be read; the import goes on without it. */
  viewsIgnored?: boolean;
};

export type ImportParseFailure = {
  ok: false;
  error: ImportError;
  fileErrors?: ImportError[];
};

export type ImportParseResult = ImportParseSuccess | ImportParseFailure;

type StringMap = Record<string, unknown>;

function asStringMap(value: unknown): StringMap | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as StringMap;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidBindingKey(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(value);
}

function readStringList(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item) => readString(item)).filter(Boolean);
}

export function isYamlFileName(fileName: string): boolean {
  const normalized = fileName.trim().toLowerCase();
  return normalized.endsWith('.yaml') || normalized.endsWith('.yml');
}

export function hasOntologyDraftContent(source: string): boolean {
  if (!source.trim()) {
    return false;
  }
  const model = parseOntology(source);
  if (model.error) {
    return true;
  }
  const definedClasses = model.classes.some((item) => !item.external);
  const relations = model.relationships.some((item) => item.kind === 'relationship');
  const metadata =
    Boolean(model.metadata.ontology) ||
    Boolean(model.metadata.displayName) ||
    Boolean(model.metadata.version);
  return definedClasses || relations || metadata;
}

export function countOntologyImportStats(source: string): {
  entityCount: number;
  relationCount: number;
} {
  const model = parseOntology(source);
  if (model.error) {
    return { entityCount: 0, relationCount: 0 };
  }
  return {
    entityCount: model.classes.filter((item) => !item.external).length,
    relationCount: model.relationships.filter((item) => item.kind === 'relationship').length,
  };
}

function firstSyntaxLine(source: string): number | undefined {
  const document = parseDocument(source, { prettyErrors: true });
  const line = document.errors[0]?.linePos?.[0]?.line;
  return typeof line === 'number' ? line : undefined;
}

function findDanglingRelation(source: string): { relation: string; missing: string } | undefined {
  const model = parseOntology(source);
  if (model.error) {
    return undefined;
  }
  const defined = new Set(model.classes.filter((item) => !item.external).map((item) => item.name));
  for (const relationship of model.relationships) {
    if (relationship.kind !== 'relationship') {
      continue;
    }
    if (!defined.has(relationship.from)) {
      return { relation: relationship.definitionName || relationship.name, missing: relationship.from };
    }
    if (!defined.has(relationship.to)) {
      return { relation: relationship.definitionName || relationship.name, missing: relationship.to };
    }
  }
  return undefined;
}

function utf8ByteLength(source: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(source).length;
  }
  return Buffer.byteLength(source, 'utf8');
}

export function parseOntologyImport(source: string, fileName: string): ImportParseResult {
  if (!isYamlFileName(fileName)) {
    return { ok: false, error: { code: 'invalid_format' } };
  }
  if (utf8ByteLength(source) > ONTOLOGY_IMPORT_MAX_BYTES) {
    return { ok: false, error: { code: 'too_large' } };
  }

  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    return {
      ok: false,
      error: { code: 'syntax', line: firstSyntaxLine(source), fileName, diagnostics: evaluateOntologyGate(source).issues },
    };
  }
  if (!asStringMap(document.toJS())) {
    return {
      ok: false,
      error: {
        code: 'schema',
        issues: ['The YAML root must be an object.'],
        fileName,
        diagnostics: evaluateOntologyGate(source).issues,
      },
    };
  }

  const gate = evaluateOntologyGate(source);
  if (gate.blocked) {
    return {
      ok: false,
      error: {
        code: 'schema',
        issues: gate.errorMessages,
        fileName,
        diagnostics: gate.issues,
        dangling: findDanglingRelation(source),
      },
    };
  }

  const stats = countOntologyImportStats(source);
  return { ok: true, kind: 'ontology', source, fileName, bindings: [], ...stats };
}

function parseBindingImport(source: string, fileName: string): ImportParseResult {
  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    return {
      ok: false,
      error: { code: 'syntax', line: firstSyntaxLine(source) },
    };
  }
  const root = asStringMap(document.toJS());
  if (!root) {
    return {
      ok: false,
      error: { code: 'invalid_binding', issues: ['The YAML root must be an object.'] },
    };
  }

  const bindingKey = readString(root.binding);
  const boundOntology = readString(root.boundOntology);
  const issues: string[] = [];
  if (!bindingKey) issues.push('binding is required.');
  else if (!isValidBindingKey(bindingKey)) issues.push('binding has an invalid name.');
  if (!boundOntology) issues.push('boundOntology is required.');
  if (!readString(root.boundOntologyVersion)) issues.push('boundOntologyVersion is required.');
  if (!asStringMap(root.datasources)) issues.push('datasources must be an object.');
  if (!asStringMap(root.classBindings)) issues.push('classBindings must be an object.');
  if (issues.length > 0) {
    const diagnostics = pairPrecheck('', source, fileName).errors
      .filter((issue) => issue.located.document === fileName).map((issue) => issue.located);
    return { ok: false, error: { code: 'invalid_binding', issues, fileName, diagnostics } };
  }
  return {
    ok: true,
    kind: 'binding',
    source,
    bindings: [{ bindingKey, boundOntology, content: source }],
    entityCount: 0,
    relationCount: 0,
  };
}

/**
 * Read the custom-view list of an export. Entries without an id, name or code
 * are dropped, and so are repeated ids; a file that is not a view list at all
 * fails as a whole so the caller can report it without blocking the ontology.
 */
function parseViewsImport(source: string): { ok: true; views: OntologyViewTransfer[] } | { ok: false } {
  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    return { ok: false };
  }
  const root = asStringMap(document.toJS());
  if (!root || !Array.isArray(root.views)) {
    return { ok: false };
  }
  const views: OntologyViewTransfer[] = [];
  const seen = new Set<string>();
  for (const raw of root.views) {
    const item = asStringMap(raw);
    if (!item) {
      continue;
    }
    const id = readString(item.id);
    const name = readString(item.name);
    const code = readString(item.code);
    if (!id || !name || !code || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const createdAt = readString(item.createdAt);
    const updatedAt = readString(item.updatedAt);
    views.push({
      id,
      name,
      code,
      entityNames: readStringList(item.entityNames),
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    });
  }
  return { ok: true, views };
}

function classifyYamlImport(source: string, fileName: string): ImportParseResult {
  if (!isYamlFileName(fileName)) {
    return { ok: false, error: { code: 'invalid_format' } };
  }
  // A view list only means something next to its ontology, which lives in the ZIP.
  if (isViewsFileName(fileName)) {
    return { ok: false, error: { code: 'invalid_format', fileName } };
  }
  const document = parseDocument(source, { prettyErrors: true });
  if (document.errors.length > 0) {
    return {
      ok: false,
      error: { code: 'syntax', line: firstSyntaxLine(source), fileName, diagnostics: evaluateOntologyGate(source).issues },
    };
  }
  const root = asStringMap(document.toJS());
  if (!root) {
    return {
      ok: false,
      error: {
        code: 'schema',
        issues: ['The YAML root must be an object.'],
        fileName,
        diagnostics: evaluateOntologyGate(source).issues,
      },
    };
  }
  if (Object.hasOwn(root, 'binding') || Object.hasOwn(root, 'boundOntology') ||
      /\.aol\.binding\.ya?ml$/i.test(fileName)) {
    return parseBindingImport(source, fileName);
  }
  return parseOntologyImport(source, fileName);
}

function readZipYamlFiles(file: File): Promise<Array<{ name: string; source: string }>> {
  return new Promise((resolve, reject) => {
    const entries: Array<{ name: string; source: string }> = [];
    let pending = 0;
    let inputEnded = false;
    let settled = false;
    const finish = () => {
      if (!settled && inputEnded && pending === 0) {
        settled = true;
        resolve(entries);
      }
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const unzip = new Unzip((entry) => {
      if (entry.name.endsWith('/') || !isYamlFileName(entry.name)) {
        return;
      }
      if (entry.originalSize != null && entry.originalSize > ONTOLOGY_IMPORT_MAX_BYTES) {
        fail(new Error('too_large'));
      }
      if (settled) return;
      pending += 1;
      const chunks: Uint8Array[] = [];
      let length = 0;
      entry.ondata = (error, chunk, final) => {
        if (error) {
          fail(error);
          return;
        }
        length += chunk.length;
        if (length > ONTOLOGY_IMPORT_MAX_BYTES) {
          entry.terminate();
          fail(new Error('too_large'));
          return;
        }
        chunks.push(chunk);
        if (!final) return;
        const content = new Uint8Array(length);
        let offset = 0;
        for (const part of chunks) {
          content.set(part, offset);
          offset += part.length;
        }
        entries.push({ name: entry.name, source: new TextDecoder().decode(content) });
        pending -= 1;
        finish();
      };
      try {
        entry.start();
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    });
    unzip.register(UnzipPassThrough);
    unzip.register(UnzipInflate);
    void (async () => {
      try {
        if (typeof file.stream === 'function') {
          const reader = file.stream().getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (settled) {
              await reader.cancel();
              return;
            }
            if (done) break;
            unzip.push(value, false);
          }
          unzip.push(new Uint8Array(), true);
        } else {
          unzip.push(new Uint8Array(await file.arrayBuffer()), true);
        }
        inputEnded = true;
        finish();
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    })();
  });
}

async function readOntologyZip(file: File): Promise<ImportParseResult> {
  let yamlFiles: Array<{ name: string; source: string }>;
  try {
    yamlFiles = await readZipYamlFiles(file);
  } catch (error) {
    return error instanceof Error && error.message === 'too_large'
      ? { ok: false, error: { code: 'too_large' } }
      : { ok: false, error: { code: 'invalid_archive' } };
  }

  let ontology: ImportParseSuccess | null = null;
  const bindings: OntologyBindingTransfer[] = [];
  const fileErrors: ImportError[] = [];
  let views: OntologyViewTransfer[] | undefined;
  let viewsIgnored = false;
  for (const item of yamlFiles) {
    if (isViewsFileName(item.name)) {
      const parsedViews = parseViewsImport(item.source);
      if (parsedViews.ok) {
        views = parsedViews.views;
      } else {
        views = [];
        viewsIgnored = true;
      }
      continue;
    }
    const parsed = classifyYamlImport(item.source, item.name);
    if (!parsed.ok) {
      fileErrors.push({ ...parsed.error, fileName: item.name });
      continue;
    }
    if (parsed.kind === 'ontology') {
      if (ontology) {
        return { ok: false, error: { code: 'invalid_archive' } };
      }
      ontology = parsed;
    } else {
      bindings.push(...parsed.bindings.map((binding) => ({ ...binding, fileName: item.name })));
    }
  }
  if (fileErrors.length > 0) {
    return { ok: false, error: fileErrors[0]!, fileErrors };
  }
  if (!ontology) {
    return { ok: false, error: { code: 'missing_ontology' } };
  }
  if (new Set(bindings.map((item) => item.bindingKey)).size !== bindings.length) {
    return {
      ok: false,
      error: { code: 'invalid_binding', issues: ['Binding names must be unique in the ZIP file.'] },
    };
  }
  return {
    ...ontology,
    kind: bindings.length > 0 ? 'bundle' : 'ontology',
    bindings,
    ...(views ? { views } : {}),
    ...(viewsIgnored ? { viewsIgnored: true } : {}),
  };
}

export function buildOntologyExportFileName(
  ontologyId: string | null | undefined,
  selectedPath: string | null | undefined,
  now: Date = new Date(),
): string {
  const fromOntology = readString(ontologyId)
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const fromPath = readString(selectedPath)
    .split('/')
    .pop()
    ?.replace(/\.ya?ml$/i, '');
  const base = fromOntology || fromPath || 'ontology';
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `${base}-${stamp}.zip`;
}

export function createOntologyZip(
  ontologyContent: string,
  bindings: OntologyBindingTransfer[],
  views: OntologyViewTransfer[] = [],
): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'aol.yaml': new TextEncoder().encode(ontologyContent),
  };
  if (views.length > 0) {
    files[ONTOLOGY_VIEWS_FILE_NAME] = new TextEncoder().encode(
      stringify(
        {
          views: views.map((view) => ({
            id: view.id,
            name: view.name,
            code: view.code,
            entityNames: [...view.entityNames],
            ...(view.createdAt ? { createdAt: view.createdAt } : {}),
            ...(view.updatedAt ? { updatedAt: view.updatedAt } : {}),
          })),
        },
        { lineWidth: 0 },
      ),
    );
  }
  const bindingKeys = new Set<string>();
  for (const binding of bindings) {
    if (!isValidBindingKey(binding.bindingKey) || bindingKeys.has(binding.bindingKey)) {
      throw new Error('Binding names must be valid and unique.');
    }
    bindingKeys.add(binding.bindingKey);
    files[`${binding.bindingKey}.aol.binding.yaml`] = new TextEncoder().encode(binding.content);
  }
  return zipSync(files);
}

export function downloadOntologyZip(
  fileName: string,
  ontologyContent: string,
  bindings: OntologyBindingTransfer[],
  views: OntologyViewTransfer[] = [],
): void {
  const zip = createOntologyZip(ontologyContent, bindings, views);
  // BlobPart rejects ArrayBufferLike-backed views, so rebuild over a plain buffer.
  const blob = new Blob([new Uint8Array(zip)], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function readOntologyImportFile(file: File): Promise<ImportParseResult> {
  const normalizedName = file.name.trim().toLowerCase();
  if (normalizedName.endsWith('.zip')) {
    return readOntologyZip(file);
  }
  if (!isYamlFileName(file.name)) {
    return { ok: false, error: { code: 'invalid_format' } };
  }
  if (file.size > ONTOLOGY_IMPORT_MAX_BYTES) {
    return { ok: false, error: { code: 'too_large' } };
  }
  const source = await file.text();
  return classifyYamlImport(source, file.name);
}
