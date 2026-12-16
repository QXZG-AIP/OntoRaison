#!/usr/bin/env node
/**
 * Version upgrade for an OntoRaison checkout and the installed `aol` skill pack.
 *
 * The upgrade is user-triggered only (the `aol-upgrade` sub-skill calls it).
 * It fetches the latest `main`, overwrites the local checkout with it, and
 * delegates dependency/build/skill installation to `scripts/install.mjs` so the
 * installer's staged replacement and rollback keep working.
 *
 * Usage:
 *   node scripts/upgrade.mjs check [--root <repo>]
 *   node scripts/upgrade.mjs apply [--project [dir]] [--tool <host>]... [--no-install] [--root <repo>]
 *
 * `check` prints a JSON report and changes nothing in the worktree.
 * `apply` prints progress on stderr and a JSON result on stdout (last line).
 *
 * Exit codes:
 *   0  success (or already up to date)
 *   1  git/network/install failure
 *   2  bad usage
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GITEE_MIRROR = 'https://gitee.com/QXZG-AIP/onto-raison.git';
export const TARGET_BRANCH = 'main';
const GIT_TIMEOUT_MS = 180_000;

const USAGE = `Usage:
  node scripts/upgrade.mjs check [--root <repo>]
  node scripts/upgrade.mjs apply [options]

Commands:
  check                       Fetch the latest main and report whether an upgrade exists
  apply                       Overwrite the checkout with the latest main, reinstall, and report

Options:
  --root <repo>               Repository root (default: parent of this script)
  --project [dir]             Project-level install to update (default dir: current directory)
  --tool <host>               Agent host id (repeatable); omit to auto-detect like install.mjs
  --no-install                Update code only; skip dependencies, build and skill reinstall
  -h, --help                  Show this help

Progress and installer output go to stderr; the final result is JSON on stdout.`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
  }
}

export class UpgradeError extends Error {
  constructor(message, stage, extra = {}) {
    super(message);
    this.stage = stage;
    Object.assign(this, extra);
  }
}

export function parseArgs(argv) {
  const options = {
    command: null,
    root: DEFAULT_ROOT,
    project: undefined,
    tools: [],
    noInstall: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === 'check' || arg === 'apply') {
      if (options.command && options.command !== arg) {
        throw new UsageError(`only one command is allowed (got ${options.command} and ${arg})`);
      }
      options.command = arg;
    } else if (arg === '--root' || arg.startsWith('--root=')) {
      const value = arg === '--root' ? argv[++i] : arg.slice('--root='.length);
      if (!value || value.startsWith('--')) throw new UsageError('--root requires a directory');
      options.root = path.resolve(value);
    } else if (arg === '--project' || arg.startsWith('--project=')) {
      let value = arg === '--project' ? argv[++i] : arg.slice('--project='.length);
      if (value !== undefined && value.startsWith('-')) {
        i -= 1;
        value = undefined;
      }
      options.project = value?.trim() || '';
    } else if (arg === '--tool' || arg.startsWith('--tool=')) {
      const value = arg === '--tool' ? argv[++i] : arg.slice('--tool='.length);
      if (!value || value.startsWith('-')) throw new UsageError('--tool requires a host id');
      options.tools.push(value);
    } else if (arg === '--no-install') {
      options.noInstall = true;
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  if (options.help) return options;
  if (!options.command) throw new UsageError('expected command: check or apply');
  if (options.noInstall && options.project !== undefined) {
    throw new UsageError('--no-install cannot be combined with --project');
  }
  return options;
}

function git(root, args, { allowFail = false, timeout = GIT_TIMEOUT_MS } = {}) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  });
  if (result.error) {
    const message = `无法运行 git：${result.error.message}`;
    if (allowFail) return { ok: false, status: 1, stdout: '', stderr: message };
    throw new UpgradeError(message, 'git');
  }
  const out = {
    ok: result.status === 0,
    status: result.status ?? 1,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  };
  if (!out.ok && !allowFail) {
    throw new UpgradeError(out.stderr || out.stdout || `git ${args[0]} 失败`, 'git');
  }
  return out;
}

function assertRepo(root) {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new UpgradeError(`仓库目录不存在：${root}`, 'repo');
  }
  const inside = git(root, ['rev-parse', '--is-inside-work-tree'], { allowFail: true });
  if (!inside.ok || inside.stdout !== 'true') {
    throw new UpgradeError(`${root} 不是 git 仓库，无法拉取 main 最新代码`, 'repo');
  }
}

function readLocalVersion(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

function readVersionAt(root, ref) {
  const shown = git(root, ['show', `${ref}:package.json`], { allowFail: true });
  if (!shown.ok) return null;
  try {
    const pkg = JSON.parse(shown.stdout);
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/** Fetch `main` from origin, falling back to the Gitee mirror. */
function fetchMain(root) {
  const attempts = [];
  const origin = git(root, ['remote', 'get-url', 'origin'], { allowFail: true });
  if (origin.ok && origin.stdout) {
    attempts.push({ source: 'origin', args: ['fetch', '--no-tags', 'origin', TARGET_BRANCH] });
  }
  attempts.push({
    source: 'gitee-mirror',
    args: ['fetch', '--no-tags', GITEE_MIRROR, TARGET_BRANCH],
  });

  const failures = [];
  for (const attempt of attempts) {
    const fetched = git(root, attempt.args, { allowFail: true });
    if (fetched.ok) {
      const commit = git(root, ['rev-parse', 'FETCH_HEAD'], { allowFail: true });
      if (commit.ok && commit.stdout) {
        return { source: attempt.source, commit: commit.stdout };
      }
      failures.push(`${attempt.source}: 读取 FETCH_HEAD 失败`);
      continue;
    }
    failures.push(`${attempt.source}: ${fetched.stderr || fetched.stdout || `退出码 ${fetched.status}`}`);
  }
  throw new UpgradeError(
    `无法拉取最新 main，请检查网络后重试。${failures.join('；')}`,
    'fetch',
  );
}

