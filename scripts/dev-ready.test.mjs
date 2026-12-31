import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkReady, NOT_READY, pickPort, portFree, envApiPort, projectRuntime, projectEnvFileContent, parseDataDir } from './dev.mjs';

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

test('projectRuntime points pid/ports/env files inside the data dir with absolute paths', () => {
  const dataDir = path.join(tmpdir(), 'onto-data-fixture', 'data');
  const files = projectRuntime(dataDir);
  assert.equal(files.pid, path.join(dataDir, 'platform.pid'));
  assert.equal(files.ports, path.join(dataDir, 'platform.ports'));
  assert.equal(files.env.ONTOLOGY_PROJECT_ENV, path.join(dataDir, 'platform.env'));
  assert.equal(files.env.STORAGE_DRIVER, 'sqlite');
  assert.equal(files.env.STORAGE_URL, path.join(dataDir, 'ontology.db'));
  assert.equal(path.isAbsolute(files.env.STORAGE_URL), true);
  assert.equal(files.env.SQLITE_DATASOURCE_ROOT, path.join(dataDir, 'datasources'));
  assert.equal(files.env.ONTOLOGY_FILES_ROOT, path.join(dataDir, 'ontologies'));
});

test('projectEnvFileContent carries the project data paths as env assignments', () => {
  const dataDir = path.join(tmpdir(), 'onto-data-fixture', 'data');
  const content = projectEnvFileContent(dataDir);
  assert.match(content, /^STORAGE_DRIVER=sqlite$/m);
  const dbLine = path.join(dataDir, 'ontology.db').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(content, new RegExp(`^STORAGE_URL=${dbLine}$`, 'm'));
  assert.match(content, /^SQLITE_DATASOURCE_ROOT=.*datasources$/m);
  assert.match(content, /^ONTOLOGY_FILES_ROOT=.*ontologies$/m);
});

test('parseDataDir returns null without the flag and resolves existing directories', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'onto-datadir-'));
  assert.equal(parseDataDir([]), null);
  assert.equal(parseDataDir(['--data-dir', dir]), dir);
  assert.equal(parseDataDir([`--data-dir=${dir}`]), dir);
  assert.throws(() => parseDataDir(['--data-dir']), /需要一个数据目录路径/);
  assert.throws(() => parseDataDir(['--data-dir', path.join(dir, 'nope')]), /目录不存在/);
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

test('pickPort skips a port already bound on the IPv6 loopback', async (t) => {
  const busy = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(null));
    srv.listen(49181, '::1', () => resolve({ srv, port: 49181 }));
  });
  if (!busy) return t.skip('当前环境无法在 ::1:49181 绑定，跳过');
  try {
    assert.equal(await portFree(busy.port), false);
    const picked = await pickPort(busy.port);
    assert.notEqual(picked, busy.port);
    assert.ok(picked > busy.port && picked < busy.port + 20);
  } finally {
    await new Promise((r) => busy.srv.close(r));
  }
});

test('portFree rejects a port bound on either loopback family', async (t) => {
  const busy = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(null));
    srv.listen(0, '::1', () => resolve({ srv, port: srv.address().port }));
  });
  if (!busy) return t.skip('当前环境没有 IPv6 回环，跳过');
  try {
    assert.equal(await portFree(busy.port), false);
  } finally {
    await new Promise((r) => busy.srv.close(r));
  }
});
