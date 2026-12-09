import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const PREFIX = '.ontoraison-install';

function stat(file) {
  try {
    return fs.lstatSync(file, { bigint: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function identity(file) {
  const info = stat(file);
  return info ? `${info.dev}:${info.ino}` : null;
}

// Resolve aliases in parent directories without following a link at the file
// being replaced. Nonexistent parents inherit their closest existing path.
export function installationDirectory(dir) {
  const absolute = path.resolve(dir);
  if (stat(absolute)) return fs.realpathSync(absolute);
  const parent = path.dirname(absolute);
  if (parent === absolute) throw new Error(`安装目录所在的磁盘不可用：${absolute}`);
  return path.join(installationDirectory(parent), path.basename(absolute));
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

function readState(file) {
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile()) throw new Error(`安装记录不是普通文件：${file}`);
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (state && typeof state === 'object' && !Array.isArray(state)) return state;
  } catch (error) {
    throw new Error(`无法读取安装记录：${file}（${error.message}）`);
  }
  throw new Error(`安装记录格式有误，请保留该文件：${file}`);
}

function withAcquisitionGuard(dir, lock, action) {
  const prefix = `${path.basename(lock)}.acquire-`;
  const name = `${prefix}${process.pid}-${randomUUID()}`;
  const guard = path.join(dir, name);
  fs.mkdirSync(guard, { mode: 0o700 });
  try {
    // Publish our own guard before looking for other contenders. If two
    // installers arrive together, at least one backs out before any rename.
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === name || !entry.name.startsWith(prefix)) continue;
      const match = /^(\d+)-[0-9a-f-]{36}$/.exec(entry.name.slice(prefix.length));
      if (!match) continue;
      const pid = Number(match[1]);
      if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 2 ** 31 - 1) continue;
      if (isRunning(pid)) throw new Error(`另一个安装进程正在使用 ${dir}，请稍后重试。`);
      fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
    }
    return action(guard);
  } finally {
    try {
      fs.rmdirSync(guard);
    } catch (error) {
      console.warn(`无法清理安装锁：${error.message}`);
    }
  }
}

function checkPreviousOwner(lock, dir, journal, allowEmpty = false) {
  const info = stat(lock);
  if (!info) return null;
  if (!info.isDirectory()) throw new Error(`安装锁路径已被占用：${lock}`);
  const owner = readState(path.join(lock, 'owner.json'));
  if (!owner && allowEmpty && fs.readdirSync(lock).length === 0) return null;
  if (!owner || !Number.isSafeInteger(owner.pid) ||
      owner.pid < 0 || owner.pid > 2 ** 31 - 1 ||
      typeof owner.journal !== 'string' || !path.isAbsolute(owner.journal) ||
      !/^[0-9a-f-]{36}$/.test(owner.id)) {
    throw new Error(`无法确认安装锁的状态：${lock}`);
  }
  if (owner.pid > 0 && isRunning(owner.pid)) throw new Error(`另一个安装进程正在使用 ${dir}，请稍后重试。`);
  if (owner.journal !== journal && stat(owner.journal)) {
    throw new Error(`此目录有待恢复的安装。请用上次的安装环境重试。恢复记录：${owner.journal}`);
  }
  return owner;
}

function recoverLockClaim(claim, lock, dir, journal, current) {
  const info = stat(claim);
  if (!info) return;
  if (!info.isDirectory() || fs.readdirSync(claim).some((entry) => entry !== 'previous')) {
    throw new Error(`安装锁恢复目录包含未知内容，请保留该目录：${claim}`);
  }
  const previous = path.join(claim, 'previous');
  const owner = checkPreviousOwner(previous, dir, journal, true);
  if (owner && fs.readdirSync(previous).some((entry) => entry !== 'owner.json')) {
    throw new Error(`安装锁恢复目录包含未知内容，请保留该目录：${previous}`);
  }
  if (owner && !current) {
    // Keep the displaced owner's journal reference reachable even if this
    // attempt is interrupted before publishing its own lock.
    fs.renameSync(previous, lock);
  } else if (owner && owner.journal !== current.journal && stat(owner.journal)) {
    throw new Error(`安装锁指向不同的恢复记录，请保留该目录：${claim}`);
  }
  fs.rmSync(claim, { recursive: true, force: true });
}

