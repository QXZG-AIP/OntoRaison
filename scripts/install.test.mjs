import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { satisfies } from 'semver';
import { ensureEnvFile, main, renderLauncher } from './install.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const INSTALL = path.join(ROOT, 'scripts', 'install.mjs');
const ONTOLOGY = path.join(
  ROOT,
  'skills',
  'aol',
  'subskills',
  'agent-ontology-language',
  'references',
  'production-line.aol.yaml',
);
const SKILLS = ['aol'];
const SUB_SKILLS = [
  'aol-creator',
  'aol-analyzer',
  'aol-use',
  'agent-ontology-language',
  'aol-data-binding',
  'aol-db',
  'aol-virtual-abox',
  'aol-guide',
  'aol-upgrade',
];

function layout() {
  const base = fs.realpathSync(mkdtempSync(path.join(tmpdir(), 'ontology-install-')));
  return {
    base,
    claude: path.join(base, 'claude'),
    hermes: path.join(base, 'hermes'),
    cursor: path.join(base, 'cursor'),
    workbuddy: path.join(base, 'workbuddy'),
    dsh: path.join(base, 'dsh'),
    agents: path.join(base, 'agents'),
    gemini: path.join(base, 'gemini'),
    copilot: path.join(base, 'copilot'),
    trae: path.join(base, 'trae'),
    traeCn: path.join(base, 'trae-cn'),
    qwenwork: path.join(base, 'qwenwork'),
    qwenworkIntl: path.join(base, 'qwenwork-intl'),
    mcode: path.join(base, 'mcode'),
    pi: path.join(base, 'pi'),
    bin: path.join(base, 'bin'),
  };
}

function installEnv(dirs) {
  return {
    CLAUDE_CONFIG_DIR: dirs.claude,
    HERMES_HOME: dirs.hermes,
    CURSOR_CONFIG_DIR: dirs.cursor,
    WORKBUDDY_CONFIG_DIR: dirs.workbuddy,
    DSH_HOME: dirs.dsh,
    AGENTS_HOME: dirs.agents,
    GEMINI_HOME: dirs.gemini,
    COPILOT_HOME: dirs.copilot,
    TRAE_HOME: dirs.trae,
    TRAE_CN_HOME: dirs.traeCn,
    QWENWORK_HOME: dirs.qwenwork,
    QWENWORK_INTL_HOME: dirs.qwenworkIntl,
    MINIMAX_DATA_DIR: dirs.mcode,
    PI_CODING_AGENT_DIR: dirs.pi,
    ONTOLOGY_BIN_DIR: dirs.bin,
    ONTOLOGY_INSTALL_SKIP_DEPS: '1',
  };
}

function run(args, dirs, env = {}) {
  return spawnSync(process.execPath, [INSTALL, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...installEnv(dirs), ...env },
  });
}

function skillFile(host, name) {
  return path.join(host, 'skills', name, 'SKILL.md');
}

function subSkillFile(host, name) {
  return path.join(host, 'skills', 'aol', 'subskills', name, 'SKILL.md');
}

test('first install writes .env with a generated datasource key', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ontology-env-'));
  try {
    writeFileSync(
      path.join(base, '.env.example'),
      'PORT=3088\n# DATASOURCE_ENCRYPTION_KEY=\n',
    );

    assert.equal(ensureEnvFile(base), true);

    const text = readFileSync(path.join(base, '.env'), 'utf8');
    assert.match(text, /^DATASOURCE_ENCRYPTION_KEY=[0-9a-f]{64}$/m);
    assert.doesNotMatch(text, /^# DATASOURCE_ENCRYPTION_KEY=/m);
    assert.equal(ensureEnvFile(base), false);
    assert.equal(readFileSync(path.join(base, '.env'), 'utf8'), text);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('usage errors exit 2', () => {
  const dirs = layout();
  const cases = [
    ['--foo'],
    ['--tool'],
    ['--tool', 'windsurf'],
    ['--tool', 'codebuddy'],
    ['--tool', 'deepseek'],
    ['--no-skills', '--tool', 'hermes'],
    ['--no-skills', '--uninstall'],
  ];
  for (const args of cases) {
    const result = run(args, dirs);
    assert.equal(result.status, 2, `${args.join(' ')}: ${result.stderr}`);
  }
});

test('--help exits 0', () => {
  const dirs = layout();
  const result = run(['--help'], dirs);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /cursor-agent/);
  assert.match(result.stdout, /workbuddy/);
  assert.match(result.stdout, /deepseek-harness/);
  assert.match(result.stdout, /agents/);
  assert.match(result.stdout, /trae-cn/);
  assert.match(result.stdout, /qwenwork-intl/);
  assert.match(result.stdout, /--hosts-json/);
});

test('install.sh runs from a symlinked checkout path', { skip: process.platform === 'win32' }, (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'ontology-install-link-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const checkout = path.join(base, 'checkout');
  symlinkSync(ROOT, checkout, 'dir');
  const result = spawnSync('bash', [path.join(checkout, 'install.sh'), '--help'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}` },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Usage:/);
});

test('--hosts-json prints the host registry', () => {
  const dirs = layout();
  const result = run(['--hosts-json'], dirs);
  assert.equal(result.status, 0, result.stderr);
  const hosts = JSON.parse(result.stdout);
  assert.equal(Array.isArray(hosts), true);
  assert.equal(hosts.length, 14);
  const ids = hosts.map((host) => host.id);
  for (const id of [
    'claudecode', 'hermes', 'cursor', 'workbuddy', 'dsh',
    'agents', 'gemini', 'copilot', 'trae', 'trae-cn', 'qwenwork', 'mcode', 'qwenwork-intl', 'pi',
  ]) {
    assert.equal(ids.includes(id), true, id);
  }
  const agents = hosts.find((host) => host.id === 'agents');
  assert.deepEqual(agents.overlaps, ['dsh', 'gemini', 'pi']);
  assert.equal(agents.root, '.agents');
  const projectRoots = Object.fromEntries(
    hosts.filter((host) => host.projectRoot).map((host) => [host.id, host.projectRoot]),
  );
  assert.deepEqual(projectRoots, {
    claudecode: '.claude',
    cursor: '.cursor',
    agents: '.agents',
    gemini: '.gemini',
    copilot: '.github',
    pi: '.pi',
  });
  const pi = hosts.find((host) => host.id === 'pi');
  assert.equal(pi.root, '.pi/agent');
  assert.equal(pi.envVar, 'PI_CODING_AGENT_DIR');
  assert.equal(pi.overlaps, undefined);
});

test('--tool claudecode copies skills, skips tests, writes the marker and launchers', () => {
  const dirs = layout();
  const result = run(['--tool', 'claudecode'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /开始第一次数据分析：.*直接问一个想弄清楚的业务问题/);
  assert.doesNotMatch(result.stdout, /让我们来一次数据分析吧/);
  for (const name of SKILLS) {
    assert.equal(existsSync(skillFile(dirs.claude, name)), true, name);
  }
  assert.equal(
    existsSync(
      path.join(dirs.claude, 'skills', 'aol', 'subskills', 'aol-virtual-abox', 'references', 'sql-recipes.md'),
    ),
    true,
  );
  assert.equal(
    existsSync(
      path.join(dirs.claude, 'skills', 'aol', 'subskills', 'aol-analyzer', 'references', 'analysis-patterns.md'),
    ),
    true,
  );
  assert.equal(
    existsSync(path.join(dirs.claude, 'skills', 'aol', 'scripts', 'aol-eq.test.mjs')),
    false,
  );
  assert.equal(
    readFileSync(path.join(dirs.claude, 'skills', 'aol', '.ontology-checkout'), 'utf8').trim(),
    ROOT,
  );
  // 用户级指针只有两行：没有 project-data 行，平台用仓库 data/。
  assert.deepEqual(pointerLines(path.join(dirs.claude, '.ontology-checkout')), [ROOT]);
  for (const cmd of ['aol-validate', 'aol-db', 'aol-eq']) {
    const file = path.join(dirs.bin, process.platform === 'win32' ? `${cmd}.cmd` : cmd);
    assert.match(readFileSync(file, 'utf8'), /managed-by: ontology-skills-installer/);
  }
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.workbuddy), false);
  assert.equal(existsSync(dirs.dsh), false);
});

test('--tool claude and --tool=hermes install both hosts once', () => {
  const dirs = layout();
  const result = run(['--tool', 'claude', '--tool=hermes'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), true);
});

test('a missing package file in the second host rolls back the entire first install', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const missing = subSkillFile(dirs.hermes, 'aol-analyzer');
  const lastPointer = path.join(dirs.hermes, '.ontology-checkout');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, dest) => {
    rename(source, dest);
    if (dest === lastPointer) rmSync(missing);
  });
  const output = t.mock.method(console, 'log', () => {});

  assert.throws(
    () => main(['--tool', 'claudecode', '--tool', 'hermes'], installEnv(dirs)),
    (error) => error.message.includes('安装验收失败') && error.message.includes(missing) &&
      error.message.includes('已恢复到安装前的状态'),
  );
  assert.deepEqual(fs.readdirSync(dirs.base), []);
  const messages = output.mock.calls.map(({ arguments: args }) => args.join(' ')).join('\n');
  assert.doesNotMatch(messages, /已安装技能到|安装验收通过|安装完成|开始第一次数据分析/);
});

test('a failed upgrade restores prior skills, legacy directories, pointers and shared launchers', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  assert.equal(run(['--tool', 'claude', '--tool', 'workbuddy'], dirs).status, 0);
  const oldSkill = skillFile(dirs.claude, 'aol');
  const oldLegacy = skillFile(dirs.claude, 'aol-editor');
  const oldPointer = path.join(dirs.claude, '.ontology-checkout');
  const oldLauncher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-validate.cmd' : 'aol-validate');
  mkdirSync(path.dirname(oldLegacy));
  const prior = new Map([
    [oldSkill, 'previous skills\n'],
    [oldLegacy, 'legacy skills\n'],
    [oldPointer, `# managed-by: ontology-skills-installer\n${dirs.base}\n`],
    [oldLauncher, '# managed-by: ontology-skills-installer\n# previous launcher\n'],
  ]);
  for (const [file, contents] of prior) writeFileSync(file, contents);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, dest) => {
    if (dest === path.join(dirs.hermes, '.ontology-checkout')) {
      throw new Error('模拟 Windows 目录占用');
    }
    rename(source, dest);
  });
  t.mock.method(console, 'log', () => {});

  assert.throws(
    () => main(['--tool', 'claude', '--tool', 'hermes'], installEnv(dirs)),
    /已恢复到安装前的状态/,
  );
  for (const [file, contents] of prior) assert.equal(readFileSync(file, 'utf8'), contents, file);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);
  assert.equal(existsSync(dirs.hermes), false);
  for (const dir of [dirs.bin, dirs.claude, path.join(dirs.claude, 'skills')]) {
    assert.ok(!fs.readdirSync(dir).some((entry) => entry.startsWith('.ontoraison-install')), dir);
  }
});

