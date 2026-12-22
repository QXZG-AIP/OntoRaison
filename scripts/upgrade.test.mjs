import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const UPGRADE = path.join(ROOT, 'scripts', 'upgrade.mjs');

function git(cwd, args, { allowFail = false } = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (!allowFail && result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return result;
}

function commitAll(repo, message) {
  git(repo, ['add', '-A']);
  git(repo, [
    '-c',
    'user.name=Upgrade Test',
    '-c',
    'user.email=upgrade@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '-m',
    message,
  ]);
}

function writeInstallerStubs(repo) {
  mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  writeFileSync(
    path.join(repo, 'scripts', 'install.mjs'),
    [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      "const root = path.join(import.meta.dirname, '..');",
      "const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));",
      'fs.writeFileSync(',
      "  path.join(root, 'install-call.json'),",
      '  JSON.stringify({ argv: process.argv.slice(2), version: pkg.version }),',
      ');',
      "process.exit(Number(process.env.FAKE_INSTALL_EXIT ?? 0));",
    ].join('\n'),
  );
  writeFileSync(
    path.join(repo, 'scripts', 'dev.mjs'),
    [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      "const root = path.join(import.meta.dirname, '..');",
      'fs.writeFileSync(',
      "  path.join(root, 'dev-call.json'),",
      '  JSON.stringify({ argv: process.argv.slice(2) }),',
      ');',
    ].join('\n'),
  );
}

/** Create a bare remote, a seed clone, and a working checkout at v0.4.0. */
function makeUpgradeFixture() {
  const base = fs.realpathSync(mkdtempSync(path.join(tmpdir(), 'ontology-upgrade-')));
  const bare = path.join(base, 'remote.git');
  git(base, ['init', '-q', '--bare', '-b', 'main', bare]);
  const seed = path.join(base, 'seed');
  git(base, ['init', '-q', '-b', 'main', seed]);
  writeFileSync(path.join(seed, 'package.json'), JSON.stringify({ name: 'fixture', version: '0.4.0' }, null, 2));
  writeFileSync(path.join(seed, 'a.txt'), 'v1\n');
  writeFileSync(path.join(seed, 'keep.txt'), 'old\n');
  writeInstallerStubs(seed);
  commitAll(seed, 'chore: initial');
  git(seed, ['remote', 'add', 'origin', bare]);
  git(seed, ['push', '-q', '-u', 'origin', 'main']);

  const work = path.join(base, 'work');
  git(base, ['clone', '-q', bare, work]);
  return { base, bare, seed, work };
}

function pushNewVersion(fixture, version, content, message = 'feat: new feature') {
  writeFileSync(
    path.join(fixture.seed, 'package.json'),
    JSON.stringify({ name: 'fixture', version }, null, 2),
  );
  writeFileSync(path.join(fixture.seed, 'a.txt'), content);
  commitAll(fixture.seed, message);
  git(fixture.seed, ['push', '-q', 'origin', 'main']);
}

function runUpgrade(command, { root, extra = [], env = {}, cwd = ROOT } = {}) {
  const result = spawnSync(
    process.execPath,
    [UPGRADE, command, '--root', root ?? '', ...extra].filter((part) => part !== ''),
    {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, ...env },
    },
  );
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // assertions show stdout on failure
  }
  return { ...result, json };
}

function head(repo) {
  return git(repo, ['rev-parse', 'HEAD']).stdout.trim();
}

