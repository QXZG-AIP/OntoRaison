import path from 'node:path';
import { promises as fs } from 'node:fs';
import { upsertOntologyFromMigration } from './documentService.js';

export type OntologyMigrationStats = {
  total: number;
  success: number;
  skipped: number;
  failed: number;
  failures: Array<{ file: string; error: string }>;
};

function getExtension(fileName: string): string {
  return path.extname(fileName).slice(1).toLowerCase();
}

async function walkYamlFiles(root: string, absolutePath: string, files: string[]): Promise<void> {
  const entries = await fs.readdir(absolutePath, { withFileTypes: true });
  for (const entry of entries) {
    const next = path.join(absolutePath, entry.name);
    if (entry.isDirectory()) {
      await walkYamlFiles(root, next, files);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const extension = getExtension(entry.name);
    if (extension !== 'yaml' && extension !== 'yml') {
      continue;
    }
    files.push(next);
  }
}

/**
 * Migrates YAML files under a root directory into MongoDB ontologies.
 * Idempotent: unchanged content is skipped; changed content updates revision.
 */
export async function migrateOntologiesFromDirectory(
  rootDirectory: string,
): Promise<OntologyMigrationStats> {
  const root = path.resolve(rootDirectory);
  const absoluteFiles: string[] = [];
  await walkYamlFiles(root, root, absoluteFiles);

  const stats: OntologyMigrationStats = {
    total: absoluteFiles.length,
    success: 0,
    skipped: 0,
    failed: 0,
    failures: [],
  };

  for (const absoluteFile of absoluteFiles) {
    const relativePath = path.relative(root, absoluteFile).split(path.sep).join('/');
    try {
      const content = await fs.readFile(absoluteFile, 'utf8');
      const slug = relativePath.replace(/\.ya?ml$/i, '');
      const result = await upsertOntologyFromMigration({
        slug,
        content,
        source: 'migrated-file',
      });
      if (result === 'skipped') {
        stats.skipped += 1;
      } else {
        stats.success += 1;
      }
    } catch (error) {
      stats.failed += 1;
      stats.failures.push({
        file: relativePath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return stats;
}
