import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, existsSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { loadAolFile } from '@ontology/aol-validator';
import { faceSequence, selectedEvents } from './pet.mjs';
import { checkout } from './pet-launch.mjs';
import { prepareOpenPetsFirstLaunch, releaseAsset, verifyPackage } from './openpets-install.mjs';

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

test('first launch hides the OpenPets default pet and subsequent setup preserves the user profile', async (t) => {
  const appData = mkdtempSync(path.join(tmpdir(), 'raison-openpets-test-'));
  t.after(() => rmSync(appData, { recursive: true, force: true }));
  const file = path.join(appData, '@open-pets', 'desktop', 'openpets-state.json');
  await Promise.all([prepareOpenPetsFirstLaunch(appData), prepareOpenPetsFirstLaunch(appData)]);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).preferences.openDefaultPetOnLaunch, false);

  const existing = JSON.stringify({
    preferences: { openDefaultPetOnLaunch: true, defaultPetId: 'my-cat', pinnedPets: ['my-dog'] },
  }, null, 2);
  writeFileSync(file, existing);
  await prepareOpenPetsFirstLaunch(appData);
  assert.equal(readFileSync(file, 'utf8'), existing);
});

test('only declared relationship endpoints produce an arrow', () => {
  const doc = loadAolFile(erp);
  const frames = selectedEvents(doc, [...terms, ...terms, 'classes.missing', 'properties.name', 'classes.__proto__']);
  assert.deepEqual(frames.map(frame => frame.label), labels);
  assert.equal(frames[0].to, undefined);
  assert.equal(frames[1].from, '采购订单');
  assert.equal(frames[1].to, '供应商');
  assert.equal(selectedEvents(doc, ['classes.ActiveOrder'])[0].label, 'ActiveOrder');
  doc.relationships.suppliedBy.toClass = 'unknown';
  assert.equal(selectedEvents(doc, [terms[1]])[0].to, undefined);
});

test('only access confirms sync, recent words stay local to an ontology and disconnect preempts any frame', () => {
  const next = faceSequence();
  const events = selectedEvents(loadAolFile(erp), terms);
  const take = () => events.shift();
  const empty = () => undefined;
  assert.equal(next(0, null, empty).mode, 'offline');
  for (const start of [1, 7001, 14001]) {
    assert.equal(next(start, 'api', empty).mode, 'idle');
    assert.equal(next(start + 4999, 'api', empty).mode, 'idle');
    assert.equal(next(start + 5000, 'api', empty).mode, 'ready');
    assert.equal(next(start + 6999, 'api', empty).mode, 'ready');
  }
  assert.equal(next(83000, 'api', take).event.label, '采购订单');
  assert.equal(next(86000, 'api', take).event.to, '供应商');
  assert.deepEqual(next(89000, 'api', take).history, ['采购订单', '供货关系']);
  assert.deepEqual(next(92000, 'api', () => ({scope:'other', label:'合同'})).history, []);
  assert.equal(next(95000, 'api', empty).mode, 'synced');
  assert.equal(next(98000, 'api', empty).mode, 'idle');
  assert.equal(next(103000, 'api', empty).mode, 'ready');
  assert.equal(next(105000, 'api', empty).mode, 'idle');
  assert.equal(next(180001, null, empty).mode, 'offline');
  assert.equal(next(185000, null, empty).mode, 'offline');
  assert.equal(next(186000, 'api', empty).mode, 'idle');
  assert.equal(next(191000, 'api', empty).mode, 'ready');
});

async function waitUntil(predicate, description) {
  const deadline = Date.now() + 12_000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, description);
    await delay(50);
  }
}

