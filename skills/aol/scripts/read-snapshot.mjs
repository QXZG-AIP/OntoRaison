import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** One HTTP response and a private directory for each invocation, including concurrent readers. */
export async function readSnapshot(base, id) {
  if (!base || !id) throw new Error('Usage: read-snapshot.mjs <api-base-url> <ontology-id>');
  const response = await fetch(`${base.replace(/\/+$/, '')}/ontologies/${encodeURIComponent(id)}/versions/latest`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Reading latest saved version returned HTTP ${response.status}`);
  const { version } = await response.json();
  if (!Number.isSafeInteger(version?.versionNumber) || version.versionNumber < 1 ||
      typeof version.content !== 'string' || !version.content.trim()) {
    throw new Error('The platform returned an invalid ontology snapshot');
  }
  const binding = version.bindingSnapshot;
  if (binding !== null && (!binding || typeof binding.bindingKey !== 'string' || !binding.bindingKey.trim() ||
      typeof binding.content !== 'string' || !binding.content.trim())) {
    throw new Error('The platform returned an invalid binding snapshot');
  }

  const directory = await mkdtemp(join(tmpdir(), 'aol-snapshot-'));
  const ontologyFile = join(directory, 'ontology.aol.yaml');
  const bindingFile = binding ? join(directory, 'ontology.aol.binding.yaml') : null;
  try {
    await writeFile(ontologyFile, version.content, { mode: 0o600 });
    if (bindingFile) await writeFile(bindingFile, binding.content, { mode: 0o600 });
    return { versionNumber: version.versionNumber, directory, ontologyFile, bindingKey: binding?.bindingKey ?? null, bindingFile };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await readSnapshot(process.argv[2], process.argv[3])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
