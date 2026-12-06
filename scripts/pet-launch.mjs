import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const checkout = path.resolve(import.meta.dirname, '..');
export const petDirectory = path.join(checkout, 'data', 'desktop-pet');
export const enabledFile = path.join(petDirectory, 'enabled');

// In Docker mode the face still runs in the user's desktop session.
export function launchDesktopPet() {
  if (!existsSync(enabledFile)) return;
  const child = spawn(process.execPath, [path.join(import.meta.dirname, 'pet.mjs'), 'watch'], {
    detached: true, windowsHide: true, stdio: 'ignore',
  });
  child.on('error', () => {});
  child.unref();
}