test('retry recovers a previous installation that exited during replacement', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  assert.equal(run(['--tool', 'claude'], dirs).status, 0);
  const previous = skillFile(dirs.claude, 'aol');
  writeFileSync(previous, 'previous installation\n');
  const env = { ...process.env, ...installEnv(dirs) };
  const interrupted = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import fs from 'node:fs';
    import { spawnSync } from 'node:child_process';
    import { main } from ${JSON.stringify(pathToFileURL(INSTALL).href)};
    const rename = fs.renameSync;
    fs.renameSync = (source, dest) => {
      rename(source, dest);
      if (dest === ${JSON.stringify(path.join(dirs.hermes, '.ontology-checkout'))}) {
        const concurrent = spawnSync(process.execPath, [${JSON.stringify(INSTALL)}, '--tool', 'claude'], {
          encoding: 'utf8',
          env: { ...process.env, ONTOLOGY_BIN_DIR: ${JSON.stringify(path.join(dirs.base, 'other-bin'))} },
        });
        if (concurrent.status !== 1 || !concurrent.stderr.includes('另一个安装进程')) {
          throw new Error('Concurrent installation was not blocked: ' + concurrent.stderr);
        }
        process.exit(27);
      }
    };
    main(['--tool', 'claude', '--tool', 'hermes']);
  `], { encoding: 'utf8', env });
  assert.equal(interrupted.status, 27, interrupted.stderr);
  assert.notEqual(readFileSync(previous, 'utf8'), 'previous installation\n');
  // Recover both hosts, then install only Hermes. Claude must stay restored.
  const retry = run(['--tool', 'hermes'], dirs);
  assert.equal(retry.status, 0, retry.stderr);
  assert.match(retry.stdout, /已恢复上次中断的安装/);
  assert.equal(readFileSync(previous, 'utf8'), 'previous installation\n');
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), true);
  assert.ok(!fs.readdirSync(dirs.bin).some((entry) => entry.startsWith('.ontoraison-install')));
});

test('retry recovers after the installer exits while moving a stale lock', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const binLock = path.join(dirs.bin, '.ontoraison-install.lock');
  const claim = `${binLock}.recover`;
  const journal = path.join(dirs.bin, '.ontoraison-install.json');
  const env = { ...process.env, ...installEnv(dirs) };
  const crashDuringRename = (renameCondition, status) => spawnSync(
    process.execPath,
    ['--input-type=module', '--eval', `
      import fs from 'node:fs';
      import { spawnSync } from 'node:child_process';
      import { main } from ${JSON.stringify(pathToFileURL(INSTALL).href)};
      const rename = fs.renameSync;
      fs.renameSync = (source, dest) => {
        rename(source, dest);
        if (${renameCondition}) {
          if (${status} === 28) {
            const concurrent = spawnSync(process.execPath, [${JSON.stringify(INSTALL)}, '--tool', 'claude'], {
              encoding: 'utf8', env: process.env,
            });
            if (concurrent.status !== 1 || !concurrent.stderr.includes('另一个安装进程')) {
              throw new Error('Concurrent recovery was not blocked: ' + concurrent.stderr);
            }
          }
          process.exit(${status});
        }
      };
      main(['--tool', 'claude']);
    `],
    { encoding: 'utf8', env },
  );
  const interruptedInstall = crashDuringRename(
    `dest === ${JSON.stringify(path.join(dirs.claude, '.ontology-checkout'))}`, 27,
  );
  assert.equal(interruptedInstall.status, 27, interruptedInstall.stderr);
  assert.equal(existsSync(journal), true);
  const interruptedRecovery = crashDuringRename(`source === ${JSON.stringify(binLock)}`, 28);
  assert.equal(interruptedRecovery.status, 28, interruptedRecovery.stderr);
  assert.equal(existsSync(path.join(claim, 'previous', 'owner.json')), true);
  assert.equal(existsSync(binLock), false);

  const retry = run(['--tool', 'claude'], dirs);
  assert.equal(retry.status, 0, retry.stderr);
  assert.match(retry.stdout, /已恢复上次中断的安装/);
  assert.equal(existsSync(claim), false);
  assert.equal(existsSync(journal), false);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.ok(!fs.readdirSync(dirs.bin).some((entry) => entry.startsWith('.ontoraison-install')));
});

test('an empty recovery directory does not block replacement of a stale lock', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const lock = path.join(dirs.bin, '.ontoraison-install.lock');
  mkdirSync(lock, { recursive: true });
  mkdirSync(`${lock}.recover`);
  writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({
    id: '00000000-0000-0000-0000-000000000001',
    pid: 0,
    journal: path.join(dirs.bin, '.ontoraison-install.json'),
  }));
  const retry = run(['--tool', 'claude'], dirs);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(existsSync(`${lock}.recover`), false);
});

test('a recovery cleanup failure leaves a claim that the next uninstall can clear', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const lock = path.join(dirs.bin, '.ontoraison-install.lock');
  const claim = `${lock}.recover`;
  mkdirSync(lock, { recursive: true });
  writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({
    id: '00000000-0000-0000-0000-000000000001',
    pid: 0,
    journal: path.join(dirs.bin, '.ontoraison-install.json'),
  }));
  const remove = fs.rmSync;
  const fault = t.mock.method(fs, 'rmSync', (file, options) => {
    if (file === claim) throw Object.assign(new Error('simulated cleanup denial'), { code: 'EPERM' });
    remove(file, options);
  });
  t.mock.method(console, 'log', () => {});
  const warning = t.mock.method(console, 'warn', () => {});
  assert.equal(main(['--tool', 'claude'], installEnv(dirs)), 0);
  assert.ok(warning.mock.calls.some(({ arguments: args }) => args[0].includes('旧安装锁待清理')));
  assert.equal(existsSync(path.join(claim, 'previous', 'owner.json')), true);
  assert.equal(existsSync(lock), false);

  fault.mock.restore();
  const uninstall = run(['--tool', 'claude', '--uninstall'], dirs);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.equal(existsSync(claim), false);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
});

test('a displaced lock still protects a pending journal in a different bin', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const previous = path.join(dirs.claude, '.ontoraison-install.lock.recover', 'previous');
  mkdirSync(previous, { recursive: true });
  const otherBin = path.join(dirs.base, 'other-bin');
  mkdirSync(otherBin);
  const pending = path.join(otherBin, '.ontoraison-install.json');
  writeFileSync(pending, '{}');
  writeFileSync(path.join(previous, 'owner.json'), JSON.stringify({
    id: '00000000-0000-0000-0000-000000000001', pid: 0, journal: pending,
  }));
  const result = run(['--tool', 'claude'], dirs);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /有待恢复的安装/);
  assert.equal(existsSync(pending), true);
  assert.equal(existsSync(path.join(previous, 'owner.json')), true);
});

test('a blocked restore keeps the backup and retries it before accepting a new install', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  assert.equal(run(['--tool', 'claude'], dirs).status, 0);
  const previous = skillFile(dirs.claude, 'aol');
  writeFileSync(previous, 'previous installation\n');
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (source, dest) => {
    if (dest === path.join(dirs.hermes, '.ontology-checkout') ||
        (path.basename(source) === 'previous' && dest === path.dirname(previous))) {
      throw new Error('模拟目标目录被占用');
    }
    rename(source, dest);
  });
  t.mock.method(console, 'log', () => {});
  assert.throws(
    () => main(['--tool', 'claude', '--tool', 'hermes'], installEnv(dirs)),
    /安装未完全恢复。恢复记录/,
  );
  fault.mock.restore();
  const blocked = run(['--tool', 'claude'], dirs, { ONTOLOGY_BIN_DIR: path.join(dirs.base, 'other-bin') });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /有待恢复的安装/);
  const retry = run(['--tool', 'hermes'], dirs);
  assert.equal(retry.status, 0, retry.stderr);
  assert.match(retry.stdout, /已恢复上次中断的安装/);
  assert.equal(readFileSync(previous, 'utf8'), 'previous installation\n');
});

test('--no-skills does not create a host directory or launchers', () => {
  const dirs = layout();
  const result = run(['--no-skills'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /带我做案例/);
  assert.equal(existsSync(dirs.bin), false);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.workbuddy), false);
  assert.equal(existsSync(dirs.dsh), false);
});

test('autodetect installs only an existing host root', () => {
  const none = layout();
  const skipped = run([], none);
  assert.equal(skipped.status, 1, skipped.stderr);
  assert.match(skipped.stderr, /未检测到任何已存在的智能体宿主目录/);
  assert.match(skipped.stderr, /~\//);
  assert.match(skipped.stderr, /--hosts-json/);
  assert.match(skipped.stderr, /--no-skills/);
  assert.doesNotMatch(skipped.stdout, /安装完成|开始第一次数据分析/);
  assert.equal(existsSync(none.bin), false);

  const hermesOnly = layout();
  mkdirSync(hermesOnly.hermes);
  const detected = run([], hermesOnly);
  assert.equal(detected.status, 0, detected.stderr);
  assert.equal(existsSync(skillFile(hermesOnly.hermes, 'aol')), true);
  assert.equal(existsSync(hermesOnly.claude), false);
  assert.equal(existsSync(hermesOnly.cursor), false);
  assert.equal(existsSync(hermesOnly.workbuddy), false);
  assert.equal(existsSync(hermesOnly.dsh), false);

  const both = layout();
  mkdirSync(both.claude);
  mkdirSync(both.hermes);
  const installed = run([], both);
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(existsSync(skillFile(both.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(both.hermes, 'aol')), true);
});

test('launchers run from a directory that is not the checkout', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'claudecode'], dirs).status, 0);
  const work = mkdtempSync(path.join(tmpdir(), 'ontology-work-'));
  const env = { ...process.env, PATH: `${dirs.bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete env.ONTOLOGY_REPO_ROOT;
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  const validate = path.join(dirs.bin, `aol-validate${suffix}`);
  const db = path.join(dirs.bin, `aol-db${suffix}`);
  const eq = path.join(dirs.bin, `aol-eq${suffix}`);
  if (process.platform === 'win32') {
    // cmd launchers cannot be asserted by executing them from a POSIX test run.
    assert.match(readFileSync(validate, 'utf8'), /bin\.js/);
    rmSync(work, { recursive: true, force: true });
    return;
  }
  const validated = spawnSync(validate, [ONTOLOGY], { cwd: work, encoding: 'utf8', env });
  assert.equal(validated.status, 0, validated.stderr);
  const version = spawnSync(db, ['--version'], { cwd: work, encoding: 'utf8', env });
  assert.equal(version.status, 0, version.stderr);
  assert.match(version.stdout, /aol-db v0\.1\.0/);
  const compared = spawnSync(eq, ['--kind', 'ontology', ONTOLOGY, ONTOLOGY], {
    cwd: work,
    encoding: 'utf8',
    env,
  });
  assert.equal(compared.status, 0, compared.stderr);
  assert.equal(compared.stdout.trim(), 'EQUAL');
  const copied = path.join(dirs.claude, 'skills', 'aol', 'scripts', 'aol-eq.mjs');
  const direct = spawnSync(process.execPath, [copied, '--kind', 'ontology', ONTOLOGY, ONTOLOGY], {
    cwd: work,
    encoding: 'utf8',
    env,
  });
  assert.equal(direct.status, 0, direct.stderr);
  assert.equal(direct.stdout.trim(), 'EQUAL');
  rmSync(work, { recursive: true, force: true });
});

test('an unmanaged command is kept unless --force is set', () => {
  const dirs = layout();
  mkdirSync(dirs.bin);
  const file = path.join(dirs.bin, process.platform === 'win32' ? 'aol-validate.cmd' : 'aol-validate');
  writeFileSync(file, 'echo foreign\n');
  const blocked = run(['--tool', 'hermes'], dirs);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.equal(readFileSync(file, 'utf8'), 'echo foreign\n');
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), false);
  const forced = run(['--tool', 'hermes', '--force'], dirs);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(readFileSync(file, 'utf8'), /managed-by: ontology-skills-installer/);
});

test('--force preserves directories that collide with a launcher file', (t) => {
  const dirs = layout();
  t.after(() => rmSync(dirs.base, { recursive: true, force: true }));
  const target = path.join(dirs.bin, process.platform === 'win32' ? 'aol-validate.cmd' : 'aol-validate');
  mkdirSync(target, { recursive: true });
  const unrelated = path.join(target, 'user-file');
  writeFileSync(unrelated, 'preserve this');
  const result = run(['--tool', 'claude', '--force'], dirs);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /目标路径不是可替换的文件/);
  assert.equal(readFileSync(unrelated, 'utf8'), 'preserve this');
  assert.equal(existsSync(dirs.claude), false);
});

test('uninstalling one host keeps launchers the other host still needs', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'claudecode', '--tool', 'hermes'], dirs).status, 0);
  mkdirSync(path.join(dirs.hermes, 'skills', 'my-custom-skill'), { recursive: true });
  writeFileSync(path.join(dirs.hermes, 'skills', 'my-custom-skill', 'SKILL.md'), '# mine\n');
  const other = path.join(dirs.bin, 'other-tool');
  writeFileSync(other, 'echo other\n');

  const dropHermes = run(['--uninstall', '--tool', 'hermes'], dirs);
  assert.equal(dropHermes.status, 0, dropHermes.stderr);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), false);
  assert.equal(existsSync(path.join(dirs.hermes, 'skills', 'my-custom-skill', 'SKILL.md')), true);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), true);

  const dropClaude = run(['--uninstall', '--tool', 'claudecode'], dirs);
  assert.equal(dropClaude.status, 0, dropClaude.stderr);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
  assert.equal(existsSync(launcher), false);
  assert.equal(readFileSync(other, 'utf8'), 'echo other\n');
});

