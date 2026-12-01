import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import {
  listOntologyFiles,
  OntologyFileError,
  readOntologyFile,
  writeOntologyFile,
} from './service';

describe('ontology file service', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'librechat-ontology-'));
    await fs.mkdir(path.join(root, 'nested'));
    await fs.writeFile(path.join(root, 'production.aol.yaml'), 'name: production\n');
    await fs.writeFile(path.join(root, 'nested', 'organization.ttl'), '@prefix ex: <urn:ex:> .\n');
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('lists regular files recursively with portable relative paths', async () => {
    const result = await listOntologyFiles({ rootDirectory: root });

    expect(result.rootName).toBe(path.basename(root));
    expect(result.files.map((file) => file.path)).toEqual([
      'nested/organization.ttl',
      'production.aol.yaml',
    ]);
  });

  it('reads UTF-8 ontology content and reports its media type', async () => {
    const result = await readOntologyFile('production.aol.yaml', { rootDirectory: root });

    expect(result.content).toBe('name: production\n');
    expect(result.mimeType).toBe('application/yaml');
  });

  it('writes YAML content when the disk version still matches', async () => {
    const original = await readOntologyFile('production.aol.yaml', { rootDirectory: root });

    const updated = await writeOntologyFile(
      'production.aol.yaml',
      '# ontology\nname: updated\n',
      original.modifiedAt,
      { rootDirectory: root },
    );

    expect(updated.content).toBe('# ontology\nname: updated\n');
    await expect(fs.readFile(path.join(root, 'production.aol.yaml'), 'utf8')).resolves.toBe(
      '# ontology\nname: updated\n',
    );
  });

  it('rejects stale writes and non-YAML files', async () => {
    const original = await readOntologyFile('production.aol.yaml', { rootDirectory: root });

    await expect(
      writeOntologyFile('production.aol.yaml', 'name: stale\n', '2000-01-01T00:00:00.000Z', {
        rootDirectory: root,
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({ status: 409, code: 'CONFLICT' }),
    );
    await expect(
      writeOntologyFile('nested/organization.ttl', 'name: invalid\n', original.modifiedAt, {
        rootDirectory: root,
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({ status: 415, code: 'NOT_EDITABLE' }),
    );
  });

  it('rejects traversal outside the mounted root', async () => {
    await expect(readOntologyFile('../secret.txt', { rootDirectory: root })).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({
        status: 400,
        code: 'INVALID_PATH',
      }),
    );
  });

  it('rejects symlinks that escape the mounted root', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'librechat-ontology-outside-'));
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret');
    await fs.symlink(outside, path.join(root, 'outside'));

    await expect(readOntologyFile('outside/secret.txt', { rootDirectory: root })).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({
        status: 400,
        code: 'INVALID_PATH',
      }),
    );
    await fs.rm(outside, { recursive: true, force: true });
  });

  it('rejects binary and oversized files', async () => {
    await fs.writeFile(path.join(root, 'binary.bin'), Buffer.from([1, 0, 2]));
    await fs.writeFile(path.join(root, 'large.txt'), 'large');

    await expect(readOntologyFile('binary.bin', { rootDirectory: root })).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({ status: 415, code: 'BINARY_FILE' }),
    );
    await expect(
      readOntologyFile('large.txt', { rootDirectory: root, maxPreviewBytes: 2 }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<OntologyFileError>>({ status: 413, code: 'TOO_LARGE' }),
    );
  });
});