function readText(file) {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

test('check reports update availability without touching the worktree', () => {
  const fixture = makeUpgradeFixture();
  try {
    pushNewVersion(fixture, '0.5.0', 'v2\n');
    const oldHead = head(fixture.work);
    writeFileSync(path.join(fixture.work, 'a.txt'), 'local edit\n');
    writeFileSync(path.join(fixture.work, 'untracked.txt'), 'mine\n');

    const result = runUpgrade('check', { root: fixture.work });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json, { ok: true, updateAvailable: true, version: '0.5.0' });

    assert.equal(readText(path.join(fixture.work, 'a.txt')), 'local edit\n');
    assert.equal(head(fixture.work), oldHead);
    assert.equal(existsSync(path.join(fixture.work, 'install-call.json')), false);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('check reports up to date when main has no new commits', () => {
  const fixture = makeUpgradeFixture();
  try {
    const result = runUpgrade('check', { root: fixture.work });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json, { ok: true, updateAvailable: false, version: '0.4.0' });
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('apply overwrites local changes, keeps untracked files, and runs the installer', () => {
  const fixture = makeUpgradeFixture();
  try {
    pushNewVersion(fixture, '0.5.0', 'v2\n');
    const target = head(fixture.seed);
    writeFileSync(path.join(fixture.work, 'a.txt'), 'local edit\n');
    writeFileSync(path.join(fixture.work, 'untracked.txt'), 'mine\n');

    const result = runUpgrade('apply', { root: fixture.work });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json, {
      ok: true,
      updated: true,
      installed: true,
      version: '0.5.0',
      platform: { wasRunning: false, dataDir: null },
    });
    assert.equal(readText(path.join(fixture.work, 'a.txt')), 'v2\n');
    assert.equal(readFileSync(path.join(fixture.work, 'untracked.txt'), 'utf8'), 'mine\n');
    assert.equal(head(fixture.work), target);
    assert.equal(git(fixture.work, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim(), 'main');

    const call = JSON.parse(readFileSync(path.join(fixture.work, 'install-call.json'), 'utf8'));
    assert.deepEqual(call.argv, []);
    assert.equal(call.version, '0.5.0');
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('apply passes --project, stops the project platform and backs up its database', () => {
  const fixture = makeUpgradeFixture();
  try {
    pushNewVersion(fixture, '0.5.0', 'v2\n');
    const project = path.join(fixture.base, 'business');
    const dataDir = path.join(project, '.ontoraison', 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(path.join(dataDir, 'ontology.db'), 'db-content');
    writeFileSync(path.join(dataDir, 'ontology.db-wal'), 'wal-content');
    writeFileSync(path.join(dataDir, 'platform.pid'), '{}');

    const result = runUpgrade('apply', { root: fixture.work, extra: ['--project', project] });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.version, '0.5.0');
    assert.equal(result.json.platform.wasRunning, true);
    assert.equal(result.json.platform.dataDir, dataDir);

    const backupDir = path.join(dataDir, '.upgrade-backups');
    const backupName = fs.readdirSync(backupDir).find((name) => /^ontology-.*\.db$/.test(name));
    assert.ok(backupName, 'expected a database backup');
    assert.equal(readFileSync(path.join(backupDir, backupName), 'utf8'), 'db-content');
    assert.equal(readFileSync(path.join(backupDir, `${backupName}-wal`), 'utf8'), 'wal-content');

    const devCall = JSON.parse(readFileSync(path.join(fixture.work, 'dev-call.json'), 'utf8'));
    assert.deepEqual(devCall.argv, ['stop', '--data-dir', dataDir]);
    const call = JSON.parse(readFileSync(path.join(fixture.work, 'install-call.json'), 'utf8'));
    assert.deepEqual(call.argv, ['--project', project]);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('apply rolls the checkout back when the installer fails', () => {
  const fixture = makeUpgradeFixture();
  try {
    pushNewVersion(fixture, '0.5.0', 'v2\n');
    const oldHead = head(fixture.work);
    const result = runUpgrade('apply', { root: fixture.work, env: { FAKE_INSTALL_EXIT: '1' } });
    assert.equal(result.status, 1, `${JSON.stringify(result.json)}\n${result.stderr}`);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.error.stage, 'install');
    assert.equal(result.json.error.installExitCode, 1);
    assert.equal(result.json.rolledBack, true);
    assert.equal(head(fixture.work), oldHead);
    assert.equal(readText(path.join(fixture.work, 'a.txt')), 'v1\n');
    assert.equal(
      JSON.parse(readFileSync(path.join(fixture.work, 'package.json'), 'utf8')).version,
      '0.4.0',
    );
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('apply does nothing when already on the latest main', () => {
  const fixture = makeUpgradeFixture();
  try {
    const result = runUpgrade('apply', { root: fixture.work });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.json, {
      ok: true,
      updated: false,
      installed: false,
      version: '0.4.0',
      platform: { wasRunning: false, dataDir: null },
    });
    assert.equal(existsSync(path.join(fixture.work, 'install-call.json')), false);
  } finally {
    rmSync(fixture.base, { recursive: true, force: true });
  }
});

test('check fails cleanly for a directory that is not a git repository', () => {
  const base = fs.realpathSync(mkdtempSync(path.join(tmpdir(), 'ontology-upgrade-nogit-')));
  try {
    const result = runUpgrade('check', { root: base });
    assert.equal(result.status, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.error.stage, 'repo');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('aol entry routes version upgrades to the aol-upgrade sub-skill', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  assert.match(entry, /升级到最新版/);
  assert.match(entry, /10 个子技能/);
  assert.match(entry, /subskills\/aol-upgrade\/SKILL\.md/);
  const skill = readFileSync(
    path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-upgrade', 'SKILL.md'),
    'utf8',
  );
  assert.match(skill, /^name: aol-upgrade$/m);
  assert.match(skill, /本包内引用约定/);
  assert.match(skill, /用户\*\*主动要求\*\*/);
  assert.match(skill, /node "\$ROOT\/scripts\/upgrade\.mjs" check/);
  assert.match(skill, /node "\$ROOT\/scripts\/upgrade\.mjs" apply/);
  assert.match(skill, /往上\*\*四\*\*级/);
  assert.match(skill, /--project "<项目>"/);
  assert.match(skill, /不做后台检查/);
  assert.match(skill, /升级成功，当前版本 vX\.Y\.Z/);
  assert.doesNotMatch(skill, /commitCount|highlights/);
});
