// Rebuild the OpenPets library skin and the README preview from the desktop face.
import { createCanvas } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { drawFace } from './pet-face.mjs';

const idle = drawFace({ mode: 'idle' });
const blink = drawFace({ mode: 'blink' });
const atlas = createCanvas(8 * 192, 9 * 208);
const ctx = atlas.getContext('2d');
for (let row = 0; row < 9; row++) {
  for (let column = 0; column < 8; column++) {
    ctx.drawImage(column === 5 ? blink : idle, column * 192, row * 208 + 58, 192, 121);
  }
}
await writeFile(
  new URL('../Assets/ontoraison-pet/spritesheet.webp', import.meta.url),
  await atlas.encode('webp', 95),
);
await writeFile(new URL('../Assets/raison-preview.png', import.meta.url), idle.toBuffer('image/png'));
