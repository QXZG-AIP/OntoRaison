// Acceptance helper only. Call with a single session and skill revision.
// Host adapters supply only visible, successful responses in delivery order.
// A read carries a package-relative file and [one-based line, exact text] pairs.
// Strip transport framing, never replace a preview with a persisted file.
// A checkpoint carries a Map of required file -> source text and optional
// inclusive ranges. Call at the first write (including generators), then
// again before calculation. This does not inspect private host logs itself.
export function auditSkillReads(events) {
  const seen = new Map();
  const reports = [];
  for (const event of events) {
    if (event.type === 'read') {
      const { file, lines } = event;
      if (!seen.has(file)) seen.set(file, new Map());
      const returned = seen.get(file);
      for (const [n, text] of lines) {
        if (!Number.isSafeInteger(n) || n < 1 || typeof text !== 'string') {
          throw new Error('Invalid line in ' + file);
        }
        // A later overlapping page can begin with a partial line.
        if (!returned.has(n)) returned.set(n, new Set());
        returned.get(n).add(text);
      }
      continue;
    }
    if (event.type !== 'checkpoint') continue;
    if (!event.required?.size) throw new Error('Empty reading requirements');
    const missing = [];
    for (const [file, { source, ranges }] of event.required) {
      if (!source?.trim()) throw new Error('Empty source for ' + file);
      const lines = source.replace(/\r?\n$/, '').split(/\r?\n/);
      const needed = ranges ?? [[1, lines.length]];
      if (!needed.length) throw new Error('Empty ranges for ' + file);
      for (const [first, last] of needed) {
        if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
            first < 1 || first > last || last > lines.length) {
          throw new Error('Invalid required range for ' + file);
        }
        let start;
        for (let n = first; n <= last; n++) {
          if (!seen.get(file)?.get(n)?.has(lines[n - 1])) {
            start ??= n;
          } else if (start !== undefined) {
            missing.push({ file, first: start, last: n - 1 });
            start = undefined;
          }
        }
        if (start !== undefined) missing.push({ file, first: start, last });
      }
    }
    reports.push({ stage: event.stage, missing });
  }
  if (!reports.length) throw new Error('Missing execution checkpoint');
  return reports;
}
