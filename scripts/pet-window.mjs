import { spawn } from 'node:child_process';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { drawFace } from './pet-face.mjs';
import { petDirectory } from './pet-launch.mjs';

// The renderer only sees pixels. Alternate two slots so that a reader never
// opens an incomplete frame, even when a long-running request is interrupted.
export async function openFaceWindow(onDismiss) {
  const windows = process.platform === 'win32';
  if (!windows && process.platform !== 'darwin') throw new Error('Raison 面屏需要 Windows 或 macOS 桌面。');
  const dir = await mkdtemp(path.join(tmpdir(), 'raison-face-'));
  let child;
  try {
    await writeFile(path.join(dir, 'blink.png'), drawFace({ mode: 'blink' }).toBuffer('image/png'));
    await writeFile(path.join(dir, 'glass.png'), drawFace({ mode: 'glass' }).toBuffer('image/png'));
    const script = path.join(import.meta.dirname, windows ? 'pet-window.ps1' : 'pet-window-mac.js');
    const args = windows
      ? ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'RemoteSigned', '-File', script]
      : ['-l', 'JavaScript', script];
    const exe = windows
      ? path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
      : '/usr/bin/osascript';
    child = spawn(exe, [...args, dir, String(process.pid), petDirectory], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines = createInterface({ input: child.stdout });
    let failure;
    let pending;
    let revision = 0;
    const cachedFaces = new Set();
    let diagnostics = '';
    child.stderr.on('data', chunk => {
      diagnostics = (diagnostics + chunk).slice(-700);
    });
    function fail(err) {
      failure = err;
      pending?.reject(err);
    }
    child.once('error', fail);
    const exited = new Promise(resolve =>
      child.once('close', code => {
        fail(new Error('Raison 面屏窗口已退出 (' + code + ') ' + diagnostics.trim()));
        resolve();
      }),
    );
    lines.on('line', line => {
      if (line === 'dismiss') onDismiss();
      if (line === 'shown ' + revision) pending?.resolve();
    });
    return {
      get failure() {
        return failure;
      },
      async show(face) {
        if (failure) throw failure;
        revision++;
        const reusable = face.mode === 'idle' || face.mode === 'ready';
        const image = reusable ? face.mode + '.png' : 'frame-' + (revision % 2) + '.png';
        if (!cachedFaces.has(image)) {
          await writeFile(path.join(dir, image), drawFace(face).toBuffer('image/png'));
          if (reusable) cachedFaces.add(image);
        }
        const state = JSON.stringify({ revision, image, idle: face.mode === 'idle', fadeOutMs: 150, fadeInMs: 210 });
        await writeFile(path.join(dir, 'next'), state);
        let timer;
        try {
          const ack = new Promise((resolve, reject) => {
            pending = { resolve, reject };
            timer = setTimeout(() => reject(new Error('Raison 面屏未确认显示。')), 10_000);
          });
          await Promise.all([ack, rename(path.join(dir, 'next'), path.join(dir, 'state.json'))]);
        } finally {
          clearTimeout(timer);
          pending = undefined;
        }
      },
      async close() {
        child.kill();
        await exited;
        await rm(dir, { recursive: true, force: true, maxRetries: 3 });
      },
    };
  } catch (error) {
    child?.kill();
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
