import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkout, enabledFile, launchDesktopPet, petDirectory } from './pet-launch.mjs';
import { envApiPort } from './dev.mjs';

const petId = 'ontoraison';
const pulseTimeout = 15_000;
const bubbleInterval = 1_400;

async function openQueue() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(petDirectory, 'activity.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 200;
    PRAGMA secure_delete = ON;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS worker (
      id INTEGER PRIMARY KEY CHECK (id = 1), pid INTEGER, pulse INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO worker VALUES (1, NULL, 0);
    -- A watcher from before the display table only showed the pet while the API was online.
    UPDATE worker SET pid = NULL, pulse = 0
      WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'display');
    CREATE TABLE IF NOT EXISTS display (pid INTEGER PRIMARY KEY, lease TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending (id INTEGER PRIMARY KEY, label TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL);
    COMMIT;
  `);
  return db;
}

export function selectedLabels(doc, terms) {
  const labels = new Set();
  for (const term of terms) {
    const match = /^(classes|relationships)\.(.+)$/u.exec(term);
    if (!match) continue;
    const [, section, key] = match;
    if (!Object.hasOwn(doc[section], key)) continue;
    const label = doc[section][key].displayName || key;
    // OpenPets accepts a short single line. Never substitute a description,
    // property value, SQL statement or the agent's prompt.
    if (typeof label === 'string' && label.trim() && label.length <= 100 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) {
      labels.add(label.trim());
    }
  }
  return [...labels];
}

async function report(file, terms) {
  if (!existsSync(enabledFile) || !file || !terms.length) return;
  const { getDiscoveryFilePath } = await import('@open-pets/client');
  if (!existsSync(getDiscoveryFilePath())) return;
  const { loadAolFile, parseAolContent } = await import('@ontology/aol-validator');
  const doc = file === '-' ? parseAolContent(readFileSync(0, 'utf8')) : loadAolFile(file);
  const labels = selectedLabels(doc, terms);
  if (!labels.length) return;
  const db = await openQueue();
  try {
    db.exec('BEGIN IMMEDIATE');
    const now = Date.now();
    db.prepare('DELETE FROM pending WHERE expires <= ?').run(now);
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM pending').get();
    const expires = now + 30_000 + (count + labels.length) * bubbleInterval;
    const insert = db.prepare('INSERT OR IGNORE INTO pending(label, expires) VALUES (?, ?)');
    for (const label of labels) insert.run(label, expires);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

async function desktopClient(responseTimeoutMs) {
  const { createOpenPetsClient } = await import('@open-pets/client');
  return createOpenPetsClient({ remote: false, connectTimeoutMs: 600, responseTimeoutMs });
}

function localTarget() {
  try {
    const { api, at } = JSON.parse(readFileSync(path.join(checkout, '.dev.local.ports'), 'utf8'));
    if (Number.isInteger(api) && api > 0 && api <= 65535) return { port: api, at };
  } catch { /* Direct API / docker compose starts have no launcher record. */ }
  return { port: envApiPort() ?? 3088, at: 0 };
}

async function platformOnline(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      redirect: 'error', signal: AbortSignal.timeout(700),
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body.ok === true && body.service === 'ontology-platform';
  } catch {
    return false;
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

function claimWorker(db) {
  // The desktop host may launch us from enable, local or docker concurrently.
  db.exec('BEGIN IMMEDIATE');
  try {
    const { pid, pulse } = db.prepare('SELECT pid, pulse FROM worker').get();
    if (pulse > Date.now() - pulseTimeout && pidAlive(pid)) return false;
    db.prepare('UPDATE worker SET pid = ?, pulse = ?').run(process.pid, Date.now());
    db.exec('DELETE FROM display');
    return true;
  } finally {
    db.exec('COMMIT');
  }
}

async function watch() {
  if (!existsSync(enabledFile)) return;
  const pet = await desktopClient(1200);
  const db = await openQueue();
  if (!claimWorker(db)) {
    db.close();
    return;
  }
  let lease;
  let synchronizedTarget;
  let lastHeartbeat = 0;
  let showingEntity = false;
  let visible = false;
  let lastSeen = Date.now();
  let stopping = false;
  const stop = () => { stopping = true; };
  try {
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    while (!stopping && existsSync(enabledFile)) {
      const now = Date.now();
      const owned = db.prepare('UPDATE worker SET pulse = ? WHERE pid = ?').run(now, process.pid);
      if (!owned.changes) break;
      const { port, at } = localTarget();
      const online = await platformOnline(port);
      const target = `${port}/${at}`;
      try {
        if (!lease) {
          lease = await pet.acquireLease({ requestedPetId: petId });
          lastHeartbeat = now;
          if (lease.actualTargetPetId !== petId) throw new Error('Pet unavailable');
        } else if (now - lastHeartbeat >= 4000) {
          await pet.heartbeatLease(lease.leaseId);
          lastHeartbeat = now;
        }
        lastSeen = now;
        if (online) {
          if (synchronizedTarget !== target) {
            if (synchronizedTarget) db.exec('DELETE FROM pending');
            const result = await pet.say('认知已同步', { leaseId: lease.leaseId, reaction: 'success' });
            if (result.shown === false) throw new Error('Pet hidden');
            synchronizedTarget = target;
            showingEntity = false;
          } else {
            db.prepare('DELETE FROM pending WHERE expires <= ?').run(now);
            const next = db.prepare('DELETE FROM pending WHERE id = (SELECT MIN(id) FROM pending) RETURNING label').get();
            if (next) {
              await pet.say(next.label, { leaseId: lease.leaseId, reaction: 'working' });
              showingEntity = true;
            } else if (showingEntity) {
              await pet.react('idle', { leaseId: lease.leaseId });
              showingEntity = false;
            }
          }
        } else if (synchronizedTarget) {
          await pet.say('同步器已离线', { leaseId: lease.leaseId, reaction: 'waiting' });
        } else if (!visible) {
          const result = await pet.react('idle', { leaseId: lease.leaseId });
          if (result.shown === false) throw new Error('Pet hidden');
        }
        if (!visible) {
          db.prepare('INSERT OR REPLACE INTO display VALUES (?, ?)').run(process.pid, lease.leaseId);
          visible = true;
        }
      } catch {
        // The user may quit or reopen OpenPets while the API stays online.
        db.prepare('DELETE FROM display WHERE pid = ?').run(process.pid);
        visible = false;
        synchronizedTarget = undefined;
        if (lease) await pet.releaseLease(lease.leaseId).catch(() => {});
        lease = undefined;
      }
      if (!online || !visible) {
        db.exec('DELETE FROM pending');
        synchronizedTarget = undefined;
        if (!online && !lease && now - lastSeen >= 60_000) break;
      }
      await delay(bubbleInterval);
    }
  } finally {
    db.exec('BEGIN IMMEDIATE');
    const released = db.prepare('UPDATE worker SET pid = NULL, pulse = 0 WHERE pid = ?').run(process.pid);
    db.prepare('DELETE FROM display WHERE pid = ?').run(process.pid);
    if (released.changes) db.exec('DELETE FROM pending');
    db.exec('COMMIT');
    db.close();
    if (lease) await pet.releaseLease(lease.leaseId).catch(() => {});
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }
}

async function main([command, file, ...terms]) {
  if (command === 'entities') {
    // A display failure must never change the agent's query result or status.
    await report(file, terms).catch(() => {});
  } else if (command === 'watch') {
    await watch();
  } else if (command === 'enable' || command === 'install') {
    const pet = await desktopClient();
    const { ensureOpenPetsRunning } = await import('./openpets-install.mjs');
    await ensureOpenPetsRunning(pet, command === 'install');
    mkdirSync(petDirectory, { recursive: true, mode: 0o700 });
    const folder = path.join(checkout, 'Assets', 'ontoraison-pet');
    const fingerprint = createHash('sha256').update(readFileSync(path.join(folder, 'pet.json')))
      .update(readFileSync(path.join(folder, 'spritesheet.webp'))).digest('hex');
    const current = existsSync(enabledFile) && readFileSync(enabledFile, 'utf8').trim() === fingerprint;
    if (!current || !(await pet.listPets()).pets.some(item => item.id === petId && !item.broken)) {
      await pet.installLocalPet(folder, { kind: 'folder' });
    }
    const db = await openQueue();
    try {
      writeFileSync(enabledFile, fingerprint, { mode: 0o600 });
      launchDesktopPet();
      const shown = db.prepare('SELECT lease FROM display JOIN worker USING (pid) WHERE pulse > ?');
      const deadline = Date.now() + 25_000;
      do {
        const row = shown.get(Date.now() - pulseTimeout);
        if (row && (await pet.status({ leaseId: row.lease })).leaseActive) {
          console.log('✓ Raison 桌宠已启动。');
          return;
        }
        await delay(300);
      } while (Date.now() < deadline);
      throw new Error('OpenPets 已运行，但 Raison 尚未显示。请检查 OpenPets 的桌宠显示设置后运行 npm run pet:enable。');
    } finally {
      db.close();
    }
  } else if (command === 'disable') {
    rmSync(enabledFile, { force: true });
    console.log('OntoRaison 桌宠通知已关闭。');
  } else {
    throw new Error('Usage: node scripts/pet.mjs enable | disable | entities <ontology-file> <classes.Name|relationships.name> ...');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
}