test('renderLauncher quotes a repo path that contains spaces', () => {
  const text = renderLauncher('aol-db', { platform: 'linux', repoRoot: '/tmp/my repo' });
  assert.match(text, /managed-by: ontology-skills-installer/);
  assert.match(text, /ONTOLOGY_REPO_ROOT='\/tmp\/my repo'/);
  assert.match(text, /'\/tmp\/my repo\/tools\/aol-db\/dist\/bin\.js'/);
  const cmd = renderLauncher('aol-validate', { platform: 'win32', repoRoot: 'C:\\ontology-platform' });
  assert.match(cmd, /rem managed-by: ontology-skills-installer/);
  assert.doesNotMatch(cmd, /ONTOLOGY_REPO_ROOT/);
  assert.match(cmd, /aol-validator/);
});

test('cursor host root defaults to the home .cursor directory', async () => {
  const { hostRoot } = await import('./install.mjs');
  const home = path.join(homedir(), '.cursor');
  assert.equal(hostRoot('cursor', {}), home);
  assert.equal(hostRoot('cursor', { CURSOR_CONFIG_DIR: '   ' }), home);
  assert.equal(hostRoot('cursor', { CURSOR_CONFIG_DIR: '/tmp/cursor-root' }), '/tmp/cursor-root');
  assert.equal(hostRoot('claudecode', {}), path.join(homedir(), '.claude'));
  assert.equal(hostRoot('hermes', {}), path.join(homedir(), '.hermes'));
});

test('--tool cursor and --tool cursor-agent install the cursor host once', () => {
  const dirs = layout();
  const result = run(['--tool', 'cursor', '--tool', 'cursor-agent'], dirs);
  assert.equal(result.status, 0, result.stderr);
  for (const name of SKILLS) {
    assert.equal(existsSync(skillFile(dirs.cursor, name)), true, name);
  }
  const hits = result.stdout.split('\n').filter((line) => line.includes('已安装技能到'));
  assert.equal(hits.length, 1);
  assert.match(hits[0], /[/\\]cursor[/\\]skills$/);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.workbuddy), false);
  assert.equal(existsSync(dirs.dsh), false);
  for (const cmd of ['aol-validate', 'aol-db', 'aol-eq']) {
    const file = path.join(dirs.bin, process.platform === 'win32' ? `${cmd}.cmd` : cmd);
    assert.match(readFileSync(file, 'utf8'), /managed-by: ontology-skills-installer/);
  }
});

test('--tool claude --tool hermes --tool cursor installs all three hosts', () => {
  const dirs = layout();
  const result = run(['--tool', 'claude', '--tool', 'hermes', '--tool', 'cursor'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), true);
});

test('autodetect installs cursor when only its root exists', () => {
  const dirs = layout();
  mkdirSync(dirs.cursor);
  const result = run([], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), true);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.workbuddy), false);
  assert.equal(existsSync(dirs.dsh), false);

  const all = layout();
  mkdirSync(all.claude);
  mkdirSync(all.hermes);
  mkdirSync(all.cursor);
  const installed = run([], all);
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(existsSync(skillFile(all.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(all.hermes, 'aol')), true);
  assert.equal(existsSync(skillFile(all.cursor, 'aol')), true);
});

test('cursor install and uninstall leave skills-cursor alone', () => {
  const dirs = layout();
  const builtin = path.join(dirs.cursor, 'skills-cursor', 'x');
  mkdirSync(path.dirname(builtin), { recursive: true });
  writeFileSync(builtin, 'builtin\n');
  assert.equal(run(['--tool', 'cursor'], dirs).status, 0);
  assert.equal(readFileSync(builtin, 'utf8'), 'builtin\n');
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), true);

  const dropped = run(['--uninstall', '--tool', 'cursor'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), false);
  assert.equal(readFileSync(builtin, 'utf8'), 'builtin\n');
});

test('uninstalling cursor keeps launchers while another host still has skills', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'claudecode', '--tool', 'cursor'], dirs).status, 0);
  const custom = path.join(dirs.cursor, 'skills', 'my-custom-skill', 'SKILL.md');
  mkdirSync(path.dirname(custom), { recursive: true });
  writeFileSync(custom, '# mine\n');

  const dropped = run(['--uninstall', '--tool', 'cursor'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), false);
  assert.equal(readFileSync(custom, 'utf8'), '# mine\n');
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), true);
});

test('uninstall with no --tool removes managed skills from every host', () => {
  const dirs = layout();
  assert.equal(
    run(
      ['--tool', 'claudecode', '--tool', 'hermes', '--tool', 'cursor', '--tool', 'workbuddy', '--tool', 'dsh'],
      dirs,
    ).status,
    0,
  );
  const custom = path.join(dirs.dsh, 'skills', 'my-custom-skill', 'SKILL.md');
  mkdirSync(path.dirname(custom), { recursive: true });
  writeFileSync(custom, '# mine\n');

  const dropped = run(['--uninstall'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.match(
    dropped.stdout,
    /claudecode, hermes, cursor, workbuddy, dsh, agents, gemini, copilot, trae, trae-cn, qwenwork, mcode, qwenwork-intl, pi/,
  );
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(readFileSync(custom, 'utf8'), '# mine\n');
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), false);
});

test('workbuddy host root defaults to the home .workbuddy directory', async () => {
  const { hostRoot } = await import('./install.mjs');
  const home = path.join(homedir(), '.workbuddy');
  assert.equal(hostRoot('workbuddy', {}), home);
  assert.equal(hostRoot('workbuddy', { WORKBUDDY_CONFIG_DIR: '   ' }), home);
  assert.equal(hostRoot('workbuddy', { WORKBUDDY_CONFIG_DIR: '/tmp/workbuddy-root' }), '/tmp/workbuddy-root');
});

test('--tool workbuddy installs the workbuddy host and writes launchers', () => {
  const dirs = layout();
  const result = run(['--tool', 'workbuddy'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^开始安装 OntoRaison/m);
  assert.match(result.stdout, /Node v.* 已就绪/);
  assert.match(result.stdout, /已验证所需构建产物，跳过依赖安装和构建/);
  assert.match(result.stdout, /✓ 已安装 CLI 命令到/);
  const recommendation = result.stdout.indexOf('开始第一次数据分析：');
  const completion = result.stdout.indexOf('✓ OntoRaison 安装完成');
  const verification = result.stdout.indexOf('✓ 安装验收通过');
  const pathHint = result.stdout.indexOf('可选：若想在终端直接输入');
  assert.ok(verification > result.stdout.indexOf('已安装技能到'));
  assert.ok(completion > verification);
  assert.ok(recommendation > completion);
  assert.ok(pathHint > recommendation, result.stdout);
  assert.match(result.stdout, /做案例无需设置 PATH 或重开终端/);
  assert.match(result.stdout, /直接问一个想弄清楚的业务问题/);
  assert.doesNotMatch(result.stdout, /让我们来一次数据分析吧/);
  for (const name of SKILLS) {
    assert.equal(existsSync(skillFile(dirs.workbuddy, name)), true, name);
  }
  const hits = result.stdout.split('\n').filter((line) => line.includes('已安装技能到'));
  assert.equal(hits.length, 1);
  assert.match(hits[0], /[/\\]workbuddy[/\\]skills$/);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.dsh), false);
  for (const cmd of ['aol-validate', 'aol-db', 'aol-eq']) {
    const file = path.join(dirs.bin, process.platform === 'win32' ? `${cmd}.cmd` : cmd);
    assert.match(readFileSync(file, 'utf8'), /managed-by: ontology-skills-installer/);
  }
});

test('--tool codebuddy is an unknown host and exits 2', () => {
  const dirs = layout();
  const result = run(['--tool', 'codebuddy'], dirs);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(existsSync(dirs.workbuddy), false);
});

test('--tool claude --tool hermes --tool cursor --tool workbuddy installs all four hosts', () => {
  const dirs = layout();
  const result = run(
    ['--tool', 'claude', '--tool', 'hermes', '--tool', 'cursor', '--tool', 'workbuddy'],
    dirs,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);
});

test('autodetect installs workbuddy when only its root exists', () => {
  const dirs = layout();
  mkdirSync(dirs.workbuddy);
  const result = run([], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.dsh), false);
});

test('workbuddy install and uninstall leave its other directories alone', () => {
  const dirs = layout();
  const plugin = path.join(dirs.workbuddy, 'plugins', 'x');
  const marketplace = path.join(dirs.workbuddy, 'skills-marketplace', 'x');
  for (const file of [plugin, marketplace]) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'keep\n');
  }
  assert.equal(run(['--tool', 'workbuddy'], dirs).status, 0);
  assert.equal(readFileSync(plugin, 'utf8'), 'keep\n');
  assert.equal(readFileSync(marketplace, 'utf8'), 'keep\n');
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);

  const dropped = run(['--uninstall', '--tool', 'workbuddy'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), false);
  assert.equal(readFileSync(plugin, 'utf8'), 'keep\n');
  assert.equal(readFileSync(marketplace, 'utf8'), 'keep\n');
});

test('uninstalling workbuddy keeps launchers while another host still has skills', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'claudecode', '--tool', 'workbuddy'], dirs).status, 0);
  const custom = path.join(dirs.workbuddy, 'skills', 'my-custom-skill', 'SKILL.md');
  mkdirSync(path.dirname(custom), { recursive: true });
  writeFileSync(custom, '# mine\n');

  const dropped = run(['--uninstall', '--tool', 'workbuddy'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), false);
  assert.equal(readFileSync(custom, 'utf8'), '# mine\n');
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), true);
});

test('dsh host root defaults to the home .dsh directory', async () => {
  const { hostRoot } = await import('./install.mjs');
  const home = path.join(homedir(), '.dsh');
  assert.equal(hostRoot('dsh', {}), home);
  assert.equal(hostRoot('dsh', { DSH_HOME: '   ' }), home);
  assert.equal(hostRoot('dsh', { DSH_HOME: '/tmp/dsh-root' }), '/tmp/dsh-root');
});

test('--tool dsh and --tool deepseek-harness install the dsh host once', () => {
  const dirs = layout();
  const result = run(['--tool', 'dsh', '--tool', 'deepseek-harness'], dirs);
  assert.equal(result.status, 0, result.stderr);
  for (const name of SKILLS) {
    assert.equal(existsSync(skillFile(dirs.dsh, name)), true, name);
  }
  const hits = result.stdout.split('\n').filter((line) => line.includes('已安装技能到'));
  assert.equal(hits.length, 1);
  assert.match(hits[0], /[/\\]dsh[/\\]skills$/);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.workbuddy), false);
  for (const cmd of ['aol-validate', 'aol-db', 'aol-eq']) {
    const file = path.join(dirs.bin, process.platform === 'win32' ? `${cmd}.cmd` : cmd);
    assert.match(readFileSync(file, 'utf8'), /managed-by: ontology-skills-installer/);
  }
});

test('--tool deepseek is an unknown host and exits 2', () => {
  const dirs = layout();
  const result = run(['--tool', 'deepseek'], dirs);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(existsSync(dirs.dsh), false);
});

test('--tool claude --tool hermes --tool cursor --tool workbuddy --tool dsh installs all five hosts', () => {
  const dirs = layout();
  const result = run(
    ['--tool', 'claude', '--tool', 'hermes', '--tool', 'cursor', '--tool', 'workbuddy', '--tool', 'dsh'],
    dirs,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.hermes, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.cursor, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), true);
});

test('autodetect installs dsh when only its root exists', () => {
  const dirs = layout();
  mkdirSync(dirs.dsh);
  const result = run([], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), true);
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.hermes), false);
  assert.equal(existsSync(dirs.cursor), false);
  assert.equal(existsSync(dirs.workbuddy), false);
});

