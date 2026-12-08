#!/usr/bin/env node
/**
 * Installs this repo's agent skills and command launchers for a host tool.
 * Installing skills also writes `<hostRoot>/.ontology-checkout`.
 * The second line is this checkout's absolute path.
 * `aol` reads it when the workspace is another project.
 *
 * Usage:
 *   ./install.sh --tool <host>            # or install.bat on Windows
 *   node scripts/install.mjs [options]
 *   node scripts/install.mjs --hosts-json # print the host registry as JSON
 *
 * 宿主目录约定集中在 scripts/hosts.mjs，install、AGENTS.md、--hosts-json 共用这一张表。
 *
 * Exit codes:
 *   0  success (including "no host directory detected")
 *   1  runtime failure (npm install/build, unmanaged command or checkout-pointer conflict, fs error)
 *   2  usage error
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOSTS, hostById, hostByAlias } from './hosts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHECKOUT_POINTER = '.ontology-checkout';
export const INSTALLER_MARKER = 'managed-by: ontology-skills-installer';
const MIN_NODE = [22, 13];

export const MANAGED_SKILLS = ['aol'];

/**
 * Skill directory names published by earlier releases. Every one of them is
 * ours, so the name alone authorizes removal on install and uninstall: a user
 * may have edited or deleted the `SKILL.md` inside, which leaves nothing else
 * to identify the directory by.
 */
export const LEGACY_SKILLS = [
  'aol-creator',
  'aol-analyzer',
  'aol-use',
  'agent-ontology-language',
  'aol-data-binding',
  'aol-db',
  'aol-virtual-abox',
  'aol-guide',
  'aol-editor',
  'ontology-editor',
  'ontology-creator',
  'ontology-analyzer',
  'ontology-use',
  'ontology-guide',
];

const LAUNCHERS = [
  { name: 'aol-validate', entry: ['tools', 'aol-validator', 'dist', 'bin.js'], repoEnv: false },
  { name: 'aol-db', entry: ['tools', 'aol-db', 'dist', 'bin.js'], repoEnv: true },
  { name: 'aol-eq', entry: ['skills', 'aol', 'scripts', 'aol-eq.mjs'], repoEnv: true },
];

const HOST_IDS = HOSTS.map((host) => host.id).join(', ');
const HOST_ALIASES = HOSTS.flatMap((host) =>
  host.aliases.filter((alias) => alias !== host.id),
).join(', ');

const NO_HOST_MESSAGE = [
  `未检测到任何已存在的智能体宿主目录（${HOSTS.map((host) => `~/${host.root}`).join('、')}）。`,
  `如需安装技能请显式执行 ./install.sh --tool <host>，宿主列表见 --help 或 node scripts/install.mjs --hosts-json。`,
].join('\n');

const USAGE = `Usage:
  ./install.sh [options]
  install.bat [options]

Options:
  --tool <host>                       Target agent host (repeatable)
                                      one of: ${HOST_IDS}
                                      aliases: ${HOST_ALIASES}
  --hosts-json                        Print the host registry as JSON and exit
  --no-skills                         Install repo dependencies only
  --force                             Replace an unmanaged command of the same name
  --uninstall                         Remove managed skills and launchers
  -h, --help                          Show this help
`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
  }
}

class RuntimeError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 1;
  }
}

function hostSpec(id) {
  const host = hostById(id);
  if (!host) throw new Error(`unknown host ${id}`);
  return host;
}

function normalizeTool(value) {
  const host = hostByAlias(value);
  if (!host) throw new UsageError(`unsupported --tool ${value}`);
  return host.id;
}

