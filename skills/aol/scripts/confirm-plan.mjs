#!/usr/bin/env node
/**
 * Deterministic planner for ontology caliber-confirmation units.
 *
 * Each "口径单元" is one judgement that changes a business result. This script
 * scores a batch of them and decides which belong in the current dialogue
 * (<= 3), which stay on the quiet list (<= 7) and which are skipped.
 *
 * Usage:
 *   node confirm-plan.mjs <input.json>      # or pipe the JSON on stdin
 *   node confirm-plan.mjs --help
 *
 * Input (JSON): { units: [ { unitId, anchor, statement,
 *                            uncertainty?, impactVisibility?, reuse?,
 *                            affectsCurrent?, tier? }, ... ] }
 * Output (JSON on stdout): { tiers, dialogue, list, skipped }
 *
 * Exit codes:
 *   0  plan produced (or --help printed)
 *   2  bad usage, unreadable input, or malformed JSON
 */
import { readFileSync } from 'node:fs';

/** Most units the dialogue may raise in one round. */
const DIALOGUE_LIMIT = 3;
/** Most active units the quiet list may hold. */
const LIST_LIMIT = 7;
/** Size of the "most uncertain" batch drawn into the candidate set. */
const UNCERTAIN_BATCH_SIZE = 5;
/** Factor used when a worth factor is missing or not a finite number. */
const DEFAULT_FACTOR = 0.5;
const HIGH_THRESHOLD = 0.5;
const MEDIUM_THRESHOLD = 0.2;
const TIERS = new Set(['high', 'medium', 'low']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Missing/non-numeric factors fall back to the default; numbers are clamped to 0~1. */
function factor(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_FACTOR;
  }
  return Math.min(1, Math.max(0, value));
}

/** Explicit `tier` overrides the score-derived tier. */
function tierFor(score, override) {
  if (TIERS.has(override)) {
    return override;
  }
  if (score >= HIGH_THRESHOLD) {
    return 'high';
  }
  if (score >= MEDIUM_THRESHOLD) {
    return 'medium';
  }
  return 'low';
}

function fail(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

function usage() {
  return [
    'Usage: node confirm-plan.mjs [<input.json>]',
    '',
    'Reads { units: [...] } from a file or stdin, scores each unit by',
    'uncertainty * impactVisibility * reuse, then plans which units to raise in',
    'the dialogue and which to keep on the list. Writes { tiers, dialogue, list,',
    'skipped } as JSON on stdout.',
    '',
    'Options:',
    '  -h, --help   Show this help.',
  ].join('\n');
}

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    return { help: true, file: undefined };
  }
  const unknown = argv.find((arg) => arg.startsWith('-'));
  if (unknown) {
    fail(`unknown option ${unknown}`);
  }
  if (argv.length > 1) {
    fail('expected at most one file argument');
  }
  return { help: false, file: argv[0] };
}

function readUnits(file) {
  let text;
  if (file) {
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      fail(`cannot read ${file}: ${error.message}`);
    }
  } else {
    try {
      text = readFileSync(0, 'utf8');
    } catch (error) {
      fail(`cannot read stdin: ${error.message}`);
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`invalid JSON: ${error.message}`);
  }
  if (!isPlainObject(parsed)) {
    fail('input must be a JSON object');
  }
  if (!Array.isArray(parsed.units)) {
    fail('input.units must be an array');
  }
  parsed.units.forEach((unit, index) => {
    if (!isPlainObject(unit)) {
      fail(`units[${index}] must be an object`);
    }
  });
  return parsed.units;
}

function plan(units) {
  const enriched = units.map((unit, index) => {
    const uncertainty = factor(unit.uncertainty);
    const impactVisibility = factor(unit.impactVisibility);
    const reuse = factor(unit.reuse);
    const score = uncertainty * impactVisibility * reuse;
    return { unit, index, uncertainty, score, tier: tierFor(score, unit.tier) };
  });

  // "最没把握的一批" = the UNCERTAIN_BATCH_SIZE units with the highest uncertainty.
  const batch = new Set(
    [...enriched]
      .sort((a, b) => b.uncertainty - a.uncertainty || a.index - b.index)
      .slice(0, UNCERTAIN_BATCH_SIZE)
      .map((e) => e.index),
  );

  // Only worth-confirming units (high/medium) are eligible; low never reaches the
  // dialogue nor the list.
  const worth = (e) => e.tier === 'high' || e.tier === 'medium';
  const affects = (e) => e.unit.affectsCurrent === true;
  const candidate = (e) => affects(e) || batch.has(e.index);
  // "既影响又没把握优先"，其后按给分从高到低；同分保持输入顺序。
  const priority = (e) => (affects(e) && batch.has(e.index) ? 1 : 0);
  const byPriority = (a, b) => priority(b) - priority(a) || b.score - a.score || a.index - b.index;
  const byScore = (a, b) => b.score - a.score || a.index - b.index;

  const dialogue = enriched
    .filter((e) => worth(e) && candidate(e))
    .sort(byPriority)
    .slice(0, DIALOGUE_LIMIT);
  const raised = new Set(dialogue.map((e) => e.index));

  const listPool = enriched
    .filter((e) => worth(e) && !raised.has(e.index))
    .sort(byScore);
  const list = listPool.slice(0, LIST_LIMIT);
  const overflow = listPool.slice(LIST_LIMIT);
  const low = enriched.filter((e) => e.tier === 'low');

  const toItem = (e, reason) => {
    const item = { ...e.unit, score: e.score, tier: e.tier };
    if (reason) {
      item.reason = reason;
    }
    return item;
  };

  const tiers = {};
  for (const e of enriched) {
    tiers[e.unit.unitId] = e.tier;
  }

  return {
    tiers,
    dialogue: dialogue.map((e) => toItem(e)),
    list: list.map((e) => toItem(e)),
    skipped: [
      ...low.map((e) => toItem(e, 'low-tier')),
      ...overflow.map((e) => toItem(e, 'list-limit')),
    ],
  };
}

function main() {
  const { help, file } = parseArgs(process.argv.slice(2));
  if (help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const units = readUnits(file);
  process.stdout.write(`${JSON.stringify(plan(units), null, 2)}\n`);
}

main();