function acquireLock(dir, journal) {
  const lock = path.join(dir, `${PREFIX}.lock`);
  const id = randomUUID();
  const claim = `${lock}.recover`;
  const ownerFile = path.join(lock, 'owner.json');
  withAcquisitionGuard(dir, lock, (guard) => {
    const candidate = path.join(guard, 'candidate');
    const current = checkPreviousOwner(lock, dir, journal);
    recoverLockClaim(claim, lock, dir, journal, current);
    fs.mkdirSync(candidate, { mode: 0o700 });
    try {
      fs.writeFileSync(path.join(candidate, 'owner.json'), JSON.stringify({ id, pid: process.pid, journal }),
        { flag: 'wx', flush: true, mode: 0o600 });
      if (stat(lock)) {
        fs.mkdirSync(claim, { mode: 0o700 });
        fs.renameSync(lock, path.join(claim, 'previous'));
      }
      // Keep the displaced owner reachable if publishing the candidate fails.
      fs.renameSync(candidate, lock);
      try {
        fs.rmSync(claim, { recursive: true, force: true });
      } catch (error) {
        console.warn(`旧安装锁待清理，重试原命令可继续清理：${error.message}`);
      }
    } finally {
      fs.rmSync(candidate, { recursive: true, force: true });
    }
  });
  return (pending) => {
    if (pending) {
      // Keep the recovery record associated with this directory even after
      // the current process releases it. A different bin cannot skip recovery.
      fs.writeFileSync(ownerFile, JSON.stringify({ id, pid: 0, journal }), { flush: true });
    } else {
      const released = `${lock}.owner-${id}`;
      fs.renameSync(lock, released);
      fs.rmSync(released, { recursive: true, force: true });
    }
  };
}

function missingDirectories(dir) {
  if (stat(dir)) return [];
  const parent = path.dirname(dir);
  if (parent === dir) throw new Error(`安装目录所在的磁盘不可用：${dir}`);
  return [...missingDirectories(parent), dir];
}

function removeEmptyDirectories(dirs) {
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
    try {
      fs.rmdirSync(dir);
    } catch (error) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
    }
  }
}

