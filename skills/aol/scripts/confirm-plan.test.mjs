import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(import.meta.dirname, 'confirm-plan.mjs');

/** Run the planner with a JSON file argument (or raw stdin) and capture output. */
function run(args, input) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', input });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Write `units` into a scratch file and run the planner against it. */
function runUnits(units) {
  const dir = mkdtempSync(path.join(tmpdir(), 'confirm-plan-'));
  const file = path.join(dir, 'input.json');
  writeFileSync(file, JSON.stringify({ units }), 'utf8');
  return run([file]);
}

/** Build a unit with explicit worth factors. */
function unit(unitId, { uncertainty, impactVisibility, reuse, affectsCurrent, tier } = {}) {
  const u = {
    unitId,
    anchor: { kind: 'metric', ref: unitId },
    statement: `${unitId} 的口径`,
    uncertainty,
    impactVisibility,
    reuse,
  };
  if (affectsCurrent !== undefined) u.affectsCurrent = affectsCurrent;
  if (tier !== undefined) u.tier = tier;
  return u;
}

test('worth factors split into the three tiers', () => {
  const result = runUnits([
    unit('h', { uncertainty: 0.9, impactVisibility: 0.9, reuse: 0.9 }), // 0.729 -> high
    unit('m', { uncertainty: 0.6, impactVisibility: 0.6, reuse: 0.6 }), // 0.216 -> medium
    unit('l', { uncertainty: 0.3, impactVisibility: 0.3, reuse: 0.3 }), // 0.027 -> low
  ]);
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(out.tiers, { h: 'high', m: 'medium', l: 'low' });
});

test('an explicit tier overrides the score-derived tier', () => {
  const result = runUnits([unit('h', { uncertainty: 0.9, impactVisibility: 0.9, reuse: 0.9, tier: 'low' })]);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(out.tiers, { h: 'low' });
  assert.deepEqual(out.skipped.map((u) => u.reason), ['low-tier']);
});

test('missing factors default to 0.5 and are clamped to 0~1', () => {
  const result = runUnits([
    unit('missing'), // all default 0.5 -> 0.125 -> low
    unit('clamped', { uncertainty: 5, impactVisibility: -1, reuse: 2 }), // -> 1 * 0 * 1 = 0 -> low
  ]);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(out.tiers, { missing: 'low', clamped: 'low' });
});

test('union pick raises the most impactful first and truncates to 3', () => {
  // A and C affect the current number; B and D do not. B has a higher score than A.
  const result = runUnits([
    unit('A', { uncertainty: 0.8, impactVisibility: 0.8, reuse: 0.8, affectsCurrent: true }), // 0.512
    unit('B', { uncertainty: 1, impactVisibility: 1, reuse: 1, affectsCurrent: false }), // 1.0
    unit('C', { uncertainty: 1, impactVisibility: 1, reuse: 1, affectsCurrent: true }), // 1.0
    unit('D', { uncertainty: 0.8, impactVisibility: 0.8, reuse: 0.8, affectsCurrent: false }), // 0.512
  ]);
  const out = JSON.parse(result.stdout);
  assert.deepEqual(out.dialogue.map((u) => u.unitId), ['C', 'A', 'B']);
  assert.deepEqual(out.list.map((u) => u.unitId), ['D']);
});

test('the active list is capped at 7 and the overflow is skipped', () => {
  const units = Array.from({ length: 12 }, (_, i) =>
    unit(`u${i}`, { uncertainty: 0.9, impactVisibility: 0.9, reuse: 0.9, affectsCurrent: true }),
  );
  const out = JSON.parse(runUnits(units).stdout);
  assert.equal(out.dialogue.length, 3);
  assert.equal(out.list.length, 7);
  assert.equal(out.skipped.length, 2);
  assert.deepEqual(out.skipped.map((u) => u.reason), ['list-limit', 'list-limit']);
});

test('low-tier units are skipped with reason low-tier', () => {
  const out = JSON.parse(
    runUnits([
      unit('keep', { uncertainty: 0.9, impactVisibility: 0.9, reuse: 0.9, affectsCurrent: true }),
      unit('drop', { uncertainty: 0.1, impactVisibility: 0.1, reuse: 0.1 }),
    ]).stdout,
  );
  assert.deepEqual(out.skipped.map((u) => [u.unitId, u.reason]), [['drop', 'low-tier']]);
});

test('a medium unit that is neither impactful nor most-uncertain stays on the list', () => {
  const decoys = Array.from({ length: 5 }, (_, i) =>
    unit(`d${i}`, { uncertainty: 0.95, impactVisibility: 0.95, reuse: 0.95 }),
  );
  const medium = unit('m1', { uncertainty: 0.6, impactVisibility: 0.6, reuse: 0.6 }); // 0.216, not in top batch
  const out = JSON.parse(runUnits([medium, ...decoys]).stdout);
  assert.equal(out.tiers.m1, 'medium');
  assert.ok(out.list.some((u) => u.unitId === 'm1'), 'm1 should sit on the list');
  assert.ok(!out.dialogue.some((u) => u.unitId === 'm1'), 'm1 should not be raised');
});

test('the same input yields identical output', () => {
  const units = [
    unit('a', { uncertainty: 0.7, impactVisibility: 0.8, reuse: 0.5, affectsCurrent: true }),
    unit('b', { uncertainty: 0.3, impactVisibility: 0.9, reuse: 0.4 }),
    unit('c', { uncertainty: 0.6, impactVisibility: 0.6, reuse: 0.6 }),
  ];
  const first = runUnits(units);
  const second = runUnits(units);
  assert.equal(first.status, 0);
  assert.equal(first.stdout, second.stdout);
});

test('input can be piped on stdin', () => {
  const input = JSON.stringify({ units: [unit('s', { uncertainty: 0.9, impactVisibility: 0.9, reuse: 0.9, affectsCurrent: true })] });
  const out = JSON.parse(run([], input).stdout);
  assert.deepEqual(out.tiers, { s: 'high' });
});

test('--help prints usage and exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node confirm-plan\.mjs/);
});

test('malformed JSON exits 2 with an error on stderr', () => {
  const result = run([], '{ not json');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^error: /);
});

test('a missing file exits 2', () => {
  const result = run([path.join(tmpdir(), 'does-not-exist-confirm-plan.json')]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^error: /);
});
