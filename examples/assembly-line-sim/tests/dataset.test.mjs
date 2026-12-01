import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANNED_OUTPUT, SHIFT_SECONDS, STORY, buildDataset, mulberry32 } from '../scripts/dataset.mjs';

const ds = buildDataset();
const paypoints = new Set(ds.stations.filter((s) => s.is_paypoint).map((s) => s.station_id));
const offline = new Set(ds.stations.filter((s) => s.sequence_no >= 90).map((s) => s.station_id));
const avgTakt = (row) => row.cycle_seconds_total / row.cycle_count;
const isSlowRow = (row) => row.station_id === STORY.slowStation && row.shift_id === STORY.slowShift;

test('mulberry32 is deterministic for a seed', () => {
  const a = mulberry32(1);
  const b = mulberry32(1);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test('buildDataset returns identical data on every call', () => {
  assert.equal(JSON.stringify(buildDataset()), JSON.stringify(ds));
});

test('dataset has the documented size', () => {
  assert.equal(ds.lines.length, 2);
  assert.equal(ds.stations.length, 10);
  assert.equal(ds.shifts.length, 40);
  assert.equal(ds.stats.length, 200);
  assert.ok(ds.events.length > 1000 && ds.events.length < 1600, `events: ${ds.events.length}`);
});

test('each line has exactly one paypoint station', () => {
  for (const line of ds.lines) {
    const count = ds.stations.filter((s) => s.line_id === line.line_id && s.is_paypoint).length;
    assert.equal(count, 1, line.line_id);
  }
});

test('only the slow shift misses planned output at the paypoint', () => {
  const below = ds.stats
    .filter((r) => paypoints.has(r.station_id) && r.good_count < PLANNED_OUTPUT)
    .map((r) => r.shift_id);
  assert.deepEqual(below, [STORY.slowShift]);
});

test('the slow paypoint runs well over takt while other main stations stay within 105%', () => {
  const slow = ds.stats.find(isSlowRow);
  assert.ok(avgTakt(slow) > slow.target_takt_seconds * 1.2, `slow avg ${avgTakt(slow)}`);
  for (const row of ds.stats) {
    if (isSlowRow(row) || offline.has(row.station_id)) {
      continue;
    }
    assert.ok(avgTakt(row) <= row.target_takt_seconds * 1.05, `${row.station_id} ${row.shift_id}`);
  }
});

test('the decoy is the only long downtime and it is not a paypoint', () => {
  const decoy = ds.stats.find((r) => r.station_id === STORY.idleStation && r.shift_id === STORY.slowShift);
  assert.equal(decoy.downtime_minutes, STORY.idleDowntimeMinutes);
  assert.equal(paypoints.has(STORY.idleStation), false);
  for (const row of ds.stats) {
    if (row === decoy) {
      continue;
    }
    assert.ok(row.downtime_minutes <= 30, `${row.station_id} ${row.shift_id} ${row.downtime_minutes}`);
  }
});

test('cycle events exist only for the story shifts and match their summary rows', () => {
  const groups = new Map();
  for (const e of ds.events) {
    const key = `${e.station_id}|${e.shift_id}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  assert.deepEqual(
    [...groups.keys()].sort(),
    STORY.eventShifts.map((sid) => `${STORY.slowStation}|${sid}`).sort(),
  );
  for (const [key, events] of groups) {
    const [stationId, shiftId] = key.split('|');
    const row = ds.stats.find((r) => r.station_id === stationId && r.shift_id === shiftId);
    assert.equal(events.length, row.cycle_count, key);
    assert.equal(events.reduce((t, e) => t + e.duration_seconds, 0), row.cycle_seconds_total, key);
    const shift = ds.shifts.find((s) => s.shift_id === shiftId);
    const startHour = shift.shift_type === '早班' ? 8 : 16;
    const shiftStart = Date.parse(`${shift.shift_date}T00:00:00Z`) + startHour * 3600_000;
    const last = events.at(-1);
    const lastEnd = Date.parse(`${last.started_at.replace(' ', 'T')}Z`) + last.duration_seconds * 1000;
    assert.ok(lastEnd <= shiftStart + SHIFT_SECONDS * 1000, key);
  }
});

test('cycle ids are unique and sequential from 1', () => {
  assert.deepEqual(
    ds.events.map((e) => e.cycle_id),
    ds.events.map((_, i) => i + 1),
  );
});