test('enable, reports, disconnect and reconnect drive a single face window', async (t) => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'raison-pet-test-'));
  const scripts = path.join(root, 'scripts');
  mkdirSync(scripts);
  for (const file of ['dev.mjs', 'pet-launch.mjs', 'pet.mjs', 'openpets-install.mjs']) {
    cpSync(path.join(checkout, 'scripts', file), path.join(scripts, file));
  }
  symlinkSync(path.join(checkout, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  cpSync(path.join(checkout, 'Assets', 'ontoraison-pet'), path.join(root, 'Assets', 'ontoraison-pet'), { recursive: true });
  // Headless CI records the display boundary. Desktop runs can also require
  // a frame acknowledgement from WPF or AppKit for every transition.
  const native = process.env.RAISON_TEST_NATIVE === '1';
  if (native) {
    cpSync(path.join(checkout, 'scripts/pet-window.mjs'), path.join(scripts, 'native-window.mjs'));
    for (const name of ['pet-face.mjs', 'pet-window.ps1', 'pet-window-mac.js']) {
      cpSync(path.join(checkout, 'scripts', name), path.join(scripts, name));
    }
  }
  const output = path.join(root, 'frames.jsonl');
  writeFileSync(path.join(scripts, 'pet-window.mjs'), `
    import { appendFileSync } from 'node:fs';
    const record = frame => appendFileSync(${JSON.stringify(output)}, JSON.stringify(frame) + '\\n');
    export async function openFaceWindow(onDismiss) {
      const window = ${native} && await (await import('./native-window.mjs')).openFaceWindow(onDismiss);
      record({mode:'open'});
      return {
        async show(frame) {
          const started = performance.now();
          if (window) await window.show(frame);
          else await new Promise(done => setTimeout(done, 100));
          record({...frame, started, settled:performance.now()});
        },
        async close() {
          if (window) await window.close();
          record({mode:'closed'});
        }
      };
    }
  `);
  const frames = () => existsSync(output) ? readFileSync(output, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  let imports = 0;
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
      assert.ok(['status', 'pets.list', 'pets.install-local'].includes(method), method);
      socket.end(JSON.stringify({ id, ok: true, result }) + '\n');
    });
  });
  const discoveryFile = path.join(root, 'discovery.json');
  const cli = (...args) => promisify(execFile)(process.execPath, [path.join(scripts, 'pet.mjs'), ...args], {
    env: { ...process.env, OPENPETS_DISCOVERY_FILE: discoveryFile, OPENPETS_REMOTE_ENDPOINT: 'invalid-remote' },
  });
  t.after(async () => {
    await cli('disable');
    if (frames().length) await waitUntil(() => frames().at(-1)?.mode === 'closed', 'window should close');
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
  assert.deepEqual(frames(), []);
  await cli('enable');
  assert.deepEqual(frames().map(frame => frame.mode), ['open', 'offline']);
  await cli('enable');
  assert.equal(imports, 1);
  await cli('watch');
  assert.equal(frames().filter(frame => frame.mode === 'open').length, 1);
  identity = 'ontology-platform';
  await waitUntil(() => frames().at(-1)?.mode === 'ready', 'service online');
  await waitUntil(() => frames().at(-1)?.mode === 'idle', 'ready presentation completed');
  const [idle, ready, again] = frames().slice(-3);
  assert.ok(ready.started - idle.settled >= 4990, 'eyes get five full seconds after their reveal');
  assert.ok(again.started - ready.settled >= 1990, 'ready gets two full seconds after its reveal');
  await cli('entities', erp, ...terms, ...terms);
  assert.ok(frames().filter(frame => frame.mode === 'access').length < terms.length);
  await waitUntil(() => frames().at(-1)?.mode === 'synced', 'selected terms displayed and confirmed');
  const access = frames().filter(frame => frame.mode === 'access');
  assert.deepEqual(access.map(frame => frame.event.label), labels);
  assert.equal(access[1].event.to, '供应商');
  assert.deepEqual(access[2].history, ['采购订单', '供货关系']);
  const sequence = [...access, frames().at(-1)];
  for (let i = 0; i < access.length; i++) {
    assert.ok(sequence[i + 1].started - access[i].settled >= 2190, 'each term gets its full dwell after the transition');
  }
  await waitUntil(() => frames().at(-1)?.mode === 'idle', 'sync confirmation completed');
  assert.ok(frames().at(-1).started - sequence.at(-1).settled >= 2190, 'sync confirmation gets its full dwell');
  identity = 'offline';
  await waitUntil(() => frames().at(-1)?.mode === 'offline', 'persistent disconnected face');
  identity = 'ontology-platform';
  await waitUntil(() => frames().at(-1)?.mode === 'ready', 'reconnected without stale sync');
});
