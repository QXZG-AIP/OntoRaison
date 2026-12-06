import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { loadAolFile } from '@ontology/aol-validator';
import { selectedLabels } from './pet.mjs';
import { checkout } from './pet-launch.mjs';
import { releaseAsset, verifyPackage } from './openpets-install.mjs';

const erp = path.join(checkout, 'skills/aol-virtual-abox/references/erp.aol.yaml');
const terms = ['classes.PurchaseOrder', 'relationships.suppliedBy', 'classes.Supplier'];
const labels = ['采购订单', '供货关系', '供应商'];

test('desktop installers select the published Windows and macOS packages and reject a bad digest', async () => {
  assert.match(releaseAsset('win32', 'x64').name, /win-x64-setup\.exe$/);
  assert.deepEqual(releaseAsset('win32', 'arm64'), releaseAsset('win32', 'x64'));
  for (const arch of ['x64', 'arm64']) {
    const asset = releaseAsset('darwin', arch);
    assert.ok(asset.name.endsWith('mac-' + arch + '.zip'));
    assert.match(asset.digest, /^[a-f0-9]{64}$/);
  }
  await assert.rejects(verifyPackage(erp, releaseAsset('win32', 'x64').digest), /SHA-256/);
});

test('display names come only from selected definitions, in query order', () => {
  const doc = loadAolFile(erp);
  assert.deepEqual(selectedLabels(doc, [...terms, ...terms, 'classes.missing', 'properties.name', 'classes.__proto__']), labels);
  assert.deepEqual(selectedLabels(doc, ['classes.ActiveOrder']), ['ActiveOrder']);
});

async function waitUntil(predicate, description) {
  const deadline = Date.now() + 12_000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, description);
    await delay(50);
  }
}

test('desktop startup, nonblocking entity delivery, offline and reconnect use the local OpenPets protocol', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'raison-pet-test-'));
  const scripts = path.join(root, 'scripts');
  mkdirSync(scripts);
  for (const file of ['dev.mjs', 'pet-launch.mjs', 'pet.mjs', 'openpets-install.mjs']) {
    cpSync(path.join(checkout, 'scripts', file), path.join(scripts, file));
  }
  symlinkSync(path.join(checkout, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  cpSync(path.join(checkout, 'Assets', 'ontoraison-pet'), path.join(root, 'Assets', 'ontoraison-pet'), { recursive: true });
  const messages = [];
  let acquired = 0;
  let imports = 0;
  let released = 0;
  let identity = 'another-service';
  const api = http.createServer((req, res) => {
    assert.equal(req.url, '/api/health');
    res.end(JSON.stringify({ ok: true, service: identity }));
  });
  const token = randomUUID();
  const desktop = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (!buffer.includes('\n')) return;
      const { id, method, token: received, params } = JSON.parse(buffer);
      assert.equal(received, token);
      let result = { ok: true };
      if (method === 'status') Object.assign(result, { appRunning: true, leaseActive: params.leaseId === 'test-lease' });
      if (method === 'pets.list') Object.assign(result, {
        pets: [{ id: 'ontoraison', displayName: 'Raison', builtIn: false, broken: false }], defaultPetId: 'builtin',
      });
      if (method === 'pets.install-local') {
        imports++;
        assert.equal(params.kind, 'folder');
        assert.equal(params.path, path.join(root, 'Assets', 'ontoraison-pet'));
        Object.assign(result, { petId: 'ontoraison', displayName: 'Raison', installed: true });
      }
      if (method === 'lease.acquire') {
        acquired++;
        assert.equal(params.requestedPetId, 'ontoraison');
        Object.assign(result, { leaseId: 'test-lease', actualTargetPetId: 'ontoraison' });
      }
      if (method === 'lease.release') released++;
      if (method === 'pet.say') {
        assert.equal(params.leaseId, 'test-lease');
        messages.push(params.message);
        result.shown = true;
      }
      socket.end(JSON.stringify({ id, ok: true, result }) + '\n');
    });
  });
  const discoveryFile = path.join(root, 'discovery.json');
  const cli = (...args) => promisify(execFile)(process.execPath, [path.join(scripts, 'pet.mjs'), ...args], {
    env: { ...process.env, OPENPETS_DISCOVERY_FILE: discoveryFile, OPENPETS_REMOTE_ENDPOINT: 'invalid-remote' },
  });
  t.after(async () => {
    await cli('disable');
    await waitUntil(() => released >= acquired, 'worker should release its desktop lease');
    await Promise.all([api, desktop].map((server) => new Promise((done) => server.close(done))));
    rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  });
  await Promise.all([api, desktop].map((server) => new Promise((done) => server.listen(0, '127.0.0.1', done))));
  writeFileSync(discoveryFile, JSON.stringify({
    protocolVersion: 1, protocol: 'openpets-ipc', platform: process.platform, appVersion: '4.1.0',
    endpoint: 'tcp://127.0.0.1:' + desktop.address().port, pid: process.pid, token,
  }));
  writeFileSync(path.join(root, '.dev.local.ports'), JSON.stringify({ api: api.address().port, at: 1 }));
  await cli('entities', erp, ...terms);
  assert.deepEqual(messages, []);
  await cli('enable');
  assert.equal(acquired, 1, 'installer waits for the idle pet while the API is offline');
  await cli('enable');
  assert.equal(imports, 1, 'repeat installation reuses the imported pet');
  assert.deepEqual(messages, []);
  identity = 'ontology-platform';
  await waitUntil(() => messages.length, 'startup bubble');
  assert.deepEqual(messages, ['认知已同步']);
  await cli('watch'); // A second launcher must yield to the active monitor.
  await cli('entities', erp, ...terms, ...terms);
  assert.ok(messages.length < 4, 'reporter returned before the carousel completed');
  await waitUntil(() => messages.length >= 4, 'all selected names displayed');
  assert.deepEqual(messages, ['认知已同步', ...labels]);
  identity = 'offline';
  await waitUntil(() => messages.at(-1) === '同步器已离线', 'offline bubble while the pet stays visible');
  assert.equal(released, 0);
  assert.equal(messages.at(-1), '同步器已离线');
  identity = 'ontology-platform';
  await waitUntil(() => messages.at(-1) === '认知已同步', 'API recovery');
  rmSync(discoveryFile);
  await cli('entities', erp, ...terms); // The agent can still complete.
  // Restore the desktop transport for orderly lease release during teardown.
  writeFileSync(discoveryFile, JSON.stringify({
    protocolVersion: 1, protocol: 'openpets-ipc', platform: process.platform, appVersion: '4.1.0',
    endpoint: 'tcp://127.0.0.1:' + desktop.address().port, pid: process.pid, token,
  }));
});
