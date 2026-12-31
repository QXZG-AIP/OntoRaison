#!/usr/bin/env node
// 一键启动/停止：local（npm 双进程）或 docker（compose 后台栈）。
// 入口是仓根的 start.sh / start.bat / stop.sh / stop.bat（一行薄壳转发到这里），
// 也可直接 `node scripts/dev.mjs [local|docker|stop]`。
// 三平台共用一份逻辑：Linux / macOS / WSL / Windows。

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
// 无 --data-dir 时（全局模式）的进程/端口记录；项目模式改放 <dataDir>/ 内，
// 多个项目可同时各跑一套 local 栈，互不覆盖。
const PID_FILE = path.join(ROOT, '.dev.local.pid');
// 本次 local 栈实际监听的端口，写在仓根供下游读取（aol-db、示例脚本、aol-guide）。
// 默认端口被占用时会后移，所以下游不能假定 3088/3091。stop 时删除。
const PORTS_FILE = path.join(ROOT, '.dev.local.ports');

/**
 * 项目数据目录的运行时文件与子进程注入项。返回的 env 文件由 apps/api 在仓库
 * .env 之后加载（override），所以项目数据路径优先于仓库配置。
 */
export function projectRuntime(dataDir) {
  return {
    pid: path.join(dataDir, 'platform.pid'),
    ports: path.join(dataDir, 'platform.ports'),
    envFile: path.join(dataDir, 'platform.env'),
    env: {
      ONTOLOGY_PROJECT_ENV: path.join(dataDir, 'platform.env'),
      STORAGE_DRIVER: 'sqlite',
      STORAGE_URL: path.join(dataDir, 'ontology.db'),
      SQLITE_DATASOURCE_ROOT: path.join(dataDir, 'datasources'),
      ONTOLOGY_FILES_ROOT: path.join(dataDir, 'ontologies'),
    },
  };
}

/** platform.env 的内容：全部绝对路径，API 端 dotenv 加载后即生效。 */
export function projectEnvFileContent(dataDir) {
  const { env } = projectRuntime(dataDir);
  return [
    '# managed-by: scripts/dev.mjs (project data dir) — 重启时由启动器重写',
    `STORAGE_DRIVER=${env.STORAGE_DRIVER}`,
    `STORAGE_URL=${env.STORAGE_URL}`,
    `SQLITE_DATASOURCE_ROOT=${env.SQLITE_DATASOURCE_ROOT}`,
    `ONTOLOGY_FILES_ROOT=${env.ONTOLOGY_FILES_ROOT}`,
    '',
  ].join('\n');
}

/** 解析 --data-dir <dir> / --data-dir=<dir>；未给值或目录不存在时抛错。 */
export function parseDataDir(argv, root = ROOT) {
  let value;
  let seen = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data-dir') {
      seen = true;
      value = argv[++i];
    } else if (arg.startsWith('--data-dir=')) {
      seen = true;
      value = arg.slice('--data-dir='.length);
    }
  }
  if (!seen) return null;
  const trimmed = String(value ?? '').trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) throw new Error('--data-dir 需要一个数据目录路径');
  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`--data-dir 目录不存在：${resolved}`);
  }
  return resolved;
}

/** Shown when a fresh clone runs start before install. */
export const NOT_READY = '环境尚未初始化，请先执行 ./install.sh（Windows：install.bat）';

/**
 * Artifacts `./install.sh` is responsible for. Starting without them would fail
 * in confusing ways, so start only reports the gap instead of installing.
 */
export function checkReady(root = ROOT) {
  const required = [
    'node_modules/.package-lock.json',
    'packages/shared/dist/index.js',
    '.env',
  ];
  return required.filter((rel) => !fs.existsSync(path.join(root, rel)));
}

const API_PORT = 3088;
const WEB_PORT = 3091;
// local 模式下端口被占用时，从默认端口起向后扫描这个数量找一个空闲端口。
const PORT_SCAN_LIMIT = 60;
// service -> image，与 docker-compose.yml 对齐；改了 compose 记得同步这里。
const SERVICES = [
  { name: 'api', image: 'local/ontology-platform:compose' },
  { name: 'web', image: 'local/ontology-platform-web:compose' },
];

// ---------- 输出 ----------

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const info = (m) => console.log(c('36', '•'), m);
const ok = (m) => console.log(c('32', '✓'), m);
const warn = (m) => console.log(c('33', '!'), m);
const die = (m) => {
  console.error(c('31', '✗'), m);
  process.exit(1);
};

// ---------- 通用小工具 ----------

function run(cmd, args, { inherit = true } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: inherit ? 'inherit' : 'ignore', shell: IS_WIN });
  return r.status ?? 1;
}

function canBind(host, port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (error) => resolve({ ok: false, code: error?.code }));
    srv.listen({ port, host }, () => srv.close(() => resolve({ ok: true })));
  });
}

/**
 * A port is free only when both IPv4 and IPv6 loopback can bind it. Node/Vite
 * may bind `localhost` on ::1, so probing 127.0.0.1 alone lets two instances
 * record the same port and lets Vite silently move to another port.
 */