test('dsh install and uninstall leave its other directories alone', () => {
  const dirs = layout();
  const profile = path.join(dirs.dsh, 'profiles', 'x');
  const storage = path.join(dirs.dsh, 'storages', 'x');
  const foreign = path.join(dirs.dsh, 'skills', 'impeccable', 'SKILL.md');
  for (const file of [profile, storage, foreign]) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'keep\n');
  }
  assert.equal(run(['--tool', 'dsh'], dirs).status, 0);
  assert.equal(readFileSync(profile, 'utf8'), 'keep\n');
  assert.equal(readFileSync(storage, 'utf8'), 'keep\n');
  assert.equal(readFileSync(foreign, 'utf8'), 'keep\n');
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), true);

  const dropped = run(['--uninstall', '--tool', 'dsh'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(readFileSync(profile, 'utf8'), 'keep\n');
  assert.equal(readFileSync(storage, 'utf8'), 'keep\n');
  assert.equal(readFileSync(foreign, 'utf8'), 'keep\n');
});

test('uninstalling dsh keeps launchers while another host still has skills', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'claudecode', '--tool', 'dsh'], dirs).status, 0);
  const custom = path.join(dirs.dsh, 'skills', 'my-custom-skill', 'SKILL.md');
  mkdirSync(path.dirname(custom), { recursive: true });
  writeFileSync(custom, '# mine\n');

  const dropped = run(['--uninstall', '--tool', 'dsh'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(readFileSync(custom, 'utf8'), '# mine\n');
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), true);
});

test('renderCheckoutPointerFile keeps a path with spaces on its own line', async () => {
  const { renderCheckoutPointerFile } = await import('./install.mjs');
  const text = renderCheckoutPointerFile('/tmp/my repo');
  assert.equal(text, '# managed-by: ontology-skills-installer\n/tmp/my repo\n');
});

test('install writes .ontology-checkout on every selected host', () => {
  const dirs = layout();
  const result = run(
    ['--tool', 'claude', '--tool', 'hermes', '--tool', 'cursor', '--tool', 'workbuddy', '--tool', 'dsh'],
    dirs,
  );
  assert.equal(result.status, 0, result.stderr);
  const expected = `# managed-by: ontology-skills-installer\n${ROOT}\n`;
  for (const host of [dirs.claude, dirs.hermes, dirs.cursor, dirs.workbuddy, dirs.dsh]) {
    assert.equal(readFileSync(path.join(host, '.ontology-checkout'), 'utf8'), expected);
  }
  assert.equal(
    readFileSync(path.join(dirs.claude, 'skills', 'aol', '.ontology-checkout'), 'utf8').trim(),
    ROOT,
  );
});

test('install replaces a managed .ontology-checkout with this checkout', () => {
  const dirs = layout();
  mkdirSync(dirs.workbuddy);
  const pointer = path.join(dirs.workbuddy, '.ontology-checkout');
  writeFileSync(pointer, '# managed-by: ontology-skills-installer\n/old/checkout\n');
  const result = run(['--tool', 'workbuddy'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(pointer, 'utf8'), `# managed-by: ontology-skills-installer\n${ROOT}\n`);
});

test('--no-skills does not write or remove .ontology-checkout', () => {
  const dirs = layout();
  mkdirSync(dirs.dsh);
  const pointer = path.join(dirs.dsh, '.ontology-checkout');
  writeFileSync(pointer, '# managed-by: ontology-skills-installer\n/old/checkout\n');
  const result = run(['--no-skills'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(pointer, 'utf8'), '# managed-by: ontology-skills-installer\n/old/checkout\n');
  assert.equal(existsSync(dirs.bin), false);
});

test('no detected host does not create .ontology-checkout', () => {
  const dirs = layout();
  const result = run([], dirs);
  assert.equal(result.status, 1, result.stderr);
  for (const host of [dirs.claude, dirs.hermes, dirs.cursor, dirs.workbuddy, dirs.dsh]) {
    assert.equal(existsSync(path.join(host, '.ontology-checkout')), false);
  }
});

test('a foreign .ontology-checkout is kept unless --force is set', () => {
  const dirs = layout();
  mkdirSync(dirs.dsh);
  const pointer = path.join(dirs.dsh, '.ontology-checkout');
  writeFileSync(pointer, 'user note\n');
  const blocked = run(['--tool', 'dsh'], dirs);
  assert.equal(blocked.status, 1);
  assert.equal(readFileSync(pointer, 'utf8'), 'user note\n');
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(existsSync(dirs.bin), false);
  assert.match(blocked.stderr, /--force/);
  assert.equal(blocked.stderr.includes(pointer), true);

  const forced = run(['--tool', 'dsh', '--force'], dirs);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(readFileSync(pointer, 'utf8'), `# managed-by: ontology-skills-installer\n${ROOT}\n`);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), true);
});

test('foreign pointers block every selected host', () => {
  const dirs = layout();
  mkdirSync(dirs.claude);
  mkdirSync(dirs.dsh);
  const claudePointer = path.join(dirs.claude, '.ontology-checkout');
  const dshPointer = path.join(dirs.dsh, '.ontology-checkout');
  writeFileSync(claudePointer, 'mine\n');
  writeFileSync(dshPointer, 'also mine\n');
  const blocked = run(['--tool', 'claudecode', '--tool', 'dsh', '--tool', 'workbuddy'], dirs);
  assert.equal(blocked.status, 1);
  assert.equal(readFileSync(claudePointer, 'utf8'), 'mine\n');
  assert.equal(readFileSync(dshPointer, 'utf8'), 'also mine\n');
  assert.equal(blocked.stderr.includes(claudePointer), true);
  assert.equal(blocked.stderr.includes(dshPointer), true);
  assert.equal(existsSync(dirs.workbuddy), false);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(existsSync(dirs.bin), false);
});

test('uninstall removes only the managed pointer of the targeted host', () => {
  const dirs = layout();
  assert.equal(run(['--tool', 'workbuddy', '--tool', 'dsh'], dirs).status, 0);
  const workbuddy = path.join(dirs.workbuddy, '.ontology-checkout');
  const dsh = path.join(dirs.dsh, '.ontology-checkout');
  const dropped = run(['--uninstall', '--tool', 'dsh'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(existsSync(dsh), false);
  assert.equal(existsSync(workbuddy), true);
  assert.equal(existsSync(skillFile(dirs.workbuddy, 'aol')), true);
  const launcher = path.join(dirs.bin, process.platform === 'win32' ? 'aol-db.cmd' : 'aol-db');
  assert.equal(existsSync(launcher), true);
});

test('uninstall leaves a foreign .ontology-checkout in place', () => {
  const dirs = layout();
  mkdirSync(dirs.dsh);
  const pointer = path.join(dirs.dsh, '.ontology-checkout');
  writeFileSync(pointer, 'user note\n');
  const dropped = run(['--uninstall', '--tool', 'dsh'], dirs);
  assert.equal(dropped.status, 0, dropped.stderr);
  assert.equal(readFileSync(pointer, 'utf8'), 'user note\n');
});

test('aol-guide reads the host pointer from the skill directory', () => {
  const text = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-guide', 'SKILL.md'), 'utf8');
  assert.match(text, /不要从当前工作目录猜这些文件/);
  assert.match(text, /当前工作目录同时有 `skills\/aol\/SKILL\.md` 和 `scripts\/install\.mjs`/);
  assert.match(text, /往上\**四\**级/);
  assert.doesNotMatch(text, /往上三级的/);
  assert.match(text, /project-data:/);
  assert.match(text, /跳过空行和去掉首尾空白（含回车）后以 `#` 开头的行/);
  assert.match(text, /剩下的第一行去掉首尾空白（含回车），整行当作仓库路径/);
  assert.match(text, /该行必须是绝对路径|第一行必须是绝对路径/);
  assert.match(
    text,
    /`<路径>\/skills\/aol\/SKILL\.md` 和 `<路径>\/scripts\/install\.mjs` 都必须存在/,
  );
  assert.match(text, /失败原因只写实际发生的一种：文件不存在、文件读不到、路径不是绝对路径、路径下缺少那两个文件/);
  assert.match(text, /列出案例之前，先按「仓库」一节确定仓库根/);
  assert.match(text, /使用选案时确定的仓库根/);
  assert.match(text, /打开 OntoRaison 仓库根目录后再开始/);
  assert.doesNotMatch(text, /只在 OntoRaison 仓库根目录工作/);

  // 真算路径：从 aol-guide/SKILL.md 所在目录往上四级必须到达宿主根（即 .ontology-checkout 所在目录）
  const guideDir = path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-guide');
  let up = guideDir;
  for (let i = 0; i < 4; i++) up = path.dirname(up);
  assert.equal(up, ROOT, `aol-guide 往上四级 (${up}) 必须等于仓库根 (${ROOT})`);
});

test('aol entry and aol-creator split keep build and edit workflows reachable', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  const base = path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-creator');
  const creator = readFileSync(path.join(base, 'SKILL.md'), 'utf8');
  const read = (name) => readFileSync(path.join(base, 'references', name), 'utf8');
  assert.match(entry, /aol-creator`? §2\.1/);
  assert.match(entry, /references\/edit\.md/);
  assert.doesNotMatch(entry, /保存编辑基线/);
  assert.match(creator, /### 2\.1 编辑模式入口/);
  assert.match(creator, /### 2\.2 首次建档模式/);
  assert.match(creator, /首次建档模式例外/);
  const edit = read('edit.md');
  assert.match(edit, /## 2\.1 编辑模式/);
  assert.match(edit, /由 `aol` §1\.3 进入时/);
  assert.match(edit, /保存编辑基线/);
  assert.match(edit, /做最小修改，检查依赖/);
  assert.match(edit, /失败与冲突/);
  const publish = read('publish.md');
  assert.match(publish, /#### 7\.7\.5 保存新版本/);
  assert.match(publish, /source: "agent", changeDescription: \$note/);
  assert.doesNotMatch(publish, /\/ontologies\/\$ID\/draft/);
  const create = read('create.md');
  assert.match(create, /## 3\. Stage 1/);
  assert.match(create, /## 5\. Stage 3/);
  assert.match(create, /## 6\. Stage 4/);
  const modeling = read('modeling.md');
  assert.match(modeling, /### 8\.1 领域本体构建核心原则/);
  assert.match(modeling, /### 8\.7 关系声明/);
  assert.match(modeling, /### 8\.12 命名个体/);
  const metrics = read('metrics.md');
  assert.match(metrics, /### 8\.6 指标定义 metrics 与评判标准 standards/);
  assert.match(metrics, /### 8\.6\.1/);
  assert.match(metrics, /### 8\.6\.2/);
  const schema = read('schema.md');
  assert.match(schema, /## 4\. Stage 2/);
  assert.match(schema, /## 8\.4 数据库 schema 映射与表角色分类/);
  const binding = read('binding.md');
  assert.match(binding, /### 7\.1 进入条件/);
  assert.match(binding, /### 7\.6 校验与输出/);
  const mapping = readFileSync(path.join(base, '..', 'aol-data-binding', 'SKILL.md'), 'utf8');
  assert.match(binding, /\.\.\/\.\.\/aol-data-binding\/SKILL\.md` §6.*validatePair/);
  assert.match(mapping, /49 条规则：23 条本体规则 .*26 条绑定规则/);
  assert.doesNotMatch(binding, /绑定规则 \d+ 条/);
});

test('aol entry resolves its checkout once before starting', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  const runtime = readFileSync(path.join(ROOT, 'skills', 'aol', 'references', 'runtime.md'), 'utf8');
  assert.match(entry, /references\/runtime\.md/);
  const corpus = entry + runtime;
  assert.match(corpus, /\.ontology-checkout/);
  assert.match(runtime, /不要按宿主名字猜/);
  assert.match(runtime, /45 秒/);
  assert.doesNotMatch(corpus, /最长 90 秒/);
  assert.doesNotMatch(corpus, /focus=<ClassName>/);
  assert.doesNotMatch(entry, /npx aol-validate <file>/);
  assert.match(runtime, /项目数据隔离/);
  assert.match(runtime, /--data-dir/);
});

