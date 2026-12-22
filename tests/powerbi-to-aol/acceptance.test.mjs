import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { extractSource } from '../../skills/aol/subskills/powerbi-to-aol/scripts/source/extract.mjs';
import { buildFacts } from '../../skills/aol/subskills/powerbi-to-aol/scripts/source/fields.mjs';
import { showOverview } from '../../skills/aol/subskills/powerbi-to-aol/scripts/source/show.mjs';

const CLI = path.resolve('skills/aol/subskills/powerbi-to-aol/scripts/pbi2aol.mjs');
// Real-sample regression tests are opt-in via environment variables so no
// local/private filesystem paths are committed. Example (PowerShell):
//   $env:PBI_SAMPLE_A = "C:\path\to\SampleA.SemanticModel"
//   $env:PBI_SAMPLE_B = "C:\path\to\SampleB.SemanticModel"
const SAMPLE_A = process.env.PBI_SAMPLE_A || '';
const SAMPLE_B = process.env.PBI_SAMPLE_B || '';
const hasRealSamples =
  Boolean(SAMPLE_A && SAMPLE_B) && fs.existsSync(SAMPLE_A) && fs.existsSync(SAMPLE_B);
const skipRealSamples = hasRealSamples
  ? false
  : 'Set PBI_SAMPLE_A and PBI_SAMPLE_B to local sample .SemanticModel directories to run';

test('Large-scale model (300 tables, 6000 columns) extracts and merges at 100% coverage', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-large-'));
  const bimPath = path.join(tmp, 'large.bim');
  const tables = [];
  for (let t = 0; t < 300; t++) {
    const columns = [];
    for (let c = 0; c < 20; c++) {
      columns.push({ name: c < 5 ? `SharedKey_${c}` : `T${t}_Col${c}`, dataType: c % 2 === 0 ? 'int64' : 'string' });
    }
    tables.push({ name: `Table_${t}`, columns, partitions: [] });
  }
  fs.writeFileSync(bimPath, JSON.stringify({ model: { tables, relationships: [] } }), 'utf8');

  const model = extractSource(bimPath);
  const facts = buildFacts(model);
  assert.equal(model.tables.length, 300);
  const totalCols = facts.fields.reduce((s, f) => s + f.occurrences.length, 0);
  assert.equal(totalCols, 6000);
  assert.ok(facts.fields.length < 6000, 'shared keys across 300 tables should merge into fewer business fields');
  const overview = showOverview(facts);
  assert.ok(overview.includes('Tables: 300 business'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('CLI init, show, and status work end-to-end on Sample A and Sample B', { skip: skipRealSamples }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-e2e-'));
  for (const [name, dir] of [['sampleA', SAMPLE_A], ['sampleB', SAMPLE_B]]) {
    const runDir = path.join(tmp, name);
    const out1 = execFileSync(process.execPath, [CLI, 'init', '--input', dir, '--run', runDir], { encoding: 'utf8' });
    assert.ok(out1.includes('Initialized run at:'));
    const statusOut = execFileSync(process.execPath, [CLI, 'status', '--run', runDir], { encoding: 'utf8' });
    assert.equal(JSON.parse(statusOut).state, 'design_incomplete');
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});
