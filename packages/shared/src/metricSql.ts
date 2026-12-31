/**
 * Metric → read-only SQL, following the R3a recipe (facts already bound).
 *
 * This is a *trial-run* generator: the SQL it produces is deliberately simple —
 * one aggregate over the metric's facts table, grouped by the first dimension
 * when present — and is meant for the editor's "试算" button and the archive
 * re-run path, where a human confirms the numbers look sane. It is NOT the
 * analyzer's full multi-step planner: guidance-based filters and derived
 * expressions are the skill's job (`aol-virtual-abox` R3a/R3b), because they
 * need judgement.
 *
 * Node-only? No: the generator is pure string work. The web bundle may import
 * it freely — the trial-run button needs it in the browser.
 */

export type MetricSqlBindingTable = {
  /** Dot-path source, e.g. `erp.tables.purchase_orders`. */
  source: string;
  /** Resolved physical table name. */
  table: string;
  /** property → column map from `classBindings.<Class>.mappings`. */
  mappings: Record<string, string>;
};

export type MetricSqlInput = {
  metric: {
    name: string;
    /** Fact class names; the first bound one becomes the FROM table. */
    facts: string[];
    /** `Class` or `Class.prop` references. */
    dimensions: string[];
    /** date/datetime `Class.prop` time axes (AOL v0.11.0). */
    timeDimensions?: string[];
  };
  /** Aggregation to use; defaults to SUM. */
  aggregate?: 'SUM' | 'COUNT' | 'AVG' | 'MIN' | 'MAX';
  /** Numeric column to aggregate; required for non-COUNT aggregates. */
  measureColumn?: string;
  /** Class → binding table (already resolved to physical names). */
  tables: Record<string, MetricSqlBindingTable>;
  /** Cap on grouped rows; the server clamps again. */
  limit?: number;
};

export type MetricSqlResult =
  | { ok: true; sql: string; groupBy: string | null; factClass: string }
  | { ok: false; reason: 'NO_BOUND_FACT' | 'NO_MAPPING' | 'NO_MEASURE' };

const DEFAULT_LIMIT = 20;

function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Generates one R3a-style aggregate. The first fact class with a binding wins;
 * a class dimension reachable only through relationships is skipped here (R3b
 * territory), while `Class.prop` dimensions group directly on the mapped column.
 */
export function buildMetricSql(input: MetricSqlInput): MetricSqlResult {
  const factClass = input.metric.facts.find((name) => input.tables[name]);
  if (!factClass) {
    return { ok: false, reason: 'NO_BOUND_FACT' };
  }
  const table = input.tables[factClass];

  const aggregate = input.aggregate ?? 'SUM';
  const measureColumn = input.measureColumn;
  if (aggregate !== 'COUNT' && !measureColumn) {
    return { ok: false, reason: 'NO_MEASURE' };
  }
  if (measureColumn && !table.mappings[measureColumn]) {
    return { ok: false, reason: 'NO_MAPPING' };
  }

  const measure = aggregate === 'COUNT'
    ? 'COUNT(*)'
    : `${aggregate}(${quoteIdentifier(table.mappings[measureColumn as string])})`;
  const alias = aggregate === 'COUNT' ? 'count' : aggregate.toLowerCase();

  // `Class.prop` dimensions and time axes that map on this fact table group directly.
  const groupDimensions = [...input.metric.dimensions, ...(input.metric.timeDimensions ?? [])]
    .map((reference) => {
      const dot = reference.indexOf('.');
      if (dot <= 0) {
        return null;
      }
      const owner = reference.slice(0, dot);
      if (owner !== factClass) {
        return null;
      }
      const property = reference.slice(dot + 1);
      const column = table.mappings[property];
      return column ? { reference, column } : null;
    })
    .filter((entry): entry is { reference: string; column: string } => entry !== null);

  const selectParts = groupDimensions.length > 0
    ? [
        ...groupDimensions.map((entry) => `${quoteIdentifier(entry.column)} AS ${quoteIdentifier(entry.reference)}`),
        `${measure} AS ${quoteIdentifier(alias)}`,
      ]
    : [`${measure} AS ${quoteIdentifier(alias)}`];

  const groupClause = groupDimensions.length > 0
    ? ` GROUP BY ${groupDimensions.map((entry) => quoteIdentifier(entry.column)).join(', ')}`
    : '';
  const orderClause = groupDimensions.length > 0
    ? ` ORDER BY ${quoteIdentifier(groupDimensions[0].column)}`
    : '';
  const sql = `SELECT ${selectParts.join(', ')} FROM ${quoteIdentifier(table.table)}${groupClause}${orderClause} LIMIT ${input.limit ?? DEFAULT_LIMIT};`;

  return {
    ok: true,
    sql,
    groupBy: groupDimensions.length > 0 ? groupDimensions.map((entry) => entry.reference).join(', ') : null,
    factClass,
  };
}