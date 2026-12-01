export const SEED = 20261118;

export const PLANT_NAME = '华东装配厂';
export const PLANNED_OUTPUT = 450;
export const SHIFT_SECONDS = 8 * 3600;

export const LINES = [
  { line_id: 'L1', line_name: '一号总装线' },
  { line_id: 'L2', line_name: '二号总装线' },
];

export const STATION_TEMPLATE = [
  { suffix: 'ST01', name: '上料', sequence_no: 1, is_paypoint: false, takt: 60, kind: 'main' },
  { suffix: 'ST02', name: '压装', sequence_no: 2, is_paypoint: false, takt: 60, kind: 'main' },
  { suffix: 'ST03', name: '拧紧', sequence_no: 3, is_paypoint: false, takt: 60, kind: 'main' },
  { suffix: 'ST04', name: '终检下线', sequence_no: 4, is_paypoint: true, takt: 60, kind: 'paypoint' },
  { suffix: 'ST05', name: '离线返修', sequence_no: 90, is_paypoint: false, takt: 300, kind: 'offline' },
];

export const WORKDAYS = [
  '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
  '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13',
];

export const SHIFT_TYPES = [
  { code: 'A', name: '早班', startHour: 8 },
  { code: 'B', name: '晚班', startHour: 16 },
];

export const STORY = {
  slowShift: 'L2-20261110-A',
  slowStation: 'L2-ST04',
  slowAfterCycle: 120,
  slowRange: [78, 95],
  idleStation: 'L2-ST05',
  idleDowntimeMinutes: 210,
  eventShifts: ['L2-20261109-A', 'L2-20261110-A', 'L2-20261110-B'],
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function shiftId(lineId, day, code) {
  return `${lineId}-${day.replaceAll('-', '')}-${code}`;
}

function timestamp(day, startHour, offsetSeconds) {
  const base = Date.parse(`${day}T00:00:00Z`) + startHour * 3600 * 1000;
  return new Date(base + offsetSeconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function paypointDurations(rng, availableSeconds, slow) {
  const durations = [];
  let used = 0;
  for (;;) {
    const isSlow = slow && durations.length >= STORY.slowAfterCycle;
    const d = isSlow ? randInt(rng, STORY.slowRange[0], STORY.slowRange[1]) : randInt(rng, 56, 61);
    if (used + d > availableSeconds) {
      return durations;
    }
    durations.push(d);
    used += d;
  }
}

function fixedCountDurations(rng, count, min, max) {
  return Array.from({ length: count }, () => randInt(rng, min, max));
}

function eventsFor(durations, downtimeMinutes, day, startHour, stationId, sid, nextId) {
  const gapAfter = Math.floor(durations.length / 2);
  const events = [];
  let offset = 0;
  durations.forEach((d, index) => {
    if (index === gapAfter) {
      offset += downtimeMinutes * 60;
    }
    events.push({
      cycle_id: nextId + index,
      station_id: stationId,
      shift_id: sid,
      started_at: timestamp(day, startHour, offset),
      duration_seconds: d,
    });
    offset += d;
  });
  return events;
}

export function buildDataset(seed = SEED) {
  const rng = mulberry32(seed);
  const lines = LINES.map((line) => ({ ...line, plant_name: PLANT_NAME }));
  const stations = [];
  for (const line of LINES) {
    for (const t of STATION_TEMPLATE) {
      stations.push({
        station_id: `${line.line_id}-${t.suffix}`,
        line_id: line.line_id,
        station_name: t.name,
        sequence_no: t.sequence_no,
        is_paypoint: t.is_paypoint,
      });
    }
  }

  const paypointTemplate = STATION_TEMPLATE.find((t) => t.kind === 'paypoint');
  const shifts = [];
  const stats = [];
  const events = [];
  for (const line of LINES) {
    for (const day of WORKDAYS) {
      for (const type of SHIFT_TYPES) {
        const sid = shiftId(line.line_id, day, type.code);
        shifts.push({
          shift_id: sid,
          line_id: line.line_id,
          shift_date: day,
          shift_type: type.name,
          planned_output: PLANNED_OUTPUT,
        });

        // The paypoint is simulated first: its cycle count bounds every main station on the line.
        const paypointId = `${line.line_id}-${paypointTemplate.suffix}`;
        const paypointDowntime = randInt(rng, 5, 20);
        const slow = sid === STORY.slowShift;
        const ppDurations = paypointDurations(rng, SHIFT_SECONDS - paypointDowntime * 60, slow);
        const lineCount = ppDurations.length;

        const rows = new Map();
        rows.set(paypointId, {
          station_id: paypointId,
          shift_id: sid,
          good_count: lineCount - randInt(rng, 1, 4),
          cycle_count: lineCount,
          cycle_seconds_total: sum(ppDurations),
          target_takt_seconds: paypointTemplate.takt,
          downtime_minutes: paypointDowntime,
        });
        if (paypointId === STORY.slowStation && STORY.eventShifts.includes(sid)) {
          events.push(
            ...eventsFor(ppDurations, paypointDowntime, day, type.startHour, paypointId, sid, events.length + 1),
          );
        }

        for (const t of STATION_TEMPLATE) {
          if (t.kind === 'paypoint') {
            continue;
          }
          const stationId = `${line.line_id}-${t.suffix}`;
          let count;
          let durations;
          let downtime;
          if (t.kind === 'main') {
            count = lineCount + randInt(rng, 0, 2);
            durations = fixedCountDurations(rng, count, 52, 58);
            downtime = randInt(rng, 0, 15);
          } else {
            count = randInt(rng, 4, 12);
            durations = fixedCountDurations(rng, count, 250, 310);
            downtime = stationId === STORY.idleStation && slow ? STORY.idleDowntimeMinutes : randInt(rng, 0, 30);
          }
          rows.set(stationId, {
            station_id: stationId,
            shift_id: sid,
            good_count: count - randInt(rng, 0, t.kind === 'main' ? 2 : 1),
            cycle_count: count,
            cycle_seconds_total: sum(durations),
            target_takt_seconds: t.takt,
            downtime_minutes: downtime,
          });
        }

        for (const t of STATION_TEMPLATE) {
          stats.push(rows.get(`${line.line_id}-${t.suffix}`));
        }
      }
    }
  }

  return { lines, stations, shifts, stats, events };
}