/** Collect current/target state. Performs a fetch but never touches the worktree. */
export function checkForUpdate(root = DEFAULT_ROOT) {
  assertRepo(root);
  const currentCommit = git(root, ['rev-parse', 'HEAD']).stdout;
  const currentShort = git(root, ['rev-parse', '--short', 'HEAD']).stdout;
  const branchResult = git(root, ['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true });
  const dirty = git(root, ['status', '--porcelain'], { allowFail: true }).stdout.length > 0;
  const currentVersion = readLocalVersion(root);

  const fetched = fetchMain(root);
  const targetCommit = fetched.commit;
  const targetShort = git(root, ['rev-parse', '--short', 'FETCH_HEAD']).stdout;
  const targetVersion = readVersionAt(root, 'FETCH_HEAD');
  const targetSubject = git(root, ['log', '-1', '--format=%s', 'FETCH_HEAD'], { allowFail: true }).stdout || null;
  const targetDate = git(root, ['log', '-1', '--date=short', '--format=%ad', 'FETCH_HEAD'], { allowFail: true }).stdout || null;
  const updateAvailable = currentCommit !== targetCommit;

  let commitCount = 0;
  let highlights = [];
  if (updateAvailable) {
    const counted = git(root, ['rev-list', '--count', 'HEAD..FETCH_HEAD'], { allowFail: true });
    commitCount = Number.parseInt(counted.stdout, 10) || 0;
    const subjects = git(root, ['log', '--no-merges', '--format=%s', '-n', '20', 'HEAD..FETCH_HEAD'], {
      allowFail: true,
    });
    highlights = subjects.stdout ? subjects.stdout.split(/\r?\n/).filter(Boolean) : [];
  }

  return {
    ok: true,
    root,
    current: {
      version: currentVersion,
      commit: currentCommit,
      shortCommit: currentShort,
      branch: branchResult.stdout || null,
      dirty,
    },
    target: {
      branch: TARGET_BRANCH,
      source: fetched.source,
      commit: targetCommit,
      shortCommit: targetShort,
      version: targetVersion,
      subject: targetSubject,
      date: targetDate,
    },
    updateAvailable,
    commitCount,
    highlights,
  };
}

function resolveProjectDir(value) {
  const resolved = path.resolve(value || process.cwd());
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new UsageError(`--project 目录不存在：${resolved}`);
  }
  return resolved;
}

function platformLayout(root, projectDir) {
  const dataDir = projectDir ? path.join(projectDir, '.ontoraison', 'data') : path.join(root, 'data');
  const pidFile = projectDir ? path.join(dataDir, 'platform.pid') : path.join(root, '.dev.local.pid');
  return { dataDir, pidFile };
}

function stopLocalPlatform(root, projectDir, dataDir, say) {
  const dev = path.join(root, 'scripts', 'dev.mjs');
  if (!fs.existsSync(dev)) {
    say('! 找不到 scripts/dev.mjs，跳过停止平台');
    return;
  }
  const args = [dev, 'stop'];
  if (projectDir) args.push('--data-dir', dataDir);
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = [result.stdout, result.stderr].filter((s) => s && s.trim()).join('\n').trim();
  if (result.status !== 0) {
    if (output) say(output);
    say('! 停止本地平台时返回非零退出码，继续升级');
  }
}

function backupDatabase(dataDir) {
  const db = path.join(dataDir, 'ontology.db');
  if (!fs.existsSync(db)) return null;
  const backupDir = path.join(dataDir, '.upgrade-backups');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dest = path.join(backupDir, `ontology-${stamp}.db`);
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    fs.copyFileSync(db, dest);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(db + suffix)) fs.copyFileSync(db + suffix, dest + suffix);
    }
  } catch (error) {
    throw new UpgradeError(`备份数据库失败：${error.message}`, 'backup');
  }
  return dest;
}

