import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createPlatformClient } from './api.mjs';
import { threeWayMergeYaml } from './merge.mjs';
import { publishOntologyPhase1 } from './publish.mjs';
import { checkDatasourceReadiness } from '../bind/readiness.mjs';

test('createPlatformClient enforces endpoint allow-list and forbids /apply or instance endpoints', async () => {
  const client = createPlatformClient({ baseUrl: 'http://127.0.0.1:9', fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  await assert.rejects(() => client._request('POST', '/api/ontologies/1/apply'), /forbidden|not allowed/i);
  await assert.rejects(() => client._request('POST', '/api/instances/upload'), /forbidden|not allowed/i);
});

test('threeWayMergeYaml auto-merges disjoint changes and preserves remote on conflict with TODO', () => {
  const base = 'ontology: Demo\nversion: 0.1.0\nclasses:\n  A:\n    description: baseA\n    properties:\n      id: { type: integer }\n';
  const local = 'ontology: Demo\nversion: 0.1.0\nclasses:\n  A:\n    description: localA\n    properties:\n      id: { type: integer }\n  B:\n    description: localB\n    properties:\n      id: { type: integer }\n';
  const remote = 'ontology: Demo\nversion: 0.1.0\nclasses:\n  A:\n    description: userEditedA\n    properties:\n      id: { type: integer }\n';

  const res = threeWayMergeYaml(base, local, remote);
  assert.equal(res.merged.classes.A.description, 'userEditedA');
  assert.equal(res.merged.classes.B.description, 'localB');
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0].on, 'classes.A');
});

test('publishOntologyPhase1 is idempotent and does not duplicate ontology on retry', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pbi2aol-pub-'));
  const publishPath = path.join(tmp, 'publish.json');

  const store = new Map();
  let nextId = 1;
  let syncedUnits = null;
  const mockClient = {
    async listOntologies() { return [...store.values()]; },
    async createOntology(body) {
      const id = `ont_${nextId++}`;
      const rec = { id, revision: 1, ...body };
      store.set(id, rec);
      return rec;
    },
    async getOntology(id) { return store.get(id); },
    async updateOntology(id, body) {
      const cur = store.get(id);
      const rec = { ...cur, ...body, revision: cur.revision + 1 };
      store.set(id, rec);
      return rec;
    },
    async publishVersion(id, body) {
      const cur = store.get(id);
      return { id: 'ver_1', ontologyId: id, version: body.version, revision: cur.revision };
    },
    async putConfirmations(id, body) {
      syncedUnits = { id, ...body };
      return { confirmations: body.units, summary: { total: body.units.length, confirmed: 0, pending: body.units.length, byAnchor: [] } };
    },
  };

  const yaml = 'ontology: SalesDomain\nversion: 0.1.0\nclasses:\n  Order:\n    properties:\n      id: { type: integer }\n';
  const confirmations = [
    { unitId: 'T-001', anchor: { kind: 'class', ref: 'Order' }, statement: '订单口径待确认', status: 'inferred', worth: { tier: 'high' } },
  ];
  const r1 = await publishOntologyPhase1({
    client: mockClient,
    publishPath,
    ontologyKey: 'sales-domain',
    displayName: '销售订单本体',
    yaml,
    version: '0.1.0',
    confirmations,
  });
  assert.equal(r1.ontologyId, 'ont_1');
  assert.equal(r1.confirmationsSynced, 1);
  assert.equal(syncedUnits.units.length, 1);
  assert.equal(store.size, 1);

  // Repeat publish with same content & confirmations -> idempotent, still 1 ontology
  const r2 = await publishOntologyPhase1({
    client: mockClient,
    publishPath,
    ontologyKey: 'sales-domain',
    displayName: '销售订单本体',
    yaml,
    version: '0.1.0',
    confirmations,
  });
  assert.equal(r2.ontologyId, 'ont_1');
  assert.equal(r2.skipped, true);
  assert.equal(store.size, 1);

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('checkDatasourceReadiness returns waiting_datasource when missing and ready when matched', async () => {
  const blueprint = {
    datasources: [
      { id: 'ds_1', connector: 'Odbc.Query', dialect: 'clickhouse', hints: { server: '10.0.0.1', database: 'rs_dw' }, objects: ['rs_dw.orders'] },
    ],
  };

  const emptyClient = {
    async listDatasources() { return []; },
  };
  const rWait = await checkDatasourceReadiness(emptyClient, blueprint);
  assert.equal(rWait.status, 'waiting_datasource');
  assert.equal(rWait.missing.length, 1);

  const okClient = {
    async listDatasources() { return [{ id: 'pds_1', type: 'clickhouse', name: 'ch_prod', database: 'rs_dw' }]; },
    async testDatasource() { return { ok: true }; },
    async getDatasourceSchema() { return { tables: [{ name: 'rs_dw.orders', columns: [{ name: 'id', type: 'Int64' }] }] }; },
    async queryDatasource() { return { rows: [{ ok: 1 }] }; },
  };
  const rOk = await checkDatasourceReadiness(okClient, blueprint);
  assert.equal(rOk.status, 'ready');
  assert.equal(rOk.matched.ds_1.platformId, 'pds_1');
});