function saveState(journal, state) {
  const temporary = `${journal}.tmp`;
  // A previous shutdown may have left an incomplete write alongside the journal.
  fs.rmSync(temporary, { force: true });
  try {
    fs.writeFileSync(temporary, JSON.stringify(state), { flag: 'wx', flush: true, mode: 0o600 });
    fs.renameSync(temporary, journal);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

function stagePath(state, entry, index) {
  return path.join(path.dirname(entry.target), `${PREFIX}-${state.id}-${index}`);
}

function rollback(journal, state) {
  if (state.phase !== 'replacing') return;
  const errors = [];
  for (let index = state.entries.length - 1; index >= 0; index -= 1) {
    const entry = state.entries[index];
    const stage = stagePath(state, entry, index);
    const previous = path.join(stage, 'previous');
    const staged = path.join(stage, 'new');
    try {
      const current = identity(entry.target);
      const backup = identity(previous);
      const installed = current !== null && current === entry.replacement;
      if (backup !== null && backup !== entry.original) throw new Error('备份已变更');
      if (current !== null && current !== entry.original && !installed) throw new Error('目标已被其他程序替换');
      if (entry.original !== null && backup === null && current !== entry.original) {
        throw new Error('找不到原文件的备份');
      }
      if (installed) {
        if (stat(staged)) throw new Error('暂存路径已被占用');
        fs.renameSync(entry.target, staged);
      }
      if (backup !== null) fs.renameSync(previous, entry.target);
    } catch (error) {
      errors.push(`${entry.target}（${error.message}）`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  state.phase = 'rolled-back';
  saveState(journal, state);
}

function cleanUp(journal, state) {
  for (const [index, entry] of state.entries.entries()) {
    fs.rmSync(stagePath(state, entry, index), { recursive: true, force: true });
  }
  fs.rmSync(`${journal}.tmp`, { force: true });
  fs.unlinkSync(journal);
}

function validateState(state, journal) {
  if (!/^[0-9a-f-]{36}$/.test(state.id) ||
      !['staging', 'replacing', 'rolled-back', 'committed'].includes(state.phase) ||
      !Array.isArray(state.roots) || !state.roots.every((dir) => typeof dir === 'string' && path.isAbsolute(dir)) ||
      !Array.isArray(state.createdRoots) ||
      !state.createdRoots.every((dir) => typeof dir === 'string' && path.isAbsolute(dir)) ||
      !Array.isArray(state.entries) ||
      !state.entries.every((entry) => entry && typeof entry.target === 'string' &&
        path.isAbsolute(entry.target) && [entry.original, entry.replacement]
          .every((value) => value === null || (typeof value === 'string' && /^\d+:\d+$/.test(value))))) {
    throw new Error(`安装恢复记录有误，请保留该文件：${journal}`);
  }
  const roots = new Set([path.dirname(journal), ...state.roots]);
  const ownsParent = (dir) => {
    const prefix = dir.endsWith(path.sep) ? dir : dir + path.sep;
    return [...roots].some((root) => root === dir || root.startsWith(prefix));
  };
  if (state.entries.some(({ target }) => !roots.has(path.dirname(target))) ||
      [...roots].some((dir) => installationDirectory(dir) !== dir) ||
      !state.createdRoots.every(ownsParent)) {
    throw new Error(`安装恢复目录已变更，请保留恢复记录：${journal}`);
  }
}

export function withInstallationLock(bin, roots, action) {
  const journal = path.join(bin, `${PREFIX}.json`);
  const created = missingDirectories(bin);
  const unlock = [];
  try {
    fs.mkdirSync(bin, { recursive: true });
    unlock.push(acquireLock(bin, journal));
    const pending = readState(journal);
    if (pending) validateState(pending, journal);
    else fs.rmSync(`${journal}.tmp`, { force: true });
    const lockedRoots = [...new Set([...roots, ...(pending?.roots ?? [])])].sort();
    for (const dir of lockedRoots) {
      if (dir === bin) continue;
      created.push(...missingDirectories(dir).filter((parent) => !created.includes(parent)));
      fs.mkdirSync(dir, { recursive: true });
      unlock.push(acquireLock(dir, journal));
    }
    if (pending) {
      for (const dir of pending.createdRoots) {
        if (!created.includes(dir)) created.push(dir);
      }
      try {
        rollback(journal, pending);
        cleanUp(journal, pending);
      } catch (error) {
        throw new Error(`上次安装未完全恢复。恢复记录：${journal}\n${error.message}`);
      }
      console.log(pending.phase === 'committed'
        ? '已清理上次安装的临时文件。'
        : '已恢复上次中断的安装。');
    }
    return action(journal, created, lockedRoots);
  } finally {
    if (unlock.length > 0) {
      const pending = stat(journal) !== null;
      for (const release of unlock.reverse()) {
        try {
          release(pending);
        } catch (error) {
          console.warn(`无法清理安装锁：${error.message}`);
        }
      }
    }
    try {
      removeEmptyDirectories(created);
    } catch (error) {
      console.warn(`无法清理本次创建的空目录：${error.message}`);
    }
  }
}

export function applyInstallation(journal, roots, createdRoots, changes, verify) {
  const state = {
    id: randomUUID(),
    roots,
    createdRoots,
    phase: 'staging',
    entries: changes.map(({ target }) => ({ target, original: identity(target), replacement: null })),
  };
  saveState(journal, state);
  try {
    const candidates = new Map();
    for (const [index, entry] of state.entries.entries()) {
      const stage = stagePath(state, entry, index);
      fs.mkdirSync(stage, { mode: 0o700 });
      if (changes[index].write) {
        const staged = path.join(stage, 'new');
        changes[index].write(staged);
        entry.replacement = identity(staged);
        if (entry.replacement === null) throw new Error(`未生成暂存文件：${entry.target}`);
        candidates.set(entry.target, staged);
      }
    }
    verify((target) => {
      const canonical = path.join(installationDirectory(path.dirname(target)), path.basename(target));
      const candidate = candidates.get(canonical);
      if (!candidate) throw new Error(`没有对应的暂存文件：${target}`);
      return candidate;
    });
    saveState(journal, { ...state, phase: 'replacing' });
    state.phase = 'replacing';
    for (const [index, entry] of state.entries.entries()) {
      const stage = stagePath(state, entry, index);
      if (identity(entry.target) !== entry.original) throw new Error(`安装期间目标已变更：${entry.target}`);
      if (entry.original !== null) fs.renameSync(entry.target, path.join(stage, 'previous'));
      if (entry.replacement !== null) fs.renameSync(path.join(stage, 'new'), entry.target);
    }
    verify();
    saveState(journal, { ...state, phase: 'committed' });
    state.phase = 'committed';
  } catch (error) {
    try {
      rollback(journal, state);
      cleanUp(journal, state);
    } catch (recoveryError) {
      throw new Error(`${error.message}\n安装未完全恢复。恢复记录：${journal}\n${recoveryError.message}`);
    }
    const retry = ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)
      ? '请关闭可能占用目标目录的应用，或检查目录权限后，用原命令重试。'
      : '可以用原命令重试。';
    throw new Error(`${error.message}\n已恢复到安装前的状态。${retry}`);
  }
  try {
    cleanUp(journal, state);
  } catch (error) {
    console.warn(`安装已验收，部分临时文件待清理。重试原命令可继续清理。恢复记录：${journal}\n${error.message}`);
  }
}