export async function portFree(port) {
  for (const host of ['127.0.0.1', '::1']) {
    const attempt = await canBind(host, port);
    if (attempt.ok) continue;
    // Hosts without IPv6 can never have a listener on ::1.
    if (host === '::1' && (attempt.code === 'EAFNOSUPPORT' || attempt.code === 'EADDRNOTAVAIL')) {
      continue;
    }
    return false;
  }
  return true;
}

/** 从 preferred 起找第一个空闲端口，跳过 taken 里已经选走的。 */
export async function pickPort(preferred, taken = new Set()) {
  for (let port = preferred; port < preferred + PORT_SCAN_LIMIT; port += 1) {
    if (!taken.has(port) && (await portFree(port))) return port;
  }
  return die(`端口 ${preferred} 起连续 ${PORT_SCAN_LIMIT} 个端口都被占用，请先执行 ./stop.sh（Windows：stop.bat）或释放端口。`);
}

/** 读仓根 .env 的 PORT，让启动器与 `npm run dev:api` 落在同一个端口。 */
export function envApiPort(root = ROOT) {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^\s*PORT\s*=/.test(l));
  const value = Number(line?.split('=')[1]?.trim());
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

// 子进程输出按行加 [api]/[web] 前缀，两路混排也能分清。
function pipePrefixed(stream, tag, color) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      process.stdout.write(c(color, tag) + ' ' + buf.slice(0, i).replace(/\r$/, '') + '\n');
      buf = buf.slice(i + 1);
    }
  });
  stream.on('end', () => { if (buf.trim()) process.stdout.write(c(color, tag) + ' ' + buf + '\n'); });
}

function killTree(pid, signal = 'SIGTERM') {
  if (IS_WIN) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  for (const t of [-pid, pid]) {
    try { process.kill(t, signal); return; } catch {}
  }
}

// ---------- local 模式 ----------

function ensureNode() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) die(`需要 Node >= 22.13（内置 node:sqlite），当前 ${process.versions.node}`);
}

async function startLocal(dataDir = null) {
  ensureNode();
  if (checkReady().length > 0) die(NOT_READY);

  // 项目模式：数据、进程与端口记录都落在数据目录里；env 文件由 API 在仓库
  // .env 之后加载，项目数据路径优先。全局模式沿用仓根文件，行为不变。
  const files = dataDir ? projectRuntime(dataDir) : { pid: PID_FILE, ports: PORTS_FILE, env: {} };
  if (dataDir) {
    for (const dir of [dataDir, path.join(dataDir, 'datasources'), path.join(dataDir, 'ontologies')]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(files.envFile, projectEnvFileContent(dataDir));
  }

  // 端口被占用就自动后移：默认端口能占就占，占不到往后找空闲的。
  const apiPort = await pickPort(envApiPort() ?? API_PORT);
  const webPort = await pickPort(WEB_PORT, new Set([apiPort]));
  if (apiPort !== API_PORT || webPort !== WEB_PORT) {
    warn(`默认端口被占用，本改用 API(${apiPort}) + Web(${webPort})`);
  }

  info(`启动 local 栈：API(${apiPort}) + Web(${webPort})，Ctrl+C 一起停止${dataDir ? `（项目数据：${dataDir}）` : ''}`);

  // POSIX：detached 让每个 npm 自成进程组，杀组能连 tsx/vite 一起带走；
  // Windows：shell 起的 cmd 树用 taskkill /T 收口。
  // 端口经 env 下传：API 侧读 DEV_API_PORT（优先于 .env 的 PORT），
  // vite 侧读 DEV_WEB_PORT 并据此改写 /api 代理目标。
  const opts = {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !IS_WIN,
    shell: IS_WIN,
    env: { ...process.env, ...files.env, DEV_API_PORT: String(apiPort), DEV_WEB_PORT: String(webPort) },
  };
  const api = spawn('npm', ['run', 'dev:api'], opts);
  const web = spawn('npm', ['run', 'dev:web'], opts);
  pipePrefixed(api.stdout, '[api]', '35');
  pipePrefixed(api.stderr, '[api]', '35');
  pipePrefixed(web.stdout, '[web]', '36');
  pipePrefixed(web.stderr, '[web]', '36');

  fs.writeFileSync(files.pid, JSON.stringify({ api: api.pid, web: web.pid, at: Date.now() }));
  fs.writeFileSync(files.ports, JSON.stringify(dataDir
    ? { api: apiPort, web: webPort, dataDir, at: Date.now() }
    : { api: apiPort, web: webPort, at: Date.now() }));

  let ending = false;
  let exited = 0;
  let failCode = 0;
  const finish = () => {
    fs.rmSync(files.pid, { force: true });
    fs.rmSync(files.ports, { force: true });
    process.exit(failCode);
  };
  const stopAll = (why) => {
    if (ending) return;
    ending = true;
    info(`停止中（${why}）…`);
    killTree(api.pid);
    killTree(web.pid);
  };
  const onExit = (label, other) => (code) => {
    const real = code ?? 0;
    if (!ending) {
      ending = true;
      if (real !== 0) {
        failCode = real;
        console.error(c('31', '✗'), `${label} 退出（code ${real}），另一个进程一并停止`);
      }
      killTree(other.pid);
    }
    if (++exited === 2) finish();
  };
  api.on('exit', onExit('api', web));
  web.on('exit', onExit('web', api));
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => stopAll(sig === 'SIGINT' ? 'Ctrl+C' : sig));
  }

  console.log('');
  console.log(`  API  ${c('1', `http://127.0.0.1:${apiPort}`)}   ·   Web ${c('1', `http://localhost:${webPort}`)}`);
  console.log('');
}