test('aol is the single entry with intent-based onboarding copy', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  const firstRun = readFileSync(path.join(ROOT, 'skills', 'aol', 'references', 'first-run.md'), 'utf8');
  const dataIntake = readFileSync(path.join(ROOT, 'skills', 'aol', 'references', 'data-intake.md'), 'utf8');
  const confirmation = readFileSync(path.join(ROOT, 'skills', 'aol', 'references', 'confirmation.md'), 'utf8');
  const onboarding = readFileSync(path.join(ROOT, 'skills', 'aol', 'references', 'onboarding.md'), 'utf8');
  const entryOnly = [
    /^name: aol$/m, /OntoRaison 的唯一入口/, /需要用到自己的业务\/经营数据/, /新建、修改、删除本体/,
    /第一次使用、带我做案例、打开编辑器/, /改数据源、看用户手册/, /不确定时也先加载/, /不需要业务数据的问题/,
    /不认识的词先按业务问题接住/, /不依赖固定说法/, /不要因为措辞不像「分析」/, /不要求任何固定口令/,
    /没有可用本体/, /唯一命中/, /直接按该本体分析/,
  ];
  for (const re of entryOnly) assert.match(entry, re);
  assert.doesNotMatch(entry, /Not for pure AOL syntax/);
  assert.match(firstRun, /业务逻辑图（本体）/);
  assert.match(firstRun, /发布前不打开平台页面/);
  assert.doesNotMatch(firstRun, /三样/);
  assert.match(firstRun + onboarding + dataIntake, /四条路一次给全/);
  assert.match(firstRun + onboarding, /AI 扩容，人类判断/);
  assert.match(confirmation, /值得核三档|值得核/);
  assert.match(entry + firstRun + onboarding + confirmation, /第一次建档|首次建档/);
});

test('aol entry delegates display, install-consent and terminology rules without losing source text', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  const refs = ['first-run.md', 'data-intake.md', 'confirmation.md', 'onboarding.md', 'features-tour.md', 'runtime.md']
    .map((name) => readFileSync(path.join(ROOT, 'skills', 'aol', 'references', name), 'utf8'))
    .join('\n');
  const guide = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-guide', 'SKILL.md'), 'utf8');
  const pack = [entry, refs, guide].join('\n');
  assert.match(pack, /链接文字与地址完全相同/);
  assert.match(pack, /不代表用户看到了页面/);
  assert.match(pack, /不要自行动手安装、构建或重建/);
  assert.match(pack, /四条路一次给全/);
  assert.match(pack, /子技能面向用户的输出同样遵守/);
  assert.match(pack, /临时目录/);
  assert.match(pack, /展示后不要结束本轮/);
  assert.match(pack, /展示不是终点/);
  assert.match(pack, /固定 8 项、顺序不变/);
  assert.match(pack, /页面上也能编辑/);
  assert.match(pack, /最可能出错的 top 3/);
  assert.match(pack, /创建本体、修改本体、新增指标/);
  assert.match(pack, /用户手册 \/ 使用手册 \/ 操作说明/);
  assert.doesNotMatch(entry, /示例固定/);
  assert.doesNotMatch(entry, /按用户业务替换/);
  assert.match(pack, /不要把整轮问题交给它后直接采用它的答案/);
  assert.match(entry, /文件和表格类问题也走完整首启/);
  assert.match(entry, /用户一上来就带 Excel\/CSV 并问业务问题/);
  assert.match(entry, /不加载子技能、不进入分析/);
  assert.match(entry, /先分清实例还是模型/);
  assert.match(entry, /是新建一台具体设备，还是先把/);
  assert.match(pack, /没有本体、也不是在填数据源时/);
  assert.match(pack, /按需打开页面/);
  assert.match(entry, /日常分析中维护本体/);
  assert.match(entry, /先查已有本体，再问数据从哪来/);
  assert.match(entry, /命中后\*\*不要问数据来源\*\*/);
  assert.match(entry, /先收需求与数据位置，再给结果与推测，最后做启动引导/);
  assert.match(pack, /AI 扩容，人类判断/);
  assert.match(entry, /references\/onboarding\.md/);
  assert.match(entry, /不能省掉第 2 步/);
  assert.match(pack, /要不要把这几条补进业务逻辑图（本体）/);
  assert.match(entry + refs, /一次分析最多问一次/);
  assert.match(refs, /按 `agent-ontology-language` 定义的本体语义结构/);
  assert.match(refs, /不要按行业或关键词套固定规则/);
  assert.match(refs, /用户只要一个数字时，先给数字/);
});

test('aol-analyzer checks preconditions and separates file mode from inference', () => {
  const analyzer = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-analyzer', 'SKILL.md'), 'utf8');
  assert.match(analyzer, /前置检查/);
  assert.match(analyzer, /加载 `aol` §1/);
  assert.match(analyzer, /0a 没有可用本体/);
  assert.match(analyzer, /0b 有本体、没有绑定、用户给的是文件/);
  assert.match(analyzer, /口径来源与缺口/);
  assert.equal(
    existsSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-analyzer', 'references', 'file-mode.md')),
    true,
  );
});

test('aol ships evals for natural business questions', () => {
  const evals = JSON.parse(
    readFileSync(path.join(ROOT, 'skills', 'aol', 'evals', 'evals.json'), 'utf8'),
  );
  assert.equal(evals.skill_name, 'aol');
  assert.ok(evals.evals.length >= 5);
  assert.match(JSON.stringify(evals), /上个月哪个渠道没达标/);
});

test('aol feature examples keep a fixed 8-item order', () => {
  const tour = readFileSync(
    path.join(ROOT, 'skills', 'aol', 'references', 'features-tour.md'),
    'utf8',
  );
  const labels = [
    '创建本体',
    '修改本体',
    '新增指标',
    '修改指标',
    '修改关系',
    '基于本体问数',
    '基于本体分析',
    '用户手册',
  ];
  let last = -1;
  for (const label of labels) {
    const at = tour.indexOf(label);
    assert.ok(at > last, `${label} 顺序不对`);
    last = at;
  }
  assert.match(tour, /标题和顺序固定/);
  assert.match(tour, /只把示例里的业务内容/);
  assert.match(tour, /不要带 `\/aol` 前缀/);
  assert.doesNotMatch(tour, /`\/aol 帮我创建一个生产设备本体`/);
});

test('aol-guide uses the paired business-logic term in user-facing copy', () => {
  const guide = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-guide', 'SKILL.md'), 'utf8');
  assert.match(guide, /业务逻辑图（本体）/);
  assert.doesNotMatch(guide, /已建好的本体/);
  assert.doesNotMatch(guide, /查看本体/);
  assert.doesNotMatch(guide, /按照本体规则重算/);
  assert.match(guide, /练习数据是虚构的/);
  assert.match(guide, /练习数据缺用户问题所需的表或字段/);
  assert.match(guide, /用户手册模式/);
  assert.match(guide, /不要用「按这个字段算，结果更像题目/);
});

test('every sub-skill follows the in-package reference convention', () => {
  for (const name of SUB_SKILLS) {
    const text = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', name, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp('^name: ' + name + '$', 'm'), name);
    assert.doesNotMatch(text, /parent: aol/, name);
    assert.doesNotMatch(text, /role: sub-skill/, name);
    assert.doesNotMatch(text, /【AOL 子技能/, name);
    assert.match(text, /本包内引用约定/, name);
  }
});