export function parseArgs(argv) {
  const tools = [];
  let noSkills = false;
  let force = false;
  let uninstall = false;
  let help = false;
  let hostsJson = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--hosts-json') {
      hostsJson = true;
    } else if (arg === '--no-skills') {
      noSkills = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--uninstall') {
      uninstall = true;
    } else if (arg === '--tool' || arg.startsWith('--tool=')) {
      const value = arg === '--tool' ? argv[++i] : arg.slice('--tool='.length);
      if (!value || value.startsWith('-')) {
        throw new UsageError(`--tool requires a host id such as claudecode, cursor, workbuddy, dsh, agents, trae (see --help)`);
      }
      const tool = normalizeTool(value);
      if (!tools.includes(tool)) tools.push(tool);
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  if (help || hostsJson) return { help, hostsJson, tools, noSkills, force, uninstall };
  if (noSkills && (tools.length > 0 || uninstall)) {
    throw new UsageError('--no-skills cannot be combined with --tool or --uninstall');
  }
  return { help, hostsJson, tools, noSkills, force, uninstall };
}

function binDirectory(env) {
  const explicit = env.ONTOLOGY_BIN_DIR?.trim();
  if (explicit) return explicit;
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(local, 'ontology-dev', 'bin');
  }
  return path.join(os.homedir(), '.local', 'bin');
}

export function hostRoot(id, env) {
  const host = hostSpec(id);
  const explicit = env[host.envVar]?.trim();
  return explicit || path.join(os.homedir(), host.root);
}

function skillsDir(tool, env) {
  return path.join(hostRoot(tool, env), 'skills');
}

/** POSIX single-quote escaping so a checkout path with spaces still works. */
export function shQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

export function renderLauncher(name, { platform, repoRoot }) {
  const spec = LAUNCHERS.find((item) => item.name === name);
  if (spec === undefined) throw new Error(`unknown launcher ${name}`);
  const entry = path.join(repoRoot, ...spec.entry);
  if (platform === 'win32') {
    const rootLine = spec.repoEnv ? `set "ONTOLOGY_REPO_ROOT=${repoRoot}"\r\n` : '';
    return `@echo off\r\nrem ${INSTALLER_MARKER}\r\n${rootLine}node "${entry}" %*\r\n`;
  }
  const exportLine = spec.repoEnv ? `export ONTOLOGY_REPO_ROOT=${shQuote(repoRoot)}\n` : '';
  return `#!/usr/bin/env sh\n# ${INSTALLER_MARKER}\n${exportLine}exec node ${shQuote(entry)} "$@"\n`;
}

export function renderCheckoutPointerFile(repoRoot) {
  return `# ${INSTALLER_MARKER}\n${repoRoot}\n`;
}

function launcherPath(dir, name, platform = process.platform) {
  return path.join(dir, platform === 'win32' ? `${name}.cmd` : name);
}