function dockerAvailable() {
  const r = spawnSync('docker', ['version'], { stdio: 'ignore', shell: IS_WIN });
  if (r.error?.code === 'ENOENT') die('未找到 docker 命令。请安装 Docker Desktop（Windows）或 docker-engine，并确保已启动。');
  if (r.status !== 0) die('docker 守护进程没在运行。请先启动 Docker Desktop / dockerd 后重试。');
  if (spawnSync('docker', ['compose', 'version'], { stdio: 'ignore', shell: IS_WIN }).status !== 0) {
    die('docker compose 不可用，请确认 docker 版本 >= 20.10（自带 compose 插件）。');
  }
}

function startDocker() {
  dockerAvailable();
  const missing = SERVICES.filter((s) => run('docker', ['image', 'inspect', s.image], { inherit: false }) !== 0);

  if (missing.length) {
    info(`镜像缺失（${missing.map((m) => m.name).join('、')}），首次编译需要几分钟…`);
    if (run('docker', ['compose', 'build', ...missing.map((m) => m.name)]) !== 0) die('docker compose build 失败');
    ok('镜像编译完成');
  } else {
    info('镜像已存在，跳过编译');
  }

  if (run('docker', ['compose', 'up', '-d']) !== 0) die('docker compose up 失败');
  // `aol-db` and the agent skills read this file when ONTOLOGY_API_BASE_URL is unset.
  fs.writeFileSync(PORTS_FILE, JSON.stringify({ api: API_PORT, web: WEB_PORT, at: Date.now() }));
  ok(`栈已后台启动：API http://127.0.0.1:${API_PORT} · Web http://localhost:${WEB_PORT}`);
  info(`数据在 named volume "ontology-data" 中保留；停止用 ${IS_WIN ? 'stop.bat' : './stop.sh'}（不会删数据）`);
}

// ---------- stop ----------

function stopLocal(dataDir = null) {
  const files = dataDir ? projectRuntime(dataDir) : { pid: PID_FILE, ports: PORTS_FILE };
  fs.rmSync(files.ports, { force: true });
  if (!fs.existsSync(files.pid)) return false;
  let pids = [];
  try { const j = JSON.parse(fs.readFileSync(files.pid, 'utf8')); pids = [j.api, j.web].filter((v) => Number.isInteger(v)); } catch {}
  fs.rmSync(files.pid, { force: true });
  for (const pid of pids) killTree(pid);
  ok(pids.length ? `已结束 local 进程（${pids.join('、')}）` : '已清理过期的 local 进程记录');
  return true;
}

function stopDocker() {
  const ps = spawnSync('docker', ['compose', 'ps', '-q'], { cwd: ROOT, encoding: 'utf8', shell: IS_WIN });
  if (ps.error || ps.status !== 0) return false; // 没有 docker 就谈不上容器
  if (!ps.stdout.trim()) return false;
  run('docker', ['compose', 'down']);
  fs.rmSync(PORTS_FILE, { force: true });
  ok('容器栈已停止（数据卷保留，删数据用 docker compose down -v）');
  return true;
}

// ---------- 入口 ----------

/** Tests import this module; only a real `node scripts/dev.mjs` run starts things. */
function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  const mode = (process.argv[2] || 'local').toLowerCase();
  const rest = process.argv.slice(3);
  let dataDir = null;
  try {
    dataDir = parseDataDir(rest);
  } catch (e) {
    die(e.message);
  }
  switch (mode) {
    case 'local':
      startLocal(dataDir).catch((e) => die(String(e?.stack || e)));
      break;
    case 'docker':
      if (dataDir) die('--data-dir 仅支持 local 模式；docker 栈的数据在 named volume 中');
      startDocker();
      break;
    case 'stop':
      if (dataDir) {
        if (!stopLocal(dataDir)) info('没有发现该项目的运行中 local 进程');
      } else {
        const local = stopLocal();
        const docker = stopDocker();
        if (!local && !docker) info('没有发现运行中的 local 进程或容器栈');
      }
      break;
    default:
      die(`未知模式 "${mode}"。用法：${IS_WIN ? 'start.bat' : './start.sh'} [local|docker] [--data-dir <目录>]，停止用 ${IS_WIN ? 'stop.bat' : './stop.sh'} [--data-dir <目录>]`);
  }
}
