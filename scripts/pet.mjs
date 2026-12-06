import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkout, enabledFile, launchDesktopPet, petDirectory } from './pet-launch.mjs';
import { envApiPort } from './dev.mjs';

const petId = 'ontoraison';
const pulseTimeout = 15_000;
const pollInterval = 800;
const dwell = 2_200;
const idleDuration = 5_000;
const readyDuration = 2_000;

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
    -- Transfer ownership from a running speech-bubble watcher on first upgrade.
    UPDATE worker SET pid = NULL, pulse = 0
      WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'face_display');
    CREATE TABLE IF NOT EXISTS face_display (pid INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS face_queue (id INTEGER PRIMARY KEY, event TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL);
    COMMIT;
  `);
  return db;
}

function displayName(definitions, key) {
  if (typeof key !== 'string' || !Object.hasOwn(definitions, key)) return;
  const name = definitions[key].displayName || key;
  if (typeof name === 'string' && name.trim() && name.length <= 100 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return name.trim();
}

export function selectedEvents(doc, terms) {
  const events = [];
  for (const term of new Set(terms)) {
    const match = /^(classes|relationships)\.(.+)$/u.exec(term);
    if (!match) continue;
    const [, section, key] = match;
    const label = displayName(doc[section], key);
    if (!label) continue;
    const event = {scope:JSON.stringify([doc.ontology, doc.version]), term, label};
    if (section === 'relationships') {
      const { fromClass, toClass } = doc.relationships[key];
      const from = displayName(doc.classes, fromClass);
      const to = displayName(doc.classes, toClass);
      if (from && to) Object.assign(event, {from, to});
    }
    events.push(event);
  }
  return events;
}

async function report(file, terms) {
  if (!existsSync(enabledFile) || !file || !terms.length) return;
  const { loadAolFile, parseAolContent } = await import('@ontology/aol-validator');
  const doc = file === '-' ? parseAolContent(readFileSync(0, 'utf8')) : loadAolFile(file);
  const events = selectedEvents(doc, terms);
  if (!events.length) return;
  const db = await openQueue();
  try {
    db.exec('BEGIN IMMEDIATE');
    const now = Date.now();
    db.prepare('DELETE FROM face_queue WHERE expires <= ?').run(now);
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM face_queue').get();
    const expires = now + 30_000 + (count + events.length) * (dwell + pollInterval);
    const insert = db.prepare('INSERT OR IGNORE INTO face_queue(event, expires) VALUES (?, ?)');
    for (const event of events) insert.run(JSON.stringify(event), expires);
    db.exec('COMMIT');
    const worker = db.prepare('SELECT pid, pulse FROM worker WHERE id = 1').get();
    if (worker.pulse < now - pulseTimeout || !pidAlive(worker.pid)) launchDesktopPet();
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
    db.exec('DELETE FROM face_display');
    return true;
  } finally {
    db.exec('COMMIT');
  }
}

// Only a selected ontology definition confirms a sync. API health resets this
// knowledge across disconnects and service restarts.
export function faceSequence() {
  let target;
  let recent = [];
  let scope;
  let face;
  return function next(now, connection, takeEvent) {
    const changed = connection !== target;
    if (changed || !face) {
      target = connection;
      recent = [];
      scope = undefined;
      face = connection ? { mode: 'idle', until: now + idleDuration } : { mode: 'offline' };
      return face;
    }
    if (!connection || (face.mode === 'access' && now < face.until)) return face;
    const event = takeEvent();
    if (event) {
      if (scope !== event.scope) recent = [];
      scope = event.scope;
      const words = event.from && event.to ? [event.from, event.label, event.to] : [event.label];
      const history = recent.filter(word => !words.includes(word)).slice(-2);
      face = { mode: 'access', event, history, until: now + dwell };
      recent = [...history, ...words].slice(-3);
    } else if (face.mode === 'access') {
      face = { mode: 'synced', until: now + dwell };
      recent = [];
    } else if (now >= face.until) {
      face = face.mode === 'idle'
        ? { mode: 'ready', until: now + readyDuration }
        : { mode: 'idle', until: now + idleDuration };
    }
    return face;
  };
}

async function watch(openWindow) {
  if (!existsSync(enabledFile)) return;
  const db = await openQueue();
  if (!claimWorker(db)) {
    db.close();
    return;
  }
  let window;
  let target;
  let shown;
  let failures = 0;
  let stopping = false;
  const stop = () => { stopping = true; };
  const dismiss = () => {
    rmSync(enabledFile, { force: true });
    stop();
  };
  const nextFace = faceSequence();
  try {
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    const oldest = db.prepare('SELECT id, event FROM face_queue ORDER BY id LIMIT 1');
    let pendingId;
    while (!stopping && existsSync(enabledFile)) {
      const now = Date.now();
      const owned = db.prepare('UPDATE worker SET pulse = ? WHERE pid = ?').run(now, process.pid);
      if (!owned.changes) break;
      const { port, at } = localTarget();
      const online = await platformOnline(port);
      const connection = online ? port + '/' + at : null;
      if (!online || (target && target !== connection)) {
        db.exec('DELETE FROM face_queue');
        pendingId = undefined;
      }
      target = connection;
      db.prepare('DELETE FROM face_queue WHERE expires <= ?').run(now);
      const frameStart = performance.now();
      const face = nextFace(frameStart, connection, () => {
        const row = oldest.get();
        pendingId = row?.id;
        return row && JSON.parse(row.event);
      });
      try {
        window ??= await openWindow(dismiss);
        if (window.failure) throw window.failure;
        if (face !== shown) {
          await window.show(face);
          // Both native renderers acknowledge only after the reveal finishes.
          if (face.until !== undefined) face.until += performance.now() - frameStart;
          if (pendingId !== undefined) {
            db.prepare('DELETE FROM face_queue WHERE id = ?').run(pendingId);
            pendingId = undefined;
          }
          if (!shown) {
            db.prepare('INSERT OR REPLACE INTO face_display VALUES (?)').run(process.pid);
          }
          shown = face;
        }
        failures = 0;
      } catch (error) {
        db.prepare('DELETE FROM face_display WHERE pid = ?').run(process.pid);
        await window?.close();
        window = undefined;
        shown = undefined;
        if (++failures >= 3) throw error;
      }
      const remaining = (face.until ?? Infinity) - performance.now();
      await delay(Math.min(pollInterval, Math.max(0, remaining)));
    }
  } finally {
    db.exec('BEGIN IMMEDIATE');
    const released = db.prepare('UPDATE worker SET pid = NULL, pulse = 0 WHERE pid = ?').run(process.pid);
    db.prepare('DELETE FROM face_display WHERE pid = ?').run(process.pid);
    if (released.changes) db.exec('DELETE FROM face_queue');
    db.exec('COMMIT');
    db.close();
    await window?.close();
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }
}

async function main([command, file, ...terms]) {
  if (command === 'entities') {
    // A display failure must never change the agent's query result or status.
    await report(file, terms).catch(() => {});
  } else if (command === 'watch') {
    const { openFaceWindow } = await import('./pet-window.mjs');
    await watch(openFaceWindow);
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
      const shown = db.prepare('SELECT pid FROM face_display JOIN worker USING (pid) WHERE pulse > ?');
      const deadline = Date.now() + 25_000;
      do {
        const row = shown.get(Date.now() - pulseTimeout);
        if (row && pidAlive(row.pid)) {
          console.log('✓ Raison 桌宠已启动。');
          return;
        }
        await delay(300);
      } while (Date.now() < deadline);
      throw new Error('Raison 面屏尚未确认显示，请检查本机的桌面会话。');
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
