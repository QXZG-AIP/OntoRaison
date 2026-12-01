import type {
  DatasourceSummary,
  DbObjectName,
  DbTableColumn,
  TestConnectionResult,
} from './types.js';

const COLUMN_GAP = '  ';

function isWideCodePoint(code: number): boolean {
  return (
    code >= 0x1100 &&
    (code <= 0x115f ||
      code === 0x2329 ||
      code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1f64f) ||
      (code >= 0x1f900 && code <= 0x1f9ff) ||
      (code >= 0x20000 && code <= 0x3fffd))
  );
}

/** Terminal column width: CJK / full-width code points take two cells. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    width += isWideCodePoint(code) ? 2 : 1;
  }
  return width;
}

function padRight(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - displayWidth(text)));
}

export function formatObjectLines(items: DbObjectName[]): string[] {
  return items.map((item) =>
    item.namespace === '' ? item.name : `${item.namespace}.${item.name}`,
  );
}

export function formatColumnLines(columns: DbTableColumn[]): string[] {
  return columns.map((column) => {
    const type = column.type === '' ? 'UNKNOWN' : column.type;
    let line = `${column.name}: ${type}`;
    if (column.nullable === false) {
      line += ' NOT NULL';
    }
    if (column.primary) {
      line += ' (PK)';
    }
    return line;
  });
}

function endpointOf(item: DatasourceSummary): string {
  const { host, port, database } = item.connection;
  if (host !== undefined && host !== '') {
    return `${host}:${port ?? ''}/${database ?? ''}`;
  }
  return database ?? '';
}

export function formatConnectionLines(items: DatasourceSummary[]): string[] {
  return items.map((item) => {
    const parts = [item.name, item.dbtype];
    if (item.status !== undefined && item.status !== '') {
      parts.push(item.status);
    }
    const endpoint = endpointOf(item);
    if (endpoint !== '') {
      parts.push(endpoint);
    }
    return parts.join(COLUMN_GAP);
  });
}

export function formatTestResult(result: TestConnectionResult): string {
  if (!result.ok) {
    return `failed: ${result.message}`;
  }
  return result.latencyMs === undefined ? 'ok' : `ok (${result.latencyMs}ms)`;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

export function formatRowsAsTable(
  columns: { name: string }[],
  rows: Record<string, unknown>[],
): string {
  if (rows.length === 0) {
    return '0 rows';
  }
  const headers = columns.map((column) => column.name);
  const cells = rows.map((row) => headers.map((header) => cellText(row[header])));
  const widths = headers.map((header, index) =>
    Math.max(
      displayWidth(header),
      ...cells.map((row) => displayWidth(row[index])),
    ),
  );
  const render = (values: string[]): string =>
    values.map((value, index) => padRight(value, widths[index])).join(COLUMN_GAP);

  const lines = [
    render(headers),
    widths.map((width) => '-'.repeat(width)).join(COLUMN_GAP),
    ...cells.map(render),
  ];
  lines.push(`${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`);
  return lines.join('\n');
}
