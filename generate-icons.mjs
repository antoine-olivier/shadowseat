/**
 * Zero-dependency monochrome greyscale PNG icon generator for Even Hub Store QA compliance.
 * Produces PNG colorType=0 (pure 8-bit greyscale, ZERO RGB channels — color icons are rejected).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 128;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function writeGreyPng(filePath, width, height, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 0; // color type 0 = greyscale (no RGB color)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0; // filter none
    for (let x = 0; x < width; x++) {
      raw[y * (width + 1) + 1 + x] = pixels[y * width + x];
    }
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(filePath, png);
}

const outDir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

// Background icon: subtle dark vignette square
const bg = new Uint8Array(SIZE * SIZE);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const d = Math.hypot(x - SIZE / 2, y - SIZE / 2) / (SIZE * 0.72);
    bg[y * SIZE + x] = Math.round(Math.max(8, 34 - d * 24));
  }
}
writeGreyPng(path.join(outDir, 'icon-bg.png'), SIZE, SIZE, bg);

// Foreground icon: crisp carriage + sun circle + diagonal rays (pure greyscale)
const fg = new Uint8Array(SIZE * SIZE);
const setPx = (x, y, v) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi >= 0 && xi < SIZE && yi >= 0 && yi < SIZE && v > fg[yi * SIZE + xi]) {
    fg[yi * SIZE + xi] = v;
  }
};
const fillRect = (x0, y0, rw, rh, v) => {
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) setPx(x, y, v);
  }
};
const strokeRect = (x0, y0, rw, rh, t, v) => {
  fillRect(x0, y0, rw, t, v);
  fillRect(x0, y0 + rh - t, rw, t, v);
  fillRect(x0, y0, t, rh, v);
  fillRect(x0 + rw - t, y0, t, rh, v);
};
const drawLine = (x0, y0, x1, y1, t, v) => {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
  const r = Math.floor(t / 2);
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const cx = x0 + (x1 - x0) * u;
    const cy = y0 + (y1 - y0) * u;
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) setPx(cx + ox, cy + oy, v);
    }
  }
};

// Train shell
strokeRect(36, 44, 56, 46, 5, 210);
fillRect(46, 38, 36, 6, 150);
fillRect(44, 92, 10, 7, 150);
fillRect(74, 92, 10, 7, 150);
// Left seat (bright shaded choice)
fillRect(44, 68, 16, 14, 255);
// Right seat (dimmer lit outline)
strokeRect(68, 68, 16, 14, 2, 110);
// Sun top-right + rays hitting right side
for (let y = 10; y <= 38; y++) {
  for (let x = 88; x <= 116; x++) {
    if ((x - 102) ** 2 + (y - 24) ** 2 <= 10 ** 2) setPx(x, y, 255);
  }
}
drawLine(94, 34, 80, 56, 3, 240);
drawLine(100, 38, 86, 64, 3, 220);

function writeRgbaPng(filePath, width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 6; // color type 6 = RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // filter none
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(filePath, png);
}

writeGreyPng(path.join(outDir, 'icon-fg.png'), SIZE, SIZE, fg);

// Official Even Hub CLI / Portal store icon (`icon-24.png` — "Eclipse Split"):
// Exactly 24x24 RGBA PNG, every pixel either transparent (0,0,0,0) or opaque #F4F4F4,
// and every lit pixel forms complete 2x2 blocks (12x12 logical grid scaled 2x).
const grid12 = [
  '............',
  '....####....',
  '..###...##..',
  '.####....##.',
  '.####.....#.',
  '.####.....#.',
  '.####.....#.',
  '.####....##.',
  '..###...##..',
  '....####....',
  '............',
  '............',
];
const rgba24 = Buffer.alloc(24 * 24 * 4);
for (let gy = 0; gy < 12; gy++) {
  for (let gx = 0; gx < 12; gx++) {
    if (grid12[gy][gx] !== '#') continue;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const px = gx * 2 + dx;
        const py = gy * 2 + dy;
        const off = (py * 24 + px) * 4;
        rgba24[off] = 0xf4;
        rgba24[off + 1] = 0xf4;
        rgba24[off + 2] = 0xf4;
        rgba24[off + 3] = 0xff;
      }
    }
  }
}
writeRgbaPng(path.join(outDir, 'icon-24.png'), 24, 24, rgba24);
console.log('Generated icons: icon-bg.png, icon-fg.png (128x128 greyscale), icon-24.png (24x24 #F4F4F4 2x2-block)');
