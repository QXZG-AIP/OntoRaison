import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractSource } from './extract.mjs';
import { parseDax } from './dax.mjs';
import { parseMQuery, extractSqlObjects } from './m.mjs';
import { buildFacts } from './fields.mjs';
import { showOverview, showTable, showField } from './show.mjs';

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

test('parseDax extracts table/column refs, measure refs, USERELATIONSHIP, and whitelist AST', () => {
  const res = parseDax("DIVIDE(SUM('Sales Orders'[Amount]), COUNTROWS(Orders))");
  assert.deepEqual(res.columnRefs, [{ table: 'Sales Orders', column: 'Amount' }]);
  assert.ok(res.tableRefs.includes('Orders'));
  assert.equal(res.ast?.op, 'divide');

  const res2 = parseDax('CALCULATE([Total Sales], USERELATIONSHIP(Orders[ShipDate], Dates[Date]))');
  assert.ok(res2.measureRefs.includes('Total Sales'));
  assert.equal(res2.useRelationships.length, 1);
});

test('parseMQuery extracts connector, native SQL, physical objects, and column renames', () => {
  const m = `let
    Source = Odbc.Query("dsn=clickhouse_prod;Server=10.1.2.3;Database=dw", "SELECT a.asin, b.title FROM ods.ad_daily a LEFT JOIN dim.product b ON a.asin = b.asin"),
    Renamed = Table.RenameColumns(Source, {{"asin", "ASIN"}, {"title", "商品标题"}})
  in
    Renamed`;
  const parsed = parseMQuery(m);
  assert.equal(parsed.connector, 'Odbc.Query');
  assert.equal(parsed.dialectHint, 'clickhouse');
  assert.ok(parsed.nativeSql.includes('FROM ods.ad_daily'));
  assert.deepEqual(parsed.objects.sort(), ['dim.product', 'ods.ad_daily']);
  assert.deepEqual(parsed.renames, [
    { from: 'asin', to: 'ASIN' },
    { from: 'title', to: '商品标题' },
  ]);
});

test('extractSqlObjects ignores CTE names and extracts physical tables', () => {
  const sql = `WITH cte AS (SELECT id FROM ods.raw_orders)
    SELECT * FROM cte JOIN dim.customers c ON cte.id = c.id`;
  assert.deepEqual(extractSqlObjects(sql).sort(), ['dim.customers', 'ods.raw_orders']);
});

test('buildFacts folds auto date tables, merges cross-table fields, and supports show queries', { skip: skipRealSamples }, () => {
  for (const [label, dir] of [['A', SAMPLE_A], ['B', SAMPLE_B]]) {
    const model = extractSource(dir);
    const facts = buildFacts(model);

    // All business columns must belong to a business field
    const totalBizCols = facts.tables.filter((t) => !t.folded).reduce((s, t) => s + t.columns.length, 0);
    const coveredCols = facts.fields.reduce((s, f) => s + f.occurrences.length, 0);
    assert.equal(coveredCols, totalBizCols, `${label}: every business column must be in a business field`);

    // Auto date tables folded
    assert.ok(facts.foldedTables.length > 0, `${label}: should fold auto date tables`);

    // External partitions must either locate physical objects or be explicitly marked unresolved
    for (const p of facts.partitions) {
      if (p.kind === 'external') {
        assert.ok(p.objects.length > 0 || p.unresolvedReason, `${label}: partition ${p.table} must have objects or unresolvedReason`);
      }
    }

    const overview = showOverview(facts);
    assert.ok(overview.includes('Tables:'));
    const firstBizTable = facts.tables.find((t) => !t.folded);
    assert.ok(showTable(facts, firstBizTable.name).includes(firstBizTable.name));
    assert.ok(showField(facts, facts.fields[0].name).includes(facts.fields[0].name));
  }
});
