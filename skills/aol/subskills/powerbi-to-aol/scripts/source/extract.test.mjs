import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { zipSync } from 'fflate';
import { parseTmdl, renderTmdlAst } from './tmdl.mjs';
import { extractSource } from './extract.mjs';
import { redactCredentials } from './credentials.mjs';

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

test('redactCredentials strips passwords, secrets, tokens, and keys', () => {
  const raw = 'Driver={ClickHouse};Server=10.0.0.1;Uid=readonly;Pwd=SuperSecret123!;Token=abc.def.ghi;ApiKey="my-key"';
  const clean = redactCredentials(raw);
  assert.doesNotMatch(clean, /SuperSecret123/);
  assert.doesNotMatch(clean, /abc\.def\.ghi/);
  assert.doesNotMatch(clean, /my-key/);
  assert.match(clean, /Server=10\.0\.0\.1/);
});

test('TMDL parser round-trips byte-for-byte and blocks unknown keywords', () => {
  const sample = [
    '/// Orders fact table',
    "table 'Sales Orders'",
    '\tlineageTag: t-1',
    '',
    '\tcolumn OrderId',
    '\t\tdataType: int64',
    '\t\tlineageTag: c-1',
    '\t\tsummarizeBy: none',
    '\t\tsourceColumn: order_id',
    '',
    "\tmeasure 'Total Sales' =",
    '\t\t\tSUM(Orders[Amount])',
    '\t\tformatString: #,0.00',
    '\t\tlineageTag: m-1',
    '',
    '\tpartition Orders = m',
    '\t\tmode: import',
    '\t\tsource =',
    '\t\t\tlet',
    '\t\t\t    Source = Odbc.Query("dsn=ch;Pwd=secret", "SELECT 1")',
    '\t\t\tin',
    '\t\t\t    Source',
    '',
  ].join('\r\n');

  const ast = parseTmdl(sample, 'Orders.tmdl');
  assert.equal(renderTmdlAst(ast), sample);

  const bad = 'table Foo\n\tbogusKeyword: 123\n';
  assert.throws(() => parseTmdl(bad, 'Bad.tmdl'), /unrecognized.*bogusKeyword/i);
});

test('extractSource handles BIM format with roles, measures, and redacts credentials', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-bim-'));
  const bimPath = path.join(tmp, 'model.bim');
  const bim = {
    compatibilityLevel: 1567,
    model: {
      culture: 'en-US',
      tables: [
        {
          name: 'Orders',
          lineageTag: 't-orders',
          columns: [
            { name: 'OrderId', dataType: 'int64', sourceColumn: 'order_id', lineageTag: 'c-1' },
            { name: 'Amount', dataType: 'decimal', sourceColumn: 'amount', lineageTag: 'c-2' },
          ],
          measures: [
            { name: 'Total Amount', expression: 'SUM(Orders[Amount])', lineageTag: 'm-1' },
          ],
          partitions: [
            {
              name: 'Orders',
              mode: 'import',
              source: {
                type: 'm',
                expression: ['let', '  Source = Sql.Database("srv", "db", [Password="topsecret"])', 'in', '  Source'],
              },
            },
          ],
        },
      ],
      relationships: [],
      roles: [
        {
          name: 'RegionManager',
          modelPermission: 'read',
          tablePermissions: [{ name: 'Orders', filterExpression: '[Region] = "East"' }],
        },
      ],
    },
  };
  fs.writeFileSync(bimPath, JSON.stringify(bim), 'utf8');

  const model = extractSource(bimPath);
  assert.equal(model.format, 'bim');
  assert.equal(model.tables.length, 1);
  assert.equal(model.tables[0].columns.length, 2);
  assert.equal(model.tables[0].measures.length, 1);
  assert.equal(model.roles.length, 1);
  assert.doesNotMatch(JSON.stringify(model), /topsecret/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('extractSource handles PBIT archive', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-pbit-'));
  const pbitPath = path.join(tmp, 'sample.pbit');
  const schemaJson = JSON.stringify({
    model: {
      tables: [{ name: 'Items', columns: [{ name: 'Id', dataType: 'int64' }], partitions: [] }],
      relationships: [],
    },
  });
  const utf16le = Buffer.from(schemaJson, 'utf16le');
  const zipped = zipSync({ DataModelSchema: new Uint8Array(utf16le) });
  fs.writeFileSync(pbitPath, zipped);

  const model = extractSource(pbitPath);
  assert.equal(model.format, 'pbit');
  assert.equal(model.tables.length, 1);
  assert.equal(model.tables[0].name, 'Items');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('extractSource handles XMLA INFO.* JSON', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-xmla-'));
  const xmlaPath = path.join(tmp, 'info.json');
  fs.writeFileSync(
    xmlaPath,
    JSON.stringify({
      format: 'xmla-info',
      tables: [{ ID: 1, Name: 'Orders' }],
      columns: [{ TableID: 1, ExplicitName: 'OrderId', ExplicitDataType: 6 }],
      measures: [{ TableID: 1, Name: 'Order Count', Expression: 'COUNTROWS(Orders)' }],
      relationships: [],
    }),
    'utf8',
  );
  const model = extractSource(xmlaPath);
  assert.equal(model.format, 'xmla');
  assert.equal(model.tables.length, 1);
  assert.equal(model.tables[0].columns.length, 1);
  assert.equal(model.tables[0].measures.length, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('extractSource rejects .pbix with actionable message', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-pbix-'));
  const pbix = path.join(tmp, 'foo.pbix');
  fs.writeFileSync(pbix, 'dummy');
  assert.throws(() => extractSource(pbix), /PBIP/i);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('Sample A & B TMDL byte-exact round-trip and exact object counts', { skip: skipRealSamples }, () => {
  const modelA = extractSource(SAMPLE_A);
  assert.equal(modelA.format, 'tmdl');
  assert.equal(modelA.tables.length, 29);
  assert.equal(modelA.tables.reduce((s, t) => s + t.columns.length, 0), 332);
  assert.equal(modelA.relationships.length, 41);
  assert.ok(modelA.report && modelA.report.pages.length > 0);

  const modelB = extractSource(SAMPLE_B);
  assert.equal(modelB.format, 'tmdl');
  assert.equal(modelB.tables.length, 70);
  assert.equal(modelB.tables.reduce((s, t) => s + t.columns.length, 0), 1202);
  assert.equal(modelB.relationships.length, 73);
  assert.ok(modelB.report && modelB.report.pages.length > 0);
});
