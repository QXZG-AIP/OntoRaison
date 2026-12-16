/**
 * In-memory query audit ring.
 *
 * The open-source build has no auth on the read-only SQL endpoint and the
 * development guide defers access control to the network boundary — but even a
 * trusted LAN wants to answer "what ran against this datasource, when, and how
 * many rows came back". This keeps the last {@link QUERY_LOG_CAPACITY} entries
 * per process: cheap, no schema, and honest about the fact that it resets on
 * restart. A deployment that needs durable audit rows should store them at the
 * gateway instead.
 */

export type QueryLogEntry = {
  /** ISO timestamp of when the statement finished (success or failure). */
  at: string;
  datasourceId: string;
  datasourceName: string;
  /** The statement as sent, truncated to keep the ring predictable. */
  sql: string;
  /** Row count on success; null when the statement failed. */
  rowCount: number | null;
  durationMs: number;
  /** Error code + message when the execution failed. */
  error?: string;
};

export const QUERY_LOG_CAPACITY = 200;
const SQL_LOG_MAX_CHARS = 500;
const NAME_LOG_MAX_CHARS = 120;

const ring: QueryLogEntry[] = [];

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

export function recordQuery(entry: {
  datasourceId: string;
  datasourceName: string;
  sql: string;
  rowCount: number | null;
  durationMs: number;
  error?: string;
}): void {
  ring.push({
    at: new Date().toISOString(),
    datasourceId: entry.datasourceId,
    datasourceName: clip(entry.datasourceName, NAME_LOG_MAX_CHARS),
    sql: clip(entry.sql, SQL_LOG_MAX_CHARS),
    rowCount: entry.rowCount,
    durationMs: Math.round(entry.durationMs),
    ...(entry.error ? { error: clip(entry.error, SQL_LOG_MAX_CHARS) } : {}),
  });
  if (ring.length > QUERY_LOG_CAPACITY) {
    ring.splice(0, ring.length - QUERY_LOG_CAPACITY);
  }
}

/** Newest first; optional filter by datasource id. */
export function readQueryLog(datasourceId?: string): QueryLogEntry[] {
  const rows = datasourceId
    ? ring.filter((entry) => entry.datasourceId === datasourceId)
    : ring;
  return [...rows].reverse();
}

/** Test hook: empties the ring so specs start from a known state. */
export function resetQueryLog(): void {
  ring.length = 0;
}