import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { Stats } from 'node:fs';
import type { RequestHandler } from 'express';
import type {
  TOntologyFileEntry,
  TOntologyFilesResponse,
  TOntologyFileContent,
} from '@ontology/shared';

const DEFAULT_ONTOLOGY_ROOT = '/app/ontology';
const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
const MAX_FILE_COUNT = 5000;

type OntologyErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_PATH'
  | 'NOT_FOUND'
  | 'NOT_A_FILE'
  | 'TOO_LARGE'
  | 'BINARY_FILE'
  | 'NOT_EDITABLE'
  | 'INVALID_CONTENT'
  | 'CONFLICT'
  | 'WRITE_FAILED'
  | 'TOO_MANY_FILES';

export class OntologyFileError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: OntologyErrorCode,
  ) {
    super(message);
    this.name = 'OntologyFileError';
  }
}

interface OntologyServiceOptions {
  rootDirectory?: string;
  maxPreviewBytes?: number;
  maxFileCount?: number;
}

interface OntologyHandlers {
  list: RequestHandler;
  read: RequestHandler;
  write: RequestHandler;
}

function getExtension(fileName: string): string {
  return path.extname(fileName).slice(1).toLowerCase();
}

function getMimeType(extension: string): string {
  const mimeTypes: Record<string, string> = {
    csv: 'text/csv',
    json: 'application/json',
    jsonld: 'application/ld+json',
    md: 'text/markdown',
    nt: 'application/n-triples',
    owl: 'application/rdf+xml',
    rdf: 'application/rdf+xml',
    sh: 'text/x-shellscript',
    sparql: 'application/sparql-query',
    ttl: 'text/turtle',
    txt: 'text/plain',
    xml: 'application/xml',
    yaml: 'application/yaml',
    yml: 'application/yaml',
  };
  return mimeTypes[extension] ?? 'text/plain';
}

function isInsideRoot(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

function getConfiguredRoot(rootDirectory?: string): string {
  return rootDirectory?.trim() || process.env.ONTOLOGY_FILES_ROOT?.trim() || DEFAULT_ONTOLOGY_ROOT;
}

async function resolveRoot(rootDirectory?: string): Promise<string> {
  try {
    const root = await fs.realpath(getConfiguredRoot(rootDirectory));
    const stats = await fs.stat(root);
    if (!stats.isDirectory()) {
      throw new OntologyFileError('Ontology files are not available.', 503, 'NOT_CONFIGURED');
    }
    return root;
  } catch (error) {
    if (error instanceof OntologyFileError) {
      throw error;
    }
    throw new OntologyFileError('Ontology files are not available.', 503, 'NOT_CONFIGURED');
  }
}

function validateRelativePath(relativePath: string): void {
  const segments = relativePath.split('/');
  if (
    !relativePath ||
    path.isAbsolute(relativePath) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new OntologyFileError('Invalid ontology file path.', 400, 'INVALID_PATH');
  }
}

async function resolveFile(root: string, relativePath: string): Promise<string> {
  validateRelativePath(relativePath);
  const candidate = path.resolve(root, ...relativePath.split('/'));
  if (!isInsideRoot(root, candidate)) {
    throw new OntologyFileError('Invalid ontology file path.', 400, 'INVALID_PATH');
  }

  try {
    const realFile = await fs.realpath(candidate);
    if (!isInsideRoot(root, realFile)) {
      throw new OntologyFileError('Invalid ontology file path.', 400, 'INVALID_PATH');
    }
    return realFile;
  } catch (error) {
    if (error instanceof OntologyFileError) {
      throw error;
    }
    throw new OntologyFileError('Ontology file not found.', 404, 'NOT_FOUND');
  }
}

function toFileEntry(relativePath: string, stats: Stats): TOntologyFileEntry {
  const name = path.posix.basename(relativePath);
  return {
    path: relativePath,
    name,
    extension: getExtension(name),
    size: stats.size,
    modifiedAt: stats.mtime.toISOString(),
  };
}

async function walkDirectory(
  root: string,
  directory: string,
  files: TOntologyFileEntry[],
  maxFileCount: number,
): Promise<void> {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walkDirectory(root, absolutePath, files, maxFileCount);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    if (files.length >= maxFileCount) {
      throw new OntologyFileError(
        'The ontology folder contains too many files to preview.',
        413,
        'TOO_MANY_FILES',
      );
    }

    const stats = await fs.stat(absolutePath);
    const relativePath = path.relative(root, absolutePath).split(path.sep).join('/');
    files.push(toFileEntry(relativePath, stats));
  }
}

function isBinary(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  for (let index = 0; index < sampleLength; index++) {
    if (buffer[index] === 0) {
      return true;
    }
  }
  return false;
}

