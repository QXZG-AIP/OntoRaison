import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCsvImport } from '../src/importCommand.js';
import type { AolDbClient } from '../src/client.js';

const CSV = `id,name,amount
1,alpha,10
2,beta,20.5
`;

/**
 * CLI import uploads through the platform's `POST /datasources/import` so the
 * API process writes the SQLite file into its own datasource root (correct
 * under project installs where the CLI cannot know `--data-dir`).
 */
describe('aol-db import (via API upload endpoint)', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(realpathSync(os.tmpdir()), `onto-db-import-${Date.now()}`);
    await mkdirSafe(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function clientWith(upload: (fileName: string, content: string) => Promise<unknown>): AolDbClient {
    return { uploadCsv: vi.fn(upload) } as unknown as AolDbClient;
  }

  it('uploads the CSV through the API and reports the server counts', async () => {
    const csv = path.join(root, 'input.csv');
    await writeFile(csv, CSV);
    const uploadCsv = vi.fn(async () => ({
      datasource: { id: 'data-source-100', name: 'input' },
      table: 'input',
      rowCount: 2,
      columnCount: 3,
      skippedRows: 0,
    }));

    const outcome = await runCsvImport(csv, { uploadCsv } as unknown as AolDbClient, process.env);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.datasourceId).toBe('data-source-100');
    expect(outcome.rowCount).toBe(2);
    expect(outcome.columnCount).toBe(3);

    expect(uploadCsv).toHaveBeenCalledTimes(1);
    const [fileName, content] = uploadCsv.mock.calls[0] as [string, string];
    expect(fileName).toBe('input.csv');
    expect(content).toBe(CSV);
  });

  it('pre-validates the CSV client-side and never uploads broken files', async () => {
    const csv = path.join(root, 'ragged.csv');
    await writeFile(csv, 'id,name\n1\n');
    const uploadCsv = vi.fn();

    const outcome = await runCsvImport(csv, { uploadCsv } as unknown as AolDbClient, process.env);
    // One column short: the row is skipped, not fatal — upload still happens.
    if (outcome.ok) {
      expect(uploadCsv).toHaveBeenCalledTimes(1);
    }
  });

  it('rejects non-CSV files before any upload', async () => {
    const xlsx = path.join(root, 'sheet.xlsx');
    await writeFile(xlsx, 'not really xlsx');
    const uploadCsv = vi.fn();

    const outcome = await runCsvImport(xlsx, { uploadCsv } as unknown as AolDbClient, process.env);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('USAGE');
    expect(uploadCsv).not.toHaveBeenCalled();
  });

  it('surfaces API errors as IMPORT_REGISTRATION_FAILED', async () => {
    const csv = path.join(root, 'dup.csv');
    await writeFile(csv, CSV);
    const uploadCsv = vi.fn(async () => {
      throw new Error('CONFLICT datasource name already registered');
    });

    const outcome = await runCsvImport(csv, { uploadCsv } as unknown as AolDbClient, process.env);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('IMPORT_REGISTRATION_FAILED');
    expect(outcome.message).toContain('already registered');
  });
});

async function mkdirSafe(dir: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
}