test('install removes legacy aol-editor and ontology-* skill directories', () => {
  const dirs = layout();
  const skills = path.join(dirs.claude, 'skills');
  const legacy = [
    ['aol-editor', 'OntoRaison usage guide and editor entry'],
    ['aol-creator', '【AOL 子技能·由 aol 加载】Build a business-domain ontology'],
    ['ontology-editor', 'OntoRaison usage guide and editor entry'],
    ['ontology-guide', 'Guide a user through an OntoRaison case'],
  ];
  for (const [name, description] of legacy) {
    mkdirSync(path.join(skills, name), { recursive: true });
    writeFileSync(
      path.join(skills, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n---\n`,
    );
  }
  // The name is the authorization: a legacy directory is removed by name even
  // when its SKILL.md was edited, replaced by an unrelated description, or lost.
  mkdirSync(path.join(skills, 'ontology-use'), { recursive: true });
  writeFileSync(
    path.join(skills, 'ontology-use', 'SKILL.md'),
    '---\nname: ontology-use\ndescription: unrelated third-party skill\n---\n',
  );
  mkdirSync(path.join(skills, 'aol-db'), { recursive: true });

  const result = run(['--tool', 'claudecode'], dirs);
  assert.equal(result.status, 0, result.stderr);
  for (const [name] of legacy) {
    assert.equal(existsSync(path.join(skills, name)), false, name);
  }
  assert.equal(existsSync(path.join(skills, 'ontology-use')), false);
  assert.equal(existsSync(path.join(skills, 'aol-db')), false);
  assert.match(result.stdout, /✓ 已移除旧版技能目录 /);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.match(result.stdout, /✓ 技能目录：aol/);
});

test('hostRoot reads the registry root for every added host', async () => {
  const { hostRoot } = await import('./install.mjs');
  const cases = [
    ['agents', 'AGENTS_HOME', '.agents'],
    ['gemini', 'GEMINI_HOME', '.gemini'],
    ['copilot', 'COPILOT_HOME', '.copilot'],
    ['trae', 'TRAE_HOME', '.trae'],
    ['trae-cn', 'TRAE_CN_HOME', '.trae-cn'],
    ['qwenwork', 'QWENWORK_HOME', '.qwenworkcn'],
    ['qwenwork-intl', 'QWENWORK_INTL_HOME', '.qwenwork'],
    ['mcode', 'MINIMAX_DATA_DIR', '.minimax'],
  ];
  for (const [id, envVar, root] of cases) {
    assert.equal(hostRoot(id, {}), path.join(homedir(), root), id);
    assert.equal(hostRoot(id, { [envVar]: '   ' }), path.join(homedir(), root), id);
    assert.equal(hostRoot(id, { [envVar]: `/tmp/${id}` }), `/tmp/${id}`, id);
  }
});

test('--tool aliases install each added host once', () => {
  const pairs = [
    [['agents', 'agent-skills', 'codex', 'codex-cli'], 'agents'],
    [['gemini', 'gemini-cli'], 'gemini'],
    [['copilot', 'github-copilot'], 'copilot'],
    [['trae'], 'trae'],
    [['trae-cn', 'traecn'], 'traeCn'],
    [['qwenwork', 'qwenworkcn'], 'qwenwork'],
    [['qwenwork-intl', 'qwenwork-global'], 'qwenworkIntl'],
    [['mcode', 'minimaxcode', 'minimax-code'], 'mcode'],
  ];
  for (const [aliases, key] of pairs) {
    const dirs = layout();
    const args = aliases.flatMap((alias) => ['--tool', alias]);
    const result = run(args, dirs);
    assert.equal(result.status, 0, `${aliases.join('/')}: ${result.stderr}`);
    for (const name of SKILLS) {
      assert.equal(existsSync(skillFile(dirs[key], name)), true, `${aliases[0]}/${name}`);
    }
    const hits = result.stdout.split('\n').filter((line) => line.includes('已安装技能到'));
    assert.equal(hits.length, 1, aliases.join('/'));
    assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
  }
});

test('autodetect installs agents when only its root exists', () => {
  const dirs = layout();
  mkdirSync(dirs.agents);
  const result = run([], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.agents, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
  assert.equal(existsSync(skillFile(dirs.gemini, 'aol')), false);
});

test('autodetect skips agents when dsh or gemini is also present', () => {
  for (const key of ['dsh', 'gemini']) {
    const dirs = layout();
    mkdirSync(dirs.agents);
    mkdirSync(dirs[key]);
    const result = run([], dirs);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(skillFile(dirs[key], 'aol')), true, key);
    assert.equal(existsSync(skillFile(dirs.agents, 'aol')), false, key);
  }
});

test('an explicit --tool agents installs even when a shared host is present', () => {
  const dirs = layout();
  mkdirSync(dirs.dsh);
  const result = run(['--tool', 'agents'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(skillFile(dirs.agents, 'aol')), true);
  assert.equal(existsSync(skillFile(dirs.dsh, 'aol')), false);
});

test('autodetect installs trae, trae-cn and the qwenwork hosts', () => {
  const dirs = layout();
  for (const key of ['trae', 'traeCn', 'qwenwork', 'qwenworkIntl']) mkdirSync(dirs[key]);
  const result = run([], dirs);
  assert.equal(result.status, 0, result.stderr);
  for (const key of ['trae', 'traeCn', 'qwenwork', 'qwenworkIntl']) {
    assert.equal(existsSync(skillFile(dirs[key], 'aol')), true, key);
  }
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), false);
});

function nodeFloor(file) {
  const text = readFileSync(path.join(ROOT, file), 'utf8');
  const shell = text.match(/^REQUIRED_NODE="(\d+\.\d+)"/m);
  if (shell) return shell[1];
  const major = text.match(/^set "REQUIRED_MAJOR=(\d+)"/m);
  const minor = text.match(/^set "REQUIRED_MINOR=(\d+)"/m);
  if (major && minor) return `${major[1]}.${minor[1]}`;
  throw new Error(`no Node floor in ${file}`);
}

test('every gate accepts the documented Node floor and the required dependencies accept it too', () => {
  const files = ['install.sh', 'start.sh', 'install.bat', 'start.bat'];
  const floors = files.map(nodeFloor);
  assert.deepEqual(
    floors,
    files.map(() => floors[0]),
    `Node floor drift between ${files.join(', ')}: ${floors.join(', ')}`,
  );

  const floor = `${floors[0]}.0`;
  const lock = JSON.parse(readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  const offenders = Object.entries(lock.packages)
    // Optional dependencies are installed even when their engines reject the runtime
    // and npm does not warn about them, so they do not constrain the gate.
    .filter(([key, pkg]) => key && !pkg.optional && pkg.engines?.node)
    .filter(([, pkg]) => !satisfies(floor, pkg.engines.node, { includePrerelease: true }))
    .map(([key, pkg]) => `${key}@${pkg.version} requires node ${pkg.engines.node}`);

  assert.deepEqual(
    offenders,
    [],
    `Node ${floor} passes the install gate but npm warns EBADENGINE for:\n${offenders.join('\n')}`,
  );
});


test('the unified aol skill ships every sub-skill under skills/aol/subskills', () => {
  const dirs = layout();
  const result = run(['--tool', 'claudecode'], dirs);
  assert.equal(result.status, 0, result.stderr);
  for (const name of SUB_SKILLS) {
    assert.equal(existsSync(subSkillFile(dirs.claude, name)), true, name);
    assert.equal(existsSync(path.join(dirs.claude, 'skills', name)), false, name);
  }
});

function pointerLines(file) {
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function projectSkills(project, projectRoot) {
  return path.join(project, projectRoot, 'skills', 'aol');
}

test('--project installs the skill pack inside the project only', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const result = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /项目级安装完成/);
  assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'SKILL.md')), true);
  for (const name of SUB_SKILLS) {
    assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'subskills', name, 'SKILL.md')), true, name);
  }
  const pointer = path.join(project, '.claude', '.ontology-checkout');
  const pointerText = readFileSync(pointer, 'utf8');
  assert.match(pointerText, /managed-by: ontology-skills-installer/);
  assert.equal(pointerLines(pointer)[0], ROOT);
  // 第三行是项目数据目录：平台库、数据源文件与端口记录都落在这里。
  const realProject = fs.realpathSync(project);
  assert.equal(pointerLines(pointer)[1].replace(/^project-data:\s*/, ''), path.join(realProject, '.ontoraison', 'data'));
  // 包内指针仍指向本仓，供包内脚本解析依赖（不携带 project-data 行）。
  assert.equal(pointerLines(path.join(projectSkills(project, '.claude'), '.ontology-checkout'))[0], ROOT);
  // 数据目录骨架：平台库、数据源文件与交付目录都预先建好。
  for (const dir of ['', 'datasources', 'ontologies']) {
    assert.equal(existsSync(path.join(project, '.ontoraison', 'data', dir)), true, dir || 'data');
  }
  // 只写项目内：用户级宿主根、CLI 启动器、事务目录都不存在。
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.bin), false);
  assert.equal(existsSync(path.join(project, '.ontoraison-install')), false);
});

test('--project autodetects existing project roots and honors overlaps', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(path.join(project, '.claude'), { recursive: true });
  mkdirSync(path.join(project, '.pi'), { recursive: true });
  const result = run(['--project', project], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'SKILL.md')), true);
  assert.equal(existsSync(path.join(projectSkills(project, '.pi'), 'SKILL.md')), true);
  // `.agents` 未存在，不自动创建：agents 仅在显式 --tool 时安装。
  assert.equal(existsSync(path.join(project, '.agents')), false);

  const empty = layout();
  const emptyProject = path.join(empty.base, 'biz-project');
  mkdirSync(emptyProject);
  const skipped = run(['--project', emptyProject], empty);
  assert.equal(skipped.status, 1, skipped.stderr);
  assert.match(skipped.stderr, /项目目录里没有检测到/);
  assert.match(skipped.stderr, /--tool/);
});

test('--project without a value installs into the current working directory', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const result = spawnSync(process.execPath, [INSTALL, '--project', '--tool', 'claude'], {
    encoding: 'utf8',
    cwd: project,
    env: { ...process.env, ...installEnv(dirs), ONTOLOGY_INSTALL_SKIP_DEPS: '1' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'SKILL.md')), true);
});

test('--project rejects unsupported hosts, the repo itself and missing dirs', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const unsupported = run(['--project', project, '--tool', 'workbuddy'], dirs);
  assert.equal(unsupported.status, 2);
  assert.match(unsupported.stderr, /不支持 --project/);

  const self = run(['--project', ROOT, '--tool', 'claude'], dirs);
  assert.equal(self.status, 2);
  assert.match(self.stderr, /不能是 OntoRaison 仓库本身/);

  const nested = run(['--project', path.join(ROOT, 'examples'), '--tool', 'claude'], dirs);
  assert.equal(nested.status, 2);
  assert.match(nested.stderr, /不能是 OntoRaison 仓库本身/);

  const missing = run(['--project', path.join(dirs.base, 'nope'), '--tool', 'claude'], dirs);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /项目目录不存在/);
});

test('--uninstall --project removes only project-level files', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const first = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(first.status, 0, first.stderr);
  const keep = path.join(project, '.claude', 'skills', 'keep.txt');
  writeFileSync(keep, 'keep me');

  const result = run(['--project', project, '--uninstall', '--tool', 'claude'], dirs);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /项目级技能/);
  assert.equal(existsSync(path.join(project, '.claude', 'skills', 'aol')), false);
  assert.equal(existsSync(path.join(project, '.claude', '.ontology-checkout')), false);
  assert.equal(existsSync(keep), true);
  assert.equal(existsSync(path.join(project, '.ontoraison-install')), false);
  // 用户级范围从未被动过：卸载也不触碰。
  assert.equal(existsSync(dirs.claude), false);
  assert.equal(existsSync(dirs.bin), false);
});

test('uninstalling a project keeps its .ontoraison data directory', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const install = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(install.status, 0, install.stderr);
  const db = path.join(project, '.ontoraison', 'data', 'ontology.db');
  writeFileSync(db, 'pretend-sqlite');
  const result = run(['--project', project, '--uninstall', '--tool', 'claude'], dirs);
  assert.equal(result.status, 0, result.stderr);
  // 数据是用户的业务资产：卸载只移技能与指针，不动 .ontoraison/。
  assert.equal(readFileSync(db, 'utf8'), 'pretend-sqlite');
});

test('upgrading a project install replaces the skill in place', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const first = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(first.status, 0, first.stderr);
  const marker = path.join(projectSkills(project, '.claude'), 'STALE.txt');
  writeFileSync(marker, 'stale');
  const second = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(existsSync(marker), false);
  assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'SKILL.md')), true);
});

test('project and user scopes install side by side without interference', () => {
  const dirs = layout();
  const project = path.join(dirs.base, 'biz-project');
  mkdirSync(project);
  const projectInstall = run(['--project', project, '--tool', 'claude'], dirs);
  assert.equal(projectInstall.status, 0, projectInstall.stderr);
  const userInstall = run(['--tool', 'claude'], dirs);
  assert.equal(userInstall.status, 0, userInstall.stderr);
  assert.equal(existsSync(path.join(projectSkills(project, '.claude'), 'SKILL.md')), true);
  assert.equal(existsSync(skillFile(dirs.claude, 'aol')), true);
  assert.equal(existsSync(path.join(dirs.bin, process.platform === 'win32' ? 'aol-validate.cmd' : 'aol-validate')), true);
});

test('aol entry routes to in-package sub-skill files instead of loading skills by name', () => {
  const entry = readFileSync(path.join(ROOT, 'skills', 'aol', 'SKILL.md'), 'utf8');
  assert.match(entry, /## 9\. 子技能路由/);
  assert.match(entry, /不要按技能名加载/);
  assert.doesNotMatch(entry, /当前工作目录同时有 `skills\/aol-creator\/SKILL\.md`/);
  for (const name of SUB_SKILLS) {
    assert.match(entry, new RegExp('skills/' + name + '/SKILL\\.md'), name);
  }
});

test('aol skill pack respects the entry size budget and ships the split reference set', () => {
  const base = path.join(ROOT, 'skills', 'aol');
  const creatorDir = path.join(base, 'subskills', 'aol-creator');
  const entry = readFileSync(path.join(base, 'SKILL.md'));
  const creator = readFileSync(path.join(creatorDir, 'SKILL.md'));
  assert.ok(entry.length <= 20 * 1024, `aol entry bytes=${entry.length}`);
  assert.ok(creator.length <= 10 * 1024, `creator entry bytes=${creator.length}`);
  const refs = ['create.md', 'edit.md', 'modeling.md', 'metrics.md', 'schema.md', 'binding.md', 'publish.md'];
  for (const name of refs) {
    const bytes = readFileSync(path.join(creatorDir, 'references', name)).length;
    assert.ok(bytes <= 16 * 1024, `${name} bytes=${bytes}`);
  }
  for (const name of ['runtime.md', 'first-run.md', 'confirmation.md', 'data-intake.md', 'onboarding.md', 'features-tour.md']) {
    const bytes = readFileSync(path.join(base, 'references', name)).length;
    assert.ok(bytes <= 16 * 1024, `${name} bytes=${bytes}`);
  }
  assert.ok(existsSync(path.join(base, 'subskills', 'agent-ontology-language', 'references', 'examples.md')));
});

const skillDir = path.join(ROOT, 'skills', 'aol');
const skillText = (file) => readFileSync(path.join(skillDir, file), 'utf8');
const creatorPath = 'subskills/aol-creator';
const creatorRef = (name) => skillText(creatorPath + '/references/' + name + '.md');

function tableRows(text, header) {
  const start = text.indexOf(header);
  assert.notEqual(start, -1, header);
  const rows = new Map();
  for (const line of text.slice(start).split('\n').slice(2)) {
    if (!line.startsWith('|')) break;
    const [key, ...values] = line.split('|').slice(1, -1).map((v) => v.trim());
    assert.ok(!rows.has(key), 'duplicate route: ' + key);
    rows.set(key, values);
  }
  return rows;
}

// Read the actual table, including which condition triggers each reference.
function checkCreatorRoutes(text) {
  const rows = tableRows(text, '| 场景 |');
  const expected = {
    '从零新建': { base: ['create', 'modeling'], DB: ['schema'], '指标/维度/标准': ['metrics'], 绑定: ['binding'], 发布: ['publish'] },
    '首次建档': { base: ['modeling'], 有库: ['schema', 'binding'], '指标/维度/标准': ['metrics'], 发布: ['publish'] },
    '练习案例': { base: ['modeling'], '指标/维度/标准': ['metrics'], 有绑定: ['schema', 'binding'], 发布: ['publish'] },
    '编辑已有本体': { base: ['edit'], '实体/关系/别名/标签': ['modeling'], '指标/维度/标准': ['metrics'], 'DDL/映射': ['schema'], 绑定: ['binding'], 写回: ['publish'] },
    '仅改文案': { base: ['edit'], 写回: ['publish'] },
    '指标/维度/标准（建改审）': { base: ['metrics'], 引用关系: ['modeling'] },
    'DDL/数据库': { base: ['schema'] },
    '绑定编排': { base: ['binding'] },
    '发布/回读': { base: ['publish'] },
    '只改绑定': { base: [] },
  };
  for (const [scene, rules] of Object.entries(expected)) {
    assert.ok(rows.has(scene), scene);
    const actual = {};
    for (const clause of rows.get(scene)[0].split('；')) {
      const [when, spec] = clause.includes('→') ? clause.split('→').map((v) => v.trim()) : ['base', clause];
      for (const [, name] of spec.matchAll(/`([^`]+)\.md`/g)) {
        assert.ok(creatorRef(name).trim(), scene + ': ' + name);
        (actual[when] ??= []).push(name);
      }
    }
    assert.deepEqual({ base: [], ...actual }, rules, scene);
  }
  assert.match(rows.get('首次建档')[0], /§2\.2/);
  assert.match(rows.get('练习案例')[0], /aol-guide/);
  assert.match(rows.get('仅改文案')[0], /跳过业务重建与建模检查/);
  assert.match(rows.get('只改绑定')[0], /移交 `aol-data-binding`/);
}

test('aol routes each scene to its required files and rejects broken or missing conditional reads', () => {
  const entry = skillText('SKILL.md');
  const rows = tableRows(entry, '| 触发场景 |');
  for (const [scene, skill] of [
    ['从零新建', 'aol-creator'], ['多步分析', 'aol-analyzer'], ['生成、审查', 'aol-data-binding'],
    ['只查 AOL', 'agent-ontology-language'], ['数据源只读', 'aol-db'], ['按本体查', 'aol-use'],
    ['不落库', 'aol-virtual-abox'], ['完整案例', 'aol-guide'], ['主动要求检查', 'aol-upgrade'],
  ]) {
    const row = [...rows].find(([name]) => name.startsWith(scene));
    assert.equal(row?.[1][0], '`subskills/' + skill + '/SKILL.md`', scene);
  }
  const files = [...rows.values()].map(([name]) => name.replaceAll('`', ''));
  assert.deepEqual(files.sort(), SUB_SKILLS.map((s) => 'subskills/' + s + '/SKILL.md').sort());
  for (const file of files) assert.ok(skillText(file).trim(), file);
  const creator = skillText(creatorPath + '/SKILL.md');
  checkCreatorRoutes(creator);
  assert.throws(() => checkCreatorRoutes(creator.replace('| 从零新建 | `create.md`', '| 从零新建 | `absent.md`')), /absent\.md/);
  const missing = creator.replace(/(\| 编辑已有本体 \|.*)；指标\/维度\/标准 → `metrics.md`/, '$1');
  assert.throws(() => checkCreatorRoutes(missing), /编辑已有本体/);
  assert.match(entry, /纯文案修改跳过业务重建/);
  assert.match(entry, /只改绑定由 `aol-data-binding` 主导/);
  assert.match(entry, /按阶段加载同级技能，避免无条件全读/);
  assert.match(creator, /不要一次性全读/);
});

test('aol resolves packaged Markdown references and numbered sections relative to the caller', () => {
  for (const file of fs.readdirSync(skillDir, { recursive: true })) {
    if (!file.endsWith('.md')) continue;
    const text = skillText(file);
    const refs = /(?:`([.\w/-]+\.md)`|\]\(([.\w/-]+\.md)\))(?: §(\d+(?:\.\d+)*))?/g;
    for (const [, inline, link, section] of text.matchAll(refs)) {
      const ref = inline ?? link;
      // Repository docs, external specifications and host configuration are not packaged.
      if (/^(?:spec\/|tools\/|skills\/|AGENTS\.md$|CLAUDE\.md$)/.test(ref)) continue;
      if (file === path.join('references', 'runtime.md') && ref === 'SKILL.md' && !section) continue;
      const relative = file === path.join(creatorPath, 'SKILL.md') && !ref.includes('/')
        ? path.join('references', ref) : ref;
      const target = path.join(path.dirname(file), relative);
      assert.ok(!target.startsWith('..') && existsSync(path.join(skillDir, target)), file + ' → ' + ref);
      if (!section) continue;
      const headings = [...skillText(target).matchAll(/^#+\s+(\d+(?:\.\d+)*)\.?(?:\s|$)/gm)];
      assert.ok(headings.some((match) => match[1] === section), file + ' → ' + ref + ' §' + section);
    }
  }
  for (const name of ['schema', 'publish']) {
    assert.match(creatorRef(name), /runtime\.md` §0\.2 启动平台|runtime\.md` §0\.2 启动，/);
    assert.doesNotMatch(creatorRef(name), /runtime\.md` §0\.1 启动/);
  }
});

test('aol routes confirmation-only maintenance separately from versioned edits', () => {
  const routes = tableRows(skillText('SKILL.md'), '| 用户意图 |');
  const confirmation = [...routes].filter(([intent]) => intent.includes('核验'));
  assert.equal(confirmation.length, 1);
  const [[intent, [route]]] = confirmation;
  assert.match(intent, /补建.*重建.*更新/);
  assert.doesNotMatch(intent + route, /改本体|aol-creator|edit\.md|publish\.md/);
  assert.match(route, /§4.*`references\/confirmation.md` §10/);
  assert.match(routes.get('改本体结构 / 属性 / 关系 / 指标')[0], /aol-creator.*§2\.1/);
  const section = skillText('references/confirmation.md').split('## 10. ')[1].split('## 11. ')[0];
  assert.match(section, /不建版本/);
  assert.match(section, /PUT .*confirmations/);
  assert.doesNotMatch(section, /POST .*versions/);
});

test('aol keeps local drafts unpublished across review, first build, edit and binding', () => {
  const runtime = skillText('references/runtime.md');
  const gate = runtime.slice(0, runtime.indexOf('## 0.2'));
  assert.match(gate, /只出本地文件.*不启动.*不探测/);
  assert.match(gate, /确认交付.*明确要求发布/);
  assert.match(skillText('SKILL.md'), /只出本地文件.*跳过.*平台/);
  assert.match(skillText('references/first-run.md'), /本地.*跳过第 7.*8 步/);
  for (const name of ['edit', 'publish', 'binding']) {
    const text = creatorRef(name);
    assert.match(text, /runtime\.md` §0\.1.*本地|本地.*runtime\.md` §0\.1/, name);
    assert.doesNotMatch(text, /接受该轮修订或确认交付时.*(?:补一次|重新从)/, name);
  }
});

test('aol limits Stage 4 gates to standard modeling and reports real validation errors', () => {
  const metrics = creatorRef('metrics');
  assert.doesNotMatch(metrics, /^仅当 Stage 4/m);
  assert.match(metrics, /标准交互建模.*Stage 4 用户确认/);
  const conditions = creatorRef('binding').split('### 7.1 ')[1].split('### 7.2 ')[0];
  assert.match(conditions, /标准交互建模.*Stage 4/);
  assert.match(conditions, /首次建档.*练习案例/);
  assert.doesNotMatch(creatorRef('create'), /0 error.*剩余 ERROR|metrics\.md` 的全部建模规则/);
});

test('guidance authoring and downstream interpretation stay unified', () => {
  const creatorDir = path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-creator', 'references');
  const metrics = readFileSync(path.join(creatorDir, 'metrics.md'), 'utf8');
  for (const term of ['公式', '聚合', '筛选', '去重', '业务计算顺序', '语义路径', '时间粒度', '不可加性', '边界与例外', '业务示例']) {
    assert.match(metrics, new RegExp(term), `guidance element ${term}`);
  }
  assert.match(metrics, /禁止写入 `guidance`/);
  assert.match(metrics, /SQL \/ Python \/ Pandas/);
  assert.match(metrics, /配置块/);
  assert.match(metrics, /文件路径/);
  assert.match(metrics, /本次会话的查询结果/);
  assert.match(metrics, /正例/);
  const example = metrics.split('**正例')[1].split('**反例')[0];
  assert.doesNotMatch(example, /SELECT |python |scripts\/|.csv\b|\x60\x60\x60sql/i);
  assert.match(example, /只计一次.*跨月退款[\s\S]*分母为零/);
  assert.match(metrics, /反例/);
  assert.match(metrics, /自检清单/);
  assert.match(metrics, /facts.*dimensions.*derivedFrom.*judgedBy/s);
  assert.match(metrics, /标准交互建模/);
  assert.match(metrics, /首次建档/);
  assert.match(metrics, /用户明确要求生成/);
  assert.match(metrics, /练习案例模式/);
  const guardrails = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-analyzer', 'references', 'metric-guardrails.md'), 'utf8');
  assert.match(guardrails, /长期业务规则/);
  assert.match(guardrails, /本次临时分析条件/);
  assert.match(guardrails, /不写回本体或 `guidance`/);
  assert.match(guardrails, /guidance` 语义读取/);
  const analyzer = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-analyzer', 'SKILL.md'), 'utf8');
  assert.match(analyzer, /长期规则/);
  assert.match(analyzer, /本次临时分析条件/);
  assert.match(analyzer, /不称作本体定义的指标值/);
  const lang = readFileSync(path.join(ROOT, 'skills', 'aol', 'subskills', 'agent-ontology-language', 'SKILL.md'), 'utf8');
  assert.match(lang, /aol-creator\/references\/metrics\.md` §8\.6\.1/);
  assert.match(lang, /字段合法性与核心语言规则/);
});

test('analysis keeps schema-based fallback and reports its evidence', () => {
  const analyzer = skillText('subskills/aol-analyzer/SKILL.md');
  const guardrails = skillText('subskills/aol-analyzer/references/metric-guardrails.md');
  const recipes = skillText('subskills/aol-virtual-abox/references/sql-recipes.md');
  assert.match(analyzer, /V6.*R3b.*探查来源/);
  assert.match(guardrails, /中间关系未绑定.*R3b.*aol-db schema/);
  assert.match(recipes, /## R3b.*[\s\S]*?aol-db schema.*探查补齐[\s\S]*?结果必须注明.*guidance.*schema 探查/);
  assert.match(skillText('subskills/aol-virtual-abox/SKILL.md'), /不得生成猜测性 SQL/);
});

// 2,048 bytes is one observed preview length, not a host-specific trigger threshold.
// Include line numbers and cut inside a UTF-8 line. A partial last line is not coverage.
function checkPreview(text) {
  const numbered = text.split('\n').map((s, i) => String(i + 1).padStart(5) + '→' + s).join('\n');
  for (const body of [text, numbered]) {
    const preview = Buffer.from(body).subarray(0, 2048).toString('utf8');
    assert.match(preview, /预览.*截断.*按缺失范围补读.*`offset`.*`limit`.*末行.*重读.*不得执行/);
  }
}

test('aol exposes recovery instructions in each entry preview, even with line numbers', () => {
  for (const file of ['SKILL.md', creatorPath + '/SKILL.md']) {
    const body = skillText(file);
    checkPreview(body);
    assert.match(body, /续读无进展/);
    assert.throws(() => checkPreview(body.replace('`offset`', '')), assert.AssertionError);
    assert.throws(() => checkPreview('x'.repeat(2048) + body), assert.AssertionError);
    assert.match(body, /实际返回内容/);
    assert.match(body, /调用成功不等于内容完整/);
    assert.match(body, /必读范围全部覆盖/);
    assert.match(body, /不要自行编造流程/);
  }
});

test('aol simulated line reads cover routed files without skipping lines cut mid-byte', () => {
  const creator = skillText(creatorPath + '/SKILL.md');
  const files = new Set(['SKILL.md', creatorPath + '/SKILL.md']);
  for (const [rule] of tableRows(creator, '| 场景 |').values()) {
    for (const [, name] of rule.matchAll(/`([^`]+\.md)`/g)) files.add(creatorPath + '/references/' + name);
  }
  // Model a host that returns numbered text without nextLine. Use only complete lines
  // to advance the one-based offset. Compare recovered bytes with the source.
  function recover(source, budget) {
    const lines = source.match(/[^\n]*\n|[^\n]+$/g);
    let offset = 1;
    const result = [];
    while (offset <= lines.length) {
      const limit = 32;
      const page = lines.slice(offset - 1, offset - 1 + limit)
        .map((line, i) => (offset + i) + '→' + line).join('');
      const preview = Buffer.from(page).subarray(0, budget).toString('utf8');
      const complete = preview === page ? preview : preview.slice(0, preview.lastIndexOf('\n') + 1);
      assert.ok(complete, 'no progress: stop and report missing line ' + offset);
      const start = offset;
      for (const match of complete.matchAll(/^(\d+)→([^\n]*\n|[^\n]+$)/gm)) {
        assert.equal(Number(match[1]), offset);
        result.push(match[2]);
        offset++;
      }
      assert.ok(offset > start, 'no complete numbered line at offset ' + offset);
    }
    return result.join('');
  }
  for (const file of files) {
    const source = skillText(file);
    assert.equal(recover(source, 2048), source, file);
  }
  assert.equal(recover('甲\n乙乙\n丙', 13), '甲\n乙乙\n丙');
  assert.throws(() => recover('甲'.repeat(1000), 2048), /no progress/);
});

test('install ships every new aol reference, including the creator split and runtime', () => {
  const dirs = layout();
  const result = run(['--tool', 'workbuddy'], dirs);
  assert.equal(result.status, 0, result.stderr);
  const skill = path.join(dirs.workbuddy, 'skills', 'aol');
  for (const rel of [
    ['SKILL.md'],
    ['subskills', 'aol-creator', 'SKILL.md'],
    ['references', 'runtime.md'],
    ['subskills', 'aol-creator', 'references', 'create.md'],
    ['subskills', 'aol-creator', 'references', 'edit.md'],
    ['subskills', 'aol-creator', 'references', 'modeling.md'],
    ['subskills', 'aol-creator', 'references', 'metrics.md'],
    ['subskills', 'aol-creator', 'references', 'schema.md'],
    ['subskills', 'aol-creator', 'references', 'binding.md'],
    ['subskills', 'aol-creator', 'references', 'publish.md'],
    ['subskills', 'agent-ontology-language', 'references', 'examples.md'],
  ]) {
    assert.equal(existsSync(path.join(skill, ...rel)), true, rel.join('/'));
    assert.equal(
      readFileSync(path.join(skill, ...rel), 'utf8'),
      readFileSync(path.join(ROOT, 'skills', 'aol', ...rel), 'utf8'),
      rel.join('/'),
    );
  }
});

test('split files keep the original business modeling and publishing rules', () => {
  const base = path.join(ROOT, 'skills', 'aol', 'subskills', 'aol-creator', 'references');
  const read = (name) => readFileSync(path.join(base, name), 'utf8');
  const modeling = read('modeling.md');
  const schema = read('schema.md');
  assert.match(schema, /1:1 建类仅适用于核心实体表/);
  assert.match(schema, /表角色分类/);
  assert.match(modeling, /核心原则/);
  assert.match(modeling, /单方向声明（硬规则）/);
  assert.match(modeling, /R10 五方唯一/);
  assert.match(modeling, /aliases/);
  assert.match(modeling, /labels/);
  const metrics = read('metrics.md');
  assert.match(metrics, /R53–R58/);
  assert.match(metrics, /standards` 是\*\*本体顶层字段/);
  assert.match(metrics, /评判标准不求值/);
  const publish = read('publish.md');
  assert.match(publish, /#### 7\.7\.4 版本冲突预检/);
  assert.match(publish, /#### 7\.7\.6 核验与汇报/);
  assert.match(publish, /### 7\.9 建模循环中的发布/);
  assert.match(publish, /已存在同版本号/);
  assert.match(publish, /REVISION_CONFLICT/);
  const binding = read('binding.md');
  assert.match(binding, /默认尽可能全量绑定/);
  assert.match(binding, /不生成占位或推测映射/);
  assert.match(binding, /服务端二次门禁/);
  assert.match(binding, /只编排|只编排流程|只编排 Stage 5/);
  assert.match(schema, /样例记录消歧/);
  assert.match(schema, /探查输出保密门/);
});

test('aol preserves stage gates and mode-specific modeling obligations', () => {
  const base = path.join(ROOT, 'skills', 'aol');
  const read = (rel) => readFileSync(path.join(base, rel), 'utf8');
  const entry = read('SKILL.md');
  const creator = read('subskills/aol-creator/SKILL.md');
  const refs = Object.fromEntries(
    ['create.md', 'edit.md', 'modeling.md', 'metrics.md', 'schema.md', 'binding.md', 'publish.md'].map((n) => [
      n,
      read(path.join('subskills', 'aol-creator', 'references', n)),
    ]),
  );
  for (const mode of ['inference-mode', 'file-mode']) {
    const rel = 'references/' + mode + '.md';
    assert.ok(entry.includes(rel) && read('subskills/aol-analyzer/' + rel).trim(), mode);
  }
  assert.match(creator + refs['create.md'], /Stage 1[\s\S]*Stage 2[\s\S]*Stage 3[\s\S]*Stage 4/);
  assert.match(refs['create.md'], /0 ERROR 才呈现/);
  assert.match(entry, /按 `references\/first-run.md` §9 的 9 步执行/);
  assert.match(creator, /首次建档模式/);
  assert.match(read('references/onboarding.md'), /骨架/);
  assert.match(refs['edit.md'], /默认直接发布新版本/);
  assert.match(refs['edit.md'], /只改显示名、修错别字等不改变业务含义的修改，跳过建模检查/);
  assert.match(creator, /仅改文案[\s\S]*跳过业务重建与建模检查/);
  assert.match(refs['binding.md'] + refs['publish.md'], /expectedRevision/);
  assert.match(refs['publish.md'], /发布回读/);
  assert.match(creator + read('subskills/aol-guide/SKILL.md'), /练习案例模式/);
  assert.match(entry + refs['metrics.md'], /guidance/);
  assert.match(read('subskills/aol-virtual-abox/SKILL.md'), /R3a \/ R3b/);
});

test('local create and calculate routes load both stages and keep execution state out of the ontology', () => {
  const entry = skillText('SKILL.md');
  const creator = skillText(creatorPath + '/SKILL.md');
  const analyzer = skillText('subskills/aol-analyzer/SKILL.md');
  const fileMode = skillText('subskills/aol-analyzer/references/file-mode.md');
  const calculation = skillText('subskills/aol-analyzer/references/calculation.md');
  assert.match(entry, /批量.*生成器.*runtime\.md.*aol-creator\/SKILL\.md.*校验后.*aol-analyzer\/SKILL\.md/);
  assert.match(creator, /生成器前.*缺口.*批量.*独立/);
  assert.match(creator, /create\.md.*modeling\.md.*metrics\.md.*全文/);
  assert.match(creatorRef('modeling'), /内容边界.*临时筛选.*独立配置.*个体/);
  assert.match(skillText('subskills/agent-ontology-language/SKILL.md'), /建模前检查.*aol-creator\/SKILL\.md/);
  assert.match(analyzer, /本地本体.*file-mode\.md.*calculation\.md/);
  for (const source of ['本轮新建', '用户指定', '平台已发布']) assert.ok(fileMode.includes(source));
  assert.match(fileMode, /前两种路径不搜索历史、探测平台/);
  assert.match(fileMode, /calculation\.md.*实际返回范围/);
  for (const rule of ['口径、依赖或映射变化', '空集', '分母', '结论反转', '同一份结果', '长度限制', '逐项隔离异常']) {
    assert.ok(calculation.includes(rule), rule);
  }
  for (const text of [calculation, fileMode]) assert.ok(Buffer.byteLength(text) <= 16 * 1024);
});

test('short corrections keep the selected source ahead of fresh discovery', () => {
  const entry = skillText('SKILL.md');
  const correction = entry.indexOf('优先处理上一轮的口径更正');
  assert.ok(correction >= 0 && correction < entry.indexOf('先查已有本体'));
  const detail = skillText('references/confirmation.md').split('### 11.2 ')[1];
  assert.match(detail, /本地稿.*指定文件.*不访问平台.*不同步核验/);
  assert.match(detail, /平台稿.*最新保存版本与同版绑定/);
  assert.match(detail, /本次分析条件.*不把临时条件写回本体/);
  assert.match(skillText('subskills/aol-analyzer/references/file-mode.md'), /沿用本次本体.*本地稿只对照所选原文/);
});

test('offline DDL stays offline while online modeling retains discovery and confirmed connections', () => {
  const schema = creatorRef('schema');
  assert.match(schema, /离线处理.*不探测平台/);
  assert.match(schema, /已明确指定并确认连接.*沿用该连接.*在线探查/);
  assert.match(schema, /普通在线建模.*DDL.*先查已登记连接.*选择.*无可用连接.*不强求配库/);
  assert.match(creatorRef('publish'), /本地平台尚未启动.*启动平台一次.*未就绪.*不继续/);
  assert.match(creatorRef('publish'), /有 ERROR 则不发布.*未通过校验.*候选草稿/);
});

test('split metric guidance and examples preserve separate time axes for file analysis', () => {
  const metrics = creatorRef('metrics');
  assert.match(metrics, /timeDimensions.*R61/);
  assert.match(metrics, /dimensions.*R62/);
  assert.match(metrics, /复合指标.*timeDimensions.*交集/);
  assert.match(creatorRef('create'), /dimensions.*非时间维度.*timeDimensions/);
  assert.match(creatorRef('edit'), /R62.*不自动迁移或发布.*副本.*timeDimensions/);
  const examples = skillText('subskills/agent-ontology-language/references/examples.md');
  assert.match(examples, /timeDimensions: \[Order\.orderDate\]/);
  assert.doesNotMatch(examples, /^\s*dimensions: .*Order\.orderDate/m);
  for (const ref of ['file-mode', 'calculation', 'metric-guardrails']) {
    assert.match(skillText('subskills/aol-analyzer/references/' + ref + '.md'), /timeDimensions/);
  }
});

test('new modeling honors selected inputs and stops before unconfirmed exploration', () => {
  assert.match(skillText('SKILL.md'), /只读指定业务文件.*不读同目录其他文件.*新建模选库.*未确认只列连接.*限表不扩查其他表或无关绑定/);
  assert.match(skillText('references/runtime.md'), /只读指定的业务文件.*绝对路径.*不默认用会话工作目录/);
  assert.match(skillText('subskills/aol-creator/SKILL.md'), /探查前先读 .*schema\.md.*未确认连接只列候选/);
  const schema = creatorRef('schema');
  assert.match(schema, /未确认连接时只列候选.*停下.*不调用 tables、views、schema、test 或 query/);
  assert.match(schema, /指定表直接用 .*schema .*不列全库.*获准按库探查时才用/);
  assert.doesNotMatch(schema, /列全部表，逐表|遍历全部表/);
  assert.match(creatorRef('binding'), /指定表不列全库/);
  assert.match(skillText('subskills/aol-analyzer/SKILL.md'), /含聚合 SQL.*calculation\.md.*全文/);
});

test('legacy configuration is preserved on unrelated edits and isolated during migration', () => {
  assert.match(creatorRef('edit'), /历史技术配置.*不随无关修改清理.*calculation\.md/);
  const rules = skillText('subskills/aol-analyzer/references/calculation.md');
  assert.match(rules, /只读检查旧实现依赖.*不得执行旧稿内嵌代码/);
  assert.match(rules, /原稿、原脚本成对保留.*停止直接复用/);
  assert.match(rules, /在副本中分离.*同一组输入.*无可靠基线.*不覆盖或自动发布/);
});

test('visible skill responses must cover required ranges before each execution checkpoint', async () => {
  const { auditSkillReads } = await import('./aol-read-audit.mjs');
  const model = 'modeling.md';
  const metric = 'metrics.md';
  const source = '定义\n计算与约束\n边界\n执行\n';
  const required = new Map([[model, { source, ranges: [[1, 2], [4, 4]] }], [metric, { source }]]);
  const check = (stage) => ({ type: 'checkpoint', stage, required });
  const read = (file, lines) => ({ type: 'read', file, lines });
  const reports = auditSkillReads([
    { type: 'search', file: metric }, { type: 'saved', file: model },
    read(metric, [[1, '定义'], [2, '计算'], [4, '执行']]),
    check('generate'),
    read(model, [[1, '定义'], [2, '计算与约束'], [4, '执行']]),
    read(metric, [[2, '计算与约束'], [3, '边界']]),
    check('calculate'),
  ]);
  assert.deepEqual(reports, [
    { stage: 'generate', missing: [
      { file: model, first: 1, last: 2 }, { file: model, first: 4, last: 4 },
      { file: metric, first: 2, last: 3 },
    ] },
    { stage: 'calculate', missing: [] },
  ]);
  assert.throws(() => auditSkillReads([]), /checkpoint/);
  assert.throws(() => auditSkillReads([{ type: 'checkpoint', required: new Map() }]), /Empty reading/);
  required.set(model, { source, ranges: [[2, 6]] });
  assert.throws(() => auditSkillReads([check('write')]), /Invalid required range/);
});