export async function listOntologyFiles(
  options: OntologyServiceOptions = {},
): Promise<TOntologyFilesResponse> {
  const root = await resolveRoot(options.rootDirectory);
  const files: TOntologyFileEntry[] = [];
  await walkDirectory(root, root, files, options.maxFileCount ?? MAX_FILE_COUNT);
  return { rootName: path.basename(root), files };
}

export async function readOntologyFile(
  relativePath: string,
  options: OntologyServiceOptions = {},
): Promise<TOntologyFileContent> {
  const root = await resolveRoot(options.rootDirectory);
  const filePath = await resolveFile(root, relativePath);
  const stats = await fs.stat(filePath);
  if (!stats.isFile()) {
    throw new OntologyFileError('The selected path is not a file.', 400, 'NOT_A_FILE');
  }

  const maxPreviewBytes = options.maxPreviewBytes ?? MAX_PREVIEW_BYTES;
  if (stats.size > maxPreviewBytes) {
    throw new OntologyFileError('The selected file is too large to preview.', 413, 'TOO_LARGE');
  }

  const buffer = await fs.readFile(filePath);
  if (buffer.length > maxPreviewBytes) {
    throw new OntologyFileError('The selected file is too large to preview.', 413, 'TOO_LARGE');
  }
  if (isBinary(buffer)) {
    throw new OntologyFileError('Binary ontology files cannot be previewed.', 415, 'BINARY_FILE');
  }

  const entry = toFileEntry(relativePath, stats);
  return {
    ...entry,
    mimeType: getMimeType(entry.extension),
    content: buffer.toString('utf8').replace(/^\uFEFF/, ''),
  };
}

export async function writeOntologyFile(
  relativePath: string,
  content: string,
  expectedModifiedAt: string,
  options: OntologyServiceOptions = {},
): Promise<TOntologyFileContent> {
  const root = await resolveRoot(options.rootDirectory);
  const filePath = await resolveFile(root, relativePath);
  const extension = getExtension(filePath);
  if (extension !== 'yaml' && extension !== 'yml') {
    throw new OntologyFileError('Only YAML ontology files can be edited.', 415, 'NOT_EDITABLE');
  }
  if (content.includes('\0')) {
    throw new OntologyFileError('Ontology content must be UTF-8 text.', 400, 'INVALID_CONTENT');
  }

  const maxPreviewBytes = options.maxPreviewBytes ?? MAX_PREVIEW_BYTES;
  if (Buffer.byteLength(content, 'utf8') > maxPreviewBytes) {
    throw new OntologyFileError('The selected file is too large to edit.', 413, 'TOO_LARGE');
  }

  const stats = await fs.stat(filePath);
  if (!stats.isFile()) {
    throw new OntologyFileError('The selected path is not a file.', 400, 'NOT_A_FILE');
  }
  if (stats.mtime.toISOString() !== expectedModifiedAt) {
    throw new OntologyFileError(
      'The ontology file changed on disk. Reload it before saving.',
      409,
      'CONFLICT',
    );
  }

  const temporaryPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );
  try {
    await fs.writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode: stats.mode });
    await fs.rename(temporaryPath, filePath);
  } catch {
    await fs.rm(temporaryPath, { force: true });
    throw new OntologyFileError('Unable to save the ontology file.', 500, 'WRITE_FAILED');
  }

  const updatedStats = await fs.stat(filePath);
  const entry = toFileEntry(relativePath, updatedStats);
  return {
    ...entry,
    mimeType: getMimeType(entry.extension),
    content,
  };
}

function sendOntologyError(response: Parameters<RequestHandler>[1], error: unknown): void {
  if (error instanceof OntologyFileError) {
    response.status(error.status).json({ error: error.code, message: error.message });
    return;
  }
  response.status(500).json({ error: 'READ_FAILED', message: 'Unable to access ontology files.' });
}

export function createOntologyHandlers(options: OntologyServiceOptions = {}): OntologyHandlers {
  return {
    list: async (_request, response) => {
      try {
        response.json(await listOntologyFiles(options));
      } catch (error) {
        sendOntologyError(response, error);
      }
    },
    read: async (request, response) => {
      try {
        const relativePath = typeof request.query.path === 'string' ? request.query.path : '';
        response.json(await readOntologyFile(relativePath, options));
      } catch (error) {
        sendOntologyError(response, error);
      }
    },
    write: async (request, response) => {
      try {
        const relativePath = typeof request.query.path === 'string' ? request.query.path : '';
        const content = typeof request.body?.content === 'string' ? request.body.content : null;
        const expectedModifiedAt =
          typeof request.body?.expectedModifiedAt === 'string'
            ? request.body.expectedModifiedAt
            : null;
        if (content == null || expectedModifiedAt == null) {
          throw new OntologyFileError(
            'Ontology content and version are required.',
            400,
            'INVALID_CONTENT',
          );
        }
        response.json(await writeOntologyFile(relativePath, content, expectedModifiedAt, options));
      } catch (error) {
        sendOntologyError(response, error);
      }
    },
  };
}
