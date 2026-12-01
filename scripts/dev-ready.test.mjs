import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkReady, NOT_READY, pickPort, envApiPort } from './dev.mjs';

test('checkReady lists the artifacts install.sh is responsible for', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ontology-ready-'));
  const missing = checkReady(root);
  assert.deepEqual(
    [...missing].sort(),
    ['.env', 'node_modules/.package-lock.json', 'packages/shared/dist/index.js'].sort(),
  );
  assert.match(NOT_READY, /install\.sh/);
  assert.match(NOT_READY, /install\.bat/);
});

test('checkReady is empty once those artifacts exist', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ontology-ready-'));
  mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), '{}\n');
  mkdirSync(path.join(root, 'packages', 'shared', 'dist'), { recursive: true });
  writeFileSync(path.join(root, 'packages', 'shared', 'dist', 'index.js'), '');
  writeFileSync(path.join(root, '.env'), 'PORT=3088\n');
  assert.deepEqual(checkReady(root), []);
});

test('envApiPort reads the PORT declared in the repo .env', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ontology-env-'));
  writeFileSync(path.join(root, '.env'), 'AUTH_MODE=none\nPORT=3123\n');
  assert.equal(envApiPort(root), 3123);
});

test('envApiPort is undefined when .env is missing or PORT is unusable', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ontology-env-'));
  assert.equal(envApiPort(root), undefined);
  writeFileSync(path.join(root, '.env'), 'PORT=not-a-number\n');
  assert.equal(envApiPort(root), undefined);
});

test('pickPort returns the preferred port when it is free', async (t) => {
  const free = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
  if (free > 65535 - 20) return t.skip('临时端口贴近上限，无法扫描');
  assert.equal(await pickPort(free), free);
});

test('pickPort skips a port that is already bound', async (t) => {
  const busy = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(null));
    srv.listen(45123, '127.0.0.1', () => resolve({ srv, port: 45123 }));
  });
  if (!busy) return t.skip('45123 已被占用，跳过');
  try {
    const picked = await pickPort(busy.port);
    assert.notEqual(picked, busy.port);
    assert.ok(picked > busy.port && picked < busy.port + 20);
  } finally {
    await new Promise((r) => busy.srv.close(r));
  }
});