/** `absent`, `managed` (ours, safe to replace), or `foreign` (never touch). */
function fileState(filePath) {
  let stats;
  try {
    stats = fs.lstatSync(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return 'absent';
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isFile()) return 'foreign';
  const text = fs.readFileSync(filePath, 'utf8');
  return text.includes(INSTALLER_MARKER) ? 'managed' : 'foreign';
}

/**
 * `absent`, `managed` (ours, safe to replace), or `foreign` (never touch).
 * The installer drops `.ontology-checkout` inside the package it copies, so an
 * absolute path there proves the directory came from this installer. A
 * symlinked directory is foreign: replacing it would delete the link the user
 * built, not the copy it points at.
 */
function skillDirState(dir) {
  let stats;
  try {
    stats = fs.lstatSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return 'absent';
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) return 'foreign';
  const pointer = path.join(dir, CHECKOUT_POINTER);
  if (fs.existsSync(pointer)) {
    const first = fs
      .readFileSync(pointer, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    return first !== undefined && path.isAbsolute(first) ? 'managed' : 'foreign';
  }
  return declaresPreMergePackage(dir, path.basename(dir)) ? 'managed' : 'foreign';
}

/**
 * Installs made before the package merge predate the pointer: that era shipped
 * a single `aol` entry skill with `references/` and `evals/`, describing itself
 * as the OntoRaison entry. Name, description, and package folders together
 * identify it without adopting an unrelated skill that happens to be `aol`.
 */
function declaresPreMergePackage(dir, name) {
  if (!MANAGED_SKILLS.includes(name)) return false;
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  const declared = text.match(/^name:\s*['"]?([a-z0-9-]+)['"]?\s*$/m)?.[1];
  const description = text.match(/^description:\s*(.+)$/m)?.[1] ?? '';
  const packaged = ['references', 'evals', 'scripts', 'subskills'].some((entry) =>
    fs.existsSync(path.join(dir, entry)),
  );
  return declared === name && /OntoRaison|AOL/i.test(description) && packaged;
}

function writeLaunchers(dir, repoRoot, force, platform = process.platform) {
  const conflicts = LAUNCHERS
    .map((spec) => launcherPath(dir, spec.name, platform))
    .filter((filePath) => fileState(filePath) === 'foreign');
  // Check everything before writing anything, so a refusal leaves no half state.
  if (conflicts.length > 0 && !force) {
    throw new RuntimeError(
      `refusing to overwrite unmanaged command:\n${conflicts.join('\n')}\nRe-run with --force to replace it.`,
    );
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const spec of LAUNCHERS) {
    const filePath = launcherPath(dir, spec.name, platform);
    if (fileState(filePath) === 'foreign') fs.rmSync(filePath, { force: true });
    fs.writeFileSync(filePath, renderLauncher(spec.name, { platform, repoRoot }), { mode: 0o755 });
    if (platform !== 'win32') fs.chmodSync(filePath, 0o755);
  }
}

function copyFilter(src) {
  const base = path.basename(src);
  if (base === '.DS_Store') return false;
  return !/\.test\.[cm]?[jt]s$/.test(base);
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function copySkill(skill, destSkills) {
  const dest = path.join(destSkills, skill);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'skills', skill), dest, { recursive: true, filter: copyFilter });
  if (process.platform !== 'win32') {
    for (const file of walkFiles(dest)) {
      if (file.endsWith('.mjs')) fs.chmodSync(file, 0o755);
    }
  }
  if (skill === 'aol') {
    // Copied scripts use this to resolve the checkout's `yaml` dependency.
    fs.writeFileSync(path.join(dest, CHECKOUT_POINTER), `${ROOT}\n`);
  }
}

function pointerPath(tool, env, name = CHECKOUT_POINTER) {
  return path.join(hostRoot(tool, env), name);
}

function assertPointersWritable(tools, env, force) {
  const conflicts = tools
    .map((tool) => pointerPath(tool, env))
    .filter((filePath) => fileState(filePath) === 'foreign');
  if (conflicts.length > 0 && !force) {
    throw new RuntimeError(
      `refusing to overwrite unmanaged checkout pointer:\n${conflicts.join('\n')}\nRe-run with --force to replace it.`,
    );
  }
}

function assertSkillsWritable(tools, env, force) {
  const conflicts = tools
    .flatMap((tool) => MANAGED_SKILLS.map((skill) => path.join(skillsDir(tool, env), skill)))
    .filter((dir) => skillDirState(dir) === 'foreign');
  if (conflicts.length > 0 && !force) {
    throw new RuntimeError(
      `refusing to overwrite unmanaged skill directory:\n${conflicts.join('\n')}\nRe-run with --force to replace it.`,
    );
  }
}

function writePointer(tool, env) {
  const filePath = pointerPath(tool, env);
  if (fileState(filePath) === 'foreign') fs.rmSync(filePath, { force: true });
  fs.writeFileSync(filePath, renderCheckoutPointerFile(ROOT));
}

function hostHasManagedSkill(tool, env) {
  return MANAGED_SKILLS.some(
    (skill) => skillDirState(path.join(skillsDir(tool, env), skill)) === 'managed',
  );
}

function removeManagedSkills(tool, env) {
  for (const skill of LEGACY_SKILLS) {
    fs.rmSync(path.join(skillsDir(tool, env), skill), { recursive: true, force: true });
  }
  for (const skill of MANAGED_SKILLS) {
    const dir = path.join(skillsDir(tool, env), skill);
    const state = skillDirState(dir);
    if (state === 'managed') {
      fs.rmSync(dir, { recursive: true, force: true });
    } else if (state === 'foreign') {
      console.log(`! ${dir} 无法确认由本仓安装，已保留；请手动确认`);
    }
  }
}

/**
 * Remove skill directories left by an earlier release under their old names.
 * The names in `LEGACY_SKILLS` are ours, so they are removed by name alone;
 * one undeletable directory (a host holding it open) does not stop the rest.
 */
function removeLegacySkills(tool, env) {
  const removed = [];
  const failed = [];
  for (const skill of LEGACY_SKILLS) {
    const dir = path.join(skillsDir(tool, env), skill);
    if (!fs.existsSync(dir)) continue;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(skill);
    } catch {
      failed.push(dir);
    }
  }
  if (removed.length > 0) console.log(`✓ 已移除旧版技能目录 ${removed.join('、')}`);
  if (failed.length > 0) {
    console.log(
      `! 以下旧版目录无法移除（可能正被宿主占用），请关闭宿主后重新安装：\n${failed.join('\n')}`,
    );
  }
}

/** Directory names under `<host>/skills` that carry this installer's marker. */
function listManagedSkills(tool, env) {
  const dir = skillsDir(tool, env);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && skillDirState(path.join(dir, entry.name)) === 'managed',
    )
    .map((entry) => entry.name)
    .sort();
}

function removeManagedLaunchers(dir, platform = process.platform) {
  for (const spec of LAUNCHERS) {
    const filePath = launcherPath(dir, spec.name, platform);
    if (fileState(filePath) === 'managed') fs.rmSync(filePath, { force: true });
  }
}

function removeManagedPointer(tool, env) {
  const filePath = pointerPath(tool, env);
  if (fileState(filePath) === 'managed') fs.rmSync(filePath, { force: true });
}

function nodeOk() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

function runNpm(args) {
  const result = spawnSync('npm', args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if ((result.status ?? 1) !== 0) throw new RuntimeError(`npm ${args.join(' ')} failed`);
}

/**
 * Copy `.env.example` to `.env` on first run and generate the datasource key,
 * so the quickstart can save a datasource without a manual extra step.
 * Returns true when a file was created.
 */
export function ensureEnvFile(rootDir = ROOT) {
  const envFile = path.join(rootDir, '.env');
  if (fs.existsSync(envFile)) {
    return false;
  }
  const exampleFile = path.join(rootDir, '.env.example');
  let content = fs.readFileSync(exampleFile, 'utf8');
  const keyLine = `DATASOURCE_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}`;
  const placeholder = /^#\s*DATASOURCE_ENCRYPTION_KEY=.*$/m;
  content = placeholder.test(content)
    ? content.replace(placeholder, keyLine)
    : `${content.replace(/\s*$/, '')}\n${keyLine}\n`;
  fs.writeFileSync(envFile, content, { mode: 0o600 });
  return true;
}

function prepareRepo(env) {
  if (!nodeOk()) {
    throw new RuntimeError(
      `需要 Node >= ${MIN_NODE.join('.')}，当前 ${process.versions.node}`,
    );
  }
  console.log(`• Node v${process.versions.node} 已就绪（要求 ≥ ${MIN_NODE.join('.')}）`);
  if (env.ONTOLOGY_INSTALL_SKIP_DEPS === '1') {
    const missing = [
      path.join(ROOT, 'tools', 'aol-validator', 'dist', 'bin.js'),
      path.join(ROOT, 'tools', 'aol-db', 'dist', 'bin.js'),
    ].filter((file) => !fs.existsSync(file));
    if (missing.length > 0) {
      throw new RuntimeError(`缺少构建产物：${missing.join(', ')}`);
    }
    console.log('• 已验证所需构建产物，跳过依赖安装和构建');
    return;
  }
  if (!fs.existsSync(path.join(ROOT, 'node_modules', '.package-lock.json'))) {
    console.log('• 安装依赖（npm install）…');
    runNpm(['install']);
  } else {
    console.log('• npm 依赖已安装，跳过下载');
  }
  if (!fs.existsSync(path.join(ROOT, 'packages', 'shared', 'dist', 'index.js'))) {
    console.log('• 构建 @ontology/shared …');
    runNpm(['run', 'build:shared']);
  } else {
    console.log('• @ontology/shared 已构建，复用现有产物');
  }
  console.log('• 构建 @ontology/aol-validator …');
  runNpm(['run', 'build:validator']);
  console.log('• 构建 @ontology/aol-db …');
  runNpm(['run', 'build:aol-db']);
  console.log('✓ 依赖与构建已就绪');
  if (ensureEnvFile(ROOT)) {
    console.log('• 已根据 .env.example 生成 .env（含随机 DATASOURCE_ENCRYPTION_KEY）');
  } else {
    console.log('• 已有 .env，沿用现有配置');
  }
}

/**
 * Explicit `--tool` wins; otherwise only hosts whose directory already exists.
 * A host with `overlaps` is skipped when any listed host is also present, so a
 * shared directory (e.g. `.agents/skills`, read by both DSH and Gemini) is not
 * loaded twice.
 */
function selectedTools(args, env) {
  if (args.tools.length > 0) return args.tools;
  const present = HOSTS.filter((host) => fs.existsSync(hostRoot(host.id, env)));
  const presentIds = new Set(present.map((host) => host.id));
  return present
    .filter((host) => !host.overlaps?.some((other) => presentIds.has(other)))
    .map((host) => host.id);
}

function pathHasBin(dir, env) {
  const target = path.resolve(dir);
  return (env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .some((part) => path.resolve(part) === target);
}

function printPathHint(dir) {
  const home = os.homedir();
  const shown = process.platform !== 'win32' && dir.startsWith(`${home}${path.sep}`)
    ? `~${dir.slice(home.length)}`
    : dir;
  console.log(`可选：若想在终端直接输入 aol-validate、aol-db 或 aol-eq，可将 ${shown} 加入 PATH。做案例无需设置 PATH 或重开终端。`);
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.hostsJson) {
    console.log(JSON.stringify(HOSTS, null, 2));
    return 0;
  }
  if (args.uninstall) {
    const tools = args.tools.length > 0 ? args.tools : HOSTS.map((host) => host.id);
    for (const tool of tools) {
      removeManagedSkills(tool, env);
      removeManagedPointer(tool, env);
    }
    // The launchers are shared: keep them while an untouched host still has ours.
    const stillUsed = HOSTS.map((host) => host.id)
      .filter((tool) => !tools.includes(tool) && hostHasManagedSkill(tool, env));
    if (stillUsed.length === 0) removeManagedLaunchers(binDirectory(env));
    console.log(`✓ 已卸载 ${tools.join(', ')} 的托管技能`);
    return 0;
  }
  console.log('开始安装 OntoRaison');
  prepareRepo(env);
  if (args.noSkills) {
    console.log('✓ 依赖与构建已完成（已跳过技能安装）');
    return 0;
  }
  const tools = selectedTools(args, env);
  if (tools.length === 0) {
    console.log(NO_HOST_MESSAGE);
    return 0;
  }
  console.log(`• 安装技能与命令，宿主 ${tools.join('、')}`);
  assertPointersWritable(tools, env, args.force);
  assertSkillsWritable(tools, env, args.force);
  const destBin = binDirectory(env);
  writeLaunchers(destBin, ROOT, args.force);
  console.log(`✓ 已安装 CLI 命令到 ${destBin}`);
  for (const tool of tools) {
    const dest = skillsDir(tool, env);
    fs.mkdirSync(dest, { recursive: true });
    for (const skill of MANAGED_SKILLS) copySkill(skill, dest);
    removeLegacySkills(tool, env);
    writePointer(tool, env);
    console.log(`✓ 已安装技能到 ${dest}`);
    const managed = listManagedSkills(tool, env);
    console.log(`✓ 技能目录：${managed.length > 0 ? managed.join('、') : '（无）'}`);
  }
  console.log('✓ OntoRaison 安装完成');
  console.log('开始第一次数据分析：直接问一个想弄清楚的业务问题，或提供数据；没有数据也会先用练习数据带你走一遍。');
  if (!pathHasBin(destBin, env)) printPathHint(destBin);
  return 0;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = error?.exitCode ?? 1;
  }
}
