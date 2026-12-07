import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const version = '4.1.0';
const release = 'https://github.com/OpenPetsHQ/openpets/releases/download/v' + version;
// Pinned digests of the upstream release artifacts, including the signed NSIS installer.
const assets = {
  'win32-x64': ['win-x64-setup.exe', 654478603, '4b6424b6fc0a14412f88d79907e4437bfda816db7b8e282b0e90b654f065f8be'],
  'darwin-arm64': ['mac-arm64.zip', 654475709, '3fa6adef9beaacdbf3e2442fc1bc233c3aec5245f48a8f49eec1e7b43aed2a11'],
  'darwin-x64': ['mac-x64.zip', 654477472, '0c0b18f2e549e5db39b9e6801b8049816468b5111f60145cfba1165fe2078c88'],
};

export function releaseAsset(platform, arch) {
  // Windows on ARM supports the upstream x64 desktop app through emulation.
  const asset = assets[platform + '-' + (platform === 'win32' && arch === 'arm64' ? 'x64' : arch)];
  if (!asset) throw new Error(`OpenPets 没有可用的 ${platform}/${arch} 安装包，可用 --no-pet 跳过桌宠。`);
  const [suffix, id, digest] = asset;
  return { name: 'OpenPets-' + version + '-' + suffix, id, digest };
}

export async function verifyPackage(file, digest) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== digest) throw new Error('OpenPets 安装包 SHA-256 校验失败。');
}

export async function prepareOpenPetsFirstLaunch(appData = process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support')
  : process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')) {
  // OpenPets 4.1 stores its Electron profile under the scoped package name.
  const profile = path.join(appData, '@open-pets', 'desktop');
  const state = path.join(profile, 'openpets-state.json');
  if (existsSync(state)) return;
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(path.join(profile, '.raison-'));
  try {
    const seed = path.join(stage, 'openpets-state.json');
    await writeFile(seed, JSON.stringify({
      version: 1,
      // OpenPets normally marks the current changelog as seen when no state file exists.
      preferences: { openDefaultPetOnLaunch: false, lastSeenWhatsNewVersion: version },
    }), { mode: 0o600 });
    // Publish the complete profile only if neither OpenPets nor another installer created it.
    await link(seed, state);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function installedApp() {
  if (process.platform === 'darwin') {
    return [path.join(os.homedir(), 'Applications/OpenPets.app'), '/Applications/OpenPets.app']
      .find(existsSync);
  }
  const candidates = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs/OpenPets'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'OpenPets')];
  for (const dir of candidates.filter(Boolean)) {
    const app = path.join(dir, 'openpets.exe');
    if (existsSync(app)) return app;
  }
  // The upstream installer also registers its URL handler for custom install locations.
  try {
    const { stdout } = await run('reg.exe', ['query', 'HKCR\\openpets\\shell\\open\\command', '/ve'], { windowsHide: true });
    const app = stdout.match(/REG_SZ\s+"?([^"\r\n]+?\\openpets\.exe)"?(?:\s|$)/i)?.[1];
    if (app && path.isAbsolute(app) && existsSync(app)) {
      // Electron can register the protocol while running an unpacked temporary copy.
      const relative = path.relative(os.tmpdir(), app);
      if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return app;
    }
  } catch { /* No registered installation. */ }
}

async function installApp() {
  const asset = releaseAsset(process.platform, process.arch);
  const work = await mkdtemp(path.join(os.tmpdir(), 'ontoraison-openpets-'));
  try {
    const file = path.join(work, asset.name);
    if (process.env.ONTOLOGY_OPENPETS_PACKAGE) {
      await copyFile(process.env.ONTOLOGY_OPENPETS_PACKAGE, file);
    } else {
      console.log(`• 正在下载 OpenPets ${version}（约 220 MB）…`);
      const curl = process.platform === 'win32' ? 'curl.exe' : '/usr/bin/curl';
      const args = ['--fail', '--silent', '--show-error', '--location', '--retry', '1', '--connect-timeout', '15',
        '--speed-limit', '1024', '--speed-time', '45', '--output', file];
      try {
        await run(curl, [...args, release + '/' + asset.name], { windowsHide: true });
      } catch {
        console.log('• 正在从 GitHub Releases API 重试下载 …');
        await run(curl, [...args, '--header', 'Accept: application/octet-stream',
          `https://api.github.com/repos/OpenPetsHQ/openpets/releases/assets/${asset.id}?download=1`], { windowsHide: true });
      }
    }
    await verifyPackage(file, asset.digest);
    // Prepare the profile before the Windows installer has a chance to launch the app.
    await prepareOpenPetsFirstLaunch();
    console.log('• 正在为当前用户安装 OpenPets …');
    if (process.platform === 'win32') {
      await run(path.resolve(file), ['/S', '/currentuser'], { windowsHide: true });
    } else {
      const apps = path.join(os.homedir(), 'Applications');
      await mkdir(apps, { recursive: true });
      const stage = await mkdtemp(path.join(apps, '.openpets-'));
      try {
        await run('/usr/bin/ditto', ['-x', '-k', path.resolve(file), stage]);
        const dest = path.join(apps, 'OpenPets.app');
        try {
          await rename(path.join(stage, 'OpenPets.app'), dest);
        } catch (err) {
          // A concurrent installer may have already promoted the complete bundle.
          if (!['EEXIST', 'ENOTEMPTY'].includes(err.code) || !existsSync(dest)) throw err;
        }
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
    }
    const app = await installedApp();
    if (!app) throw new Error('安装程序已退出，但未找到 OpenPets 应用。');
    return app;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function ensureOpenPetsRunning(client, requireInstallation = false) {
  const running = (await client.status()).appRunning;
  if (running && !requireInstallation) return;
  if (!['darwin', 'win32'].includes(process.platform)) throw new Error('请先在本机打开 OpenPets。');
  const installed = await installedApp();
  if (installed && running) return;
  if (installed) await prepareOpenPetsFirstLaunch();
  const app = installed ?? await installApp();
  console.log('• 正在启动 OpenPets …');
  if (process.platform === 'darwin') {
    await run('/usr/bin/open', [app]);
  } else {
    const child = spawn(app, [], { cwd: path.dirname(app), detached: true, stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject));
    child.unref();
  }
  const deadline = Date.now() + 45_000;
  do {
    if ((await client.status()).appRunning) return;
    await delay(400);
  } while (Date.now() < deadline);
  throw new Error(`OpenPets 尚未就绪。请打开 ${app}，完成系统提示后运行 npm run pet:enable。`);
}
