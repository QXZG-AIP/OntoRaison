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
import { launchDesktopPet } from './pet-launch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
const PID_FILE = path.join(ROOT, '.dev.local.pid');
// 本次 local 栈实际监听的端口，写在仓根供下游读取（aol-db、示例脚本、aol-guide）。
// 默认端口被占用时会后移，所以下游不能假定 3088/3091。stop 时删除。
const PORTS_FILE = path.join(ROOT, '.dev.local.ports');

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

/** 能成功绑定到 127.0.0.1 才算空闲；被占用或不可绑定时返回 false。 */
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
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

async function startLocal() {
  ensureNode();
  if (checkReady().length > 0) die(NOT_READY);

  // 端口被占用就自动后移：默认端口能占就占，占不到往后找空闲的。
  const apiPort = await pickPort(envApiPort() ?? API_PORT);
  const webPort = await pickPort(WEB_PORT, new Set([apiPort]));
  if (apiPort !== API_PORT || webPort !== WEB_PORT) {
    warn(`默认端口被占用，本改用 API(${apiPort}) + Web(${webPort})`);
  }

  info(`启动 local 栈：API(${apiPort}) + Web(${webPort})，Ctrl+C 一起停止`);

  // POSIX：detached 让每个 npm 自成进程组，杀组能连 tsx/vite 一起带走；
  // Windows：shell 起的 cmd 树用 taskkill /T 收口。
  // 端口经 env 下传：API 侧读 DEV_API_PORT（优先于 .env 的 PORT），
  // vite 侧读 DEV_WEB_PORT 并据此改写 /api 代理目标。
  const opts = {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !IS_WIN,
    shell: IS_WIN,
    env: { ...process.env, DEV_API_PORT: String(apiPort), DEV_WEB_PORT: String(webPort) },
  };
  const api = spawn('npm', ['run', 'dev:api'], opts);
  const web = spawn('npm', ['run', 'dev:web'], opts);
  pipePrefixed(api.stdout, '[api]', '35');
  pipePrefixed(api.stderr, '[api]', '35');
  pipePrefixed(web.stdout, '[web]', '36');
  pipePrefixed(web.stderr, '[web]', '36');

  fs.writeFileSync(PID_FILE, JSON.stringify({ api: api.pid, web: web.pid, at: Date.now() }));
  fs.writeFileSync(PORTS_FILE, JSON.stringify({ api: apiPort, web: webPort, at: Date.now() }));
  launchDesktopPet();

  let ending = false;
  let exited = 0;
  let failCode = 0;
  const finish = () => {
    fs.rmSync(PID_FILE, { force: true });
    fs.rmSync(PORTS_FILE, { force: true });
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
  launchDesktopPet();
  ok(`栈已后台启动：API http://127.0.0.1:${API_PORT} · Web http://localhost:${WEB_PORT}`);
  info(`数据在 named volume "ontology-data" 中保留；停止用 ${IS_WIN ? 'stop.bat' : './stop.sh'}（不会删数据）`);
}

// ---------- stop ----------

function stopLocal() {
  fs.rmSync(PORTS_FILE, { force: true });
  if (!fs.existsSync(PID_FILE)) return false;
  let pids = [];
  try { const j = JSON.parse(fs.readFileSync(PID_FILE, 'utf8')); pids = [j.api, j.web].filter((v) => Number.isInteger(v)); } catch {}
  fs.rmSync(PID_FILE, { force: true });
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
  switch (mode) {
    case 'local':
      startLocal().catch((e) => die(String(e?.stack || e)));
      break;
    case 'docker':
      startDocker();
      break;
    case 'stop': {
      const local = stopLocal();
      const docker = stopDocker();
      if (!local && !docker) info('没有发现运行中的 local 进程或容器栈');
      break;
    }
    default:
      die(`未知模式 "${mode}"。用法：${IS_WIN ? 'start.bat' : './start.sh'} [local|docker]，停止用 ${IS_WIN ? 'stop.bat' : './stop.sh'}`);
  }
}