function runInstaller(root, installArgs, say) {
  const installer = path.join(root, 'scripts', 'install.mjs');
  if (!fs.existsSync(installer)) {
    throw new UpgradeError('找不到 scripts/install.mjs，无法重装依赖和技能', 'install');
  }
  say('运行安装器更新依赖、构建与技能…');
  const result = spawnSync(process.execPath, [installer, ...installArgs], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    env: process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
  for (const stream of [result.stdout, result.stderr]) {
    if (stream && stream.trim()) say(stream.trimEnd());
  }
  if (result.error) {
    throw new UpgradeError(`无法运行安装器：${result.error.message}`, 'install', { installExitCode: 1 });
  }
  if (result.status !== 0) {
    throw new UpgradeError(
      `安装器失败（退出码 ${result.status ?? 1}）`,
      'install',
      { installExitCode: result.status ?? 1 },
    );
  }
}

function rollbackCode(root, oldHead, oldBranch, say) {
  try {
    git(root, ['reset', '--hard', oldHead], { allowFail: true });
    if (oldBranch && oldBranch !== 'HEAD' && oldBranch !== TARGET_BRANCH) {
      git(root, ['checkout', '-f', oldBranch], { allowFail: true });
    } else {
      git(root, ['checkout', '-f', TARGET_BRANCH], { allowFail: true });
      git(root, ['reset', '--hard', oldHead], { allowFail: true });
    }
    const now = git(root, ['rev-parse', 'HEAD'], { allowFail: true });
    if (!now.ok || now.stdout !== oldHead) {
      say(`! 代码回滚未确认完成，请手动检查 git 状态；升级前提交为 ${oldHead}`);
      return false;
    }
    say(`已回滚代码到升级前提交 ${oldHead.slice(0, 7)}`);
    return true;
  } catch (error) {
    say(`! 代码回滚失败：${error.message}`);
    return false;
  }
}

/**
 * Fetch latest main, overwrite the checkout, reinstall deps/build/skills and
 * report what happened. With `noInstall`, only the checkout is updated.
 */
export function applyUpgrade(options, { say = (message) => process.stderr.write(`${message}\n`) } = {}) {
  const root = options.root ?? DEFAULT_ROOT;
  const projectDir = options.project !== undefined ? resolveProjectDir(options.project) : null;
  const state = checkForUpdate(root);

  if (!state.updateAvailable) {
    say(`已是最新版本（v${state.current.version ?? '未知版本'}），无需升级`);
    return {
      ok: true,
      updated: false,
      installed: false,
      version: state.current.version ?? null,
      platform: { wasRunning: false, dataDir: null },
    };
  }

  say('正在升级到最新 main…');

  const { dataDir, pidFile } = platformLayout(root, projectDir);
  const platformWasRunning = fs.existsSync(pidFile);
  if (platformWasRunning) {
    say('升级前先停止正在运行的本地平台…');
    stopLocalPlatform(root, projectDir, dataDir, say);
  }

  backupDatabase(dataDir);
  const oldHead = state.current.commit;
  const oldBranch = state.current.branch;

  let currentStage = 'checkout';
  try {
    say('覆盖本地代码为最新 main…');
    git(root, ['checkout', '-f', '-B', TARGET_BRANCH, 'FETCH_HEAD']);

    let installed = false;
    if (!options.noInstall) {
      currentStage = 'install';
      const installArgs = [];
      if (projectDir) installArgs.push('--project', projectDir);
      for (const tool of options.tools ?? []) installArgs.push('--tool', tool);
      runInstaller(root, installArgs, say);
      installed = true;
    }

    const versionNow = readLocalVersion(root) ?? state.target.version;
    say(`升级完成：v${versionNow ?? '未知版本'}`);
    return {
      ok: true,
      updated: true,
      installed,
      version: versionNow ?? null,
      platform: {
        wasRunning: platformWasRunning,
        dataDir: projectDir ? dataDir : null,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (currentStage === 'install' || currentStage === 'checkout') {
      say('升级失败，回滚代码到升级前提交…');
    }
    const rolledBack = rollbackCode(root, oldHead, oldBranch, say);
    const wrapped = new UpgradeError(message, currentStage, {
      rolledBack,
      installExitCode: error?.installExitCode,
      platform: { wasRunning: platformWasRunning, dataDir: projectDir ? dataDir : null },
    });
    throw wrapped;
  }
}

function emitJson(value, stream = process.stdout) {
  stream.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
    return error.exitCode ?? 2;
  }
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (options.command === 'check') {
    try {
      const state = checkForUpdate(options.root);
      emitJson({
        ok: true,
        updateAvailable: state.updateAvailable,
        version: state.updateAvailable ? state.target.version : state.current.version,
      });
      return 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emitJson({ ok: false, error: { stage: error?.stage ?? 'check', message } });
      return 1;
    }
  }
  try {
    const result = applyUpgrade(options);
    emitJson(result);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emitJson({
      ok: false,
      error: {
        stage: error?.stage ?? 'apply',
        message,
        ...(error?.installExitCode !== undefined ? { installExitCode: error.installExitCode } : {}),
      },
      rolledBack: error?.rolledBack ?? false,
      ...(error?.platform ? { platform: error.platform } : {}),
    });
    return 1;
  }
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  process.exitCode = main();
}
