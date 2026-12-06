import { createCanvas } from '@napi-rs/canvas';

const width = 216;
const height = 136;
const ink = '#a4f2ed';
const fonts = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

// Draw at logical desktop size; the native windows and the OpenPets skin use
// the same artwork. Render user-visible labels as text, never as markup.
export function drawFace(face, scale = 2) {
  const canvas = createCanvas(width * scale, height * scale);
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  // A blank patch of the same glass masks the old and new readouts during a
  // transition. The transparent shell edges and shadow are painted only once.
  if (face.mode === 'glass') {
    c.beginPath();
    c.roundRect(19, 17, 178, 71, 22);
    c.clip();
  }
  function pill(x, y, w, h, radius, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    c.fill();
  }
  function oval(x, y, rx, ry, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    c.fill();
  }
  function label(value, x, y, size, color, space, weight = 500) {
    c.font = weight + ' ' + size + 'px ' + fonts;
    // Preserve readable letterforms on long labels and break on graphemes.
    let shown = value;
    if (c.measureText(shown).width > space) {
      shown = '';
      for (const { segment } of new Intl.Segmenter().segment(value)) {
        if (c.measureText(shown + segment + '…').width > space) break;
        shown += segment;
      }
      shown += '…';
    }
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(shown, x, y);
  }
  const metal = c.createLinearGradient(60, 1, 100, 117);
  for (const [at, color] of [
    [0, '#ffffff'],
    [0.22, '#d8e1e2'],
    [0.64, '#a6b7ba'],
    [0.88, '#8e9fa6'],
    [1, '#d6dbdc'],
  ]) {
    metal.addColorStop(at, color);
  }
  const glass = c.createRadialGradient(72, -26, 0, 90, 20, 108);
  glass.addColorStop(0, '#546e78');
  glass.addColorStop(0.48, '#192a30');
  glass.addColorStop(1, '#0c161e');
  oval(108, 129, 48, 3, '#40545c20');
  pill(1, 46, 214, 29, 12, '#576971');
  // Slightly flattened crown and chin leave space for a wide display.
  function shell(x, y, w, h, fill) {
    c.save();
    c.translate(x, y);
    c.scale(w / 200, h / 112);
    c.beginPath();
    c.moveTo(100, 0);
    c.bezierCurveTo(160, 0, 200, 9, 200, 56);
    c.bezierCurveTo(200, 101, 165, 112, 100, 112);
    c.bezierCurveTo(35, 112, 0, 101, 0, 56);
    c.bezierCurveTo(0, 9, 40, 0, 100, 0);
    c.fillStyle = fill;
    c.fill();
    c.restore();
  }
  shell(6, 4, 204, 114, '#70838c');
  shell(6, 2, 204, 113, metal);
  shell(13, 9, 190, 96, '#465760');
  shell(15, 11, 186, 92, glass);
  label('R A I S O N', 108, 110, 7, '#41515a', 60, 600);
  if (face.mode === 'offline') {
    pill(97, 22, 8, 3, 1.5, '#d4b690');
    pill(111, 22, 8, 3, 1.5, '#d4b690');
  } else {
    pill(99, 22, 18, 3, 1.5, ink);
  }
  if (face.mode === 'glass') return canvas;
  if (face.mode === 'idle' || face.mode === 'blink') {
    const eyeHeight = face.mode === 'blink' ? 3 : 22;
    for (const x of [81, 123]) pill(x, 57 - eyeHeight / 2, 12, eyeHeight, Math.min(6, eyeHeight / 2), ink);
  } else if (face.mode === 'access') {
    const { event, history } = face;
    if (history.length) label(history.join('   ·   '), 108, 40, 11, '#acbfc3', 145);
    const y = history.length ? 66 : 58;
    if (event.from && event.to) {
      // Long names get the full width on two lines instead of three tiny columns.
      c.font = '500 14px ' + fonts;
      const left = c.measureText(event.from).width;
      const right = c.measureText(event.to).width;
      c.font = '500 11px ' + fonts;
      const edge = Math.max(19, c.measureText(event.label).width + 5);
      const total = left + edge + right + 12;
      if (total <= 168) {
        const x = 108 - total / 2;
        label(event.from, x + left / 2, y, 14, '#c2cfd1', left + 1);
        label(event.label, x + left + 6 + edge / 2, y - 3, 11, '#afc4c8', edge);
        c.strokeStyle = '#91a8ae';
        const end = x + left + 6 + edge;
        c.beginPath();
        c.moveTo(end - edge, y + 6);
        c.lineTo(end, y + 6);
        c.lineTo(end - 4, y + 3);
        c.stroke();
        label(event.to, end + 6 + right / 2, y, 14, ink, right + 1);
      } else {
        label(event.from, 63, y + 6, 14, '#c2cfd1', 72);
        label('→', 108, y + 6, 13, '#afc4c8', 18);
        label(event.to, 152, y + 6, 14, ink, 72);
        label(event.label, 108, y - 11, 11, '#c2cfd1', 144);
      }
    } else {
      label(event.label, 108, y, 18, ink, 161);
    }
  } else {
    const messages = { ready: '同步器就绪', synced: '认知已同步', offline: '已断开连接' };
    label(messages[face.mode], 108, 57, 17, face.mode === 'offline' ? '#d4b690' : ink, 165);
  }
  return canvas;
}
