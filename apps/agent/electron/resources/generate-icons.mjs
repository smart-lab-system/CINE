#!/usr/bin/env node
/**
 * Rasterizes the clipboard-check mark (icon.svg, Lucide clipboard-check)
 * onto the app indigo (#26317A) for the window icon and the tray icon.
 *
 * Zero dependencies: stroke distance in the 24x24 viewBox, then a PNG.
 * Re-run with `node electron/resources/generate-icons.mjs`.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PRIMARY_RGB = [0x26, 0x31, 0x7a];
const MARK_RGB = [0xff, 0xff, 0xff];
/** Half of the SVG stroke-width (2) in viewBox units. */
const STROKE_HALF = 1;

function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function rgbPng(size, pixels) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(size, 0);
  ihdrData.writeUInt32BE(size, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;
  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixels[y * size + x];
      const px = rowStart + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdrData),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function distToPolyline(px, py, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distToSegment(px, py, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

/** Quarter-circle samples. Angles use y-down (SVG) coordinates. */
function arc(cx, cy, r, a0, a1, steps = 8) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function chain(parts) {
  const out = [];
  for (const part of parts) {
    for (const p of part) {
      const prev = out[out.length - 1];
      if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
      out.push(p);
    }
  }
  return out;
}

const line = (x1, y1, x2, y2) => [[x1, y1], [x2, y2]];

/** Clip on the clipboard: rounded rect 8,2 8x4 rx 1. */
const CLIP = chain([
  line(9, 2, 15, 2),
  arc(15, 3, 1, -Math.PI / 2, 0),
  line(16, 3, 16, 5),
  arc(15, 5, 1, 0, Math.PI / 2),
  line(15, 6, 9, 6),
  arc(9, 5, 1, Math.PI / 2, Math.PI),
  line(8, 5, 8, 3),
  arc(9, 3, 1, Math.PI, (3 * Math.PI) / 2),
]);

/** Clipboard body. Open along the top between x=8 and x=16. */
const BODY = chain([
  line(16, 4, 18, 4),
  arc(18, 6, 2, -Math.PI / 2, 0),
  line(20, 6, 20, 20),
  arc(18, 20, 2, 0, Math.PI / 2),
  line(18, 22, 6, 22),
  arc(6, 20, 2, Math.PI / 2, Math.PI),
  line(4, 20, 4, 6),
  arc(6, 6, 2, Math.PI, (3 * Math.PI) / 2),
  line(6, 4, 8, 4),
]);

const CHECK = chain([line(9, 14, 11, 16), line(11, 16, 15, 12)]);
const STROKES = [CLIP, BODY, CHECK];

function coverage(vx, vy) {
  let best = Infinity;
  for (const stroke of STROKES) {
    const d = distToPolyline(vx, vy, stroke);
    if (d < best) best = d;
  }
  const aa = 0.35;
  const edge = STROKE_HALF;
  if (best <= edge - aa) return 1;
  if (best >= edge + aa) return 0;
  return (edge + aa - best) / (2 * aa);
}

function render(size) {
  const samples = size >= 64 ? 2 : 3;
  const pixels = new Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const vx = ((x + (sx + 0.5) / samples) / size) * 24;
          const vy = ((y + (sy + 0.5) / samples) / size) * 24;
          acc += coverage(vx, vy);
        }
      }
      const c = acc / (samples * samples);
      pixels[y * size + x] = [
        Math.round(PRIMARY_RGB[0] + (MARK_RGB[0] - PRIMARY_RGB[0]) * c),
        Math.round(PRIMARY_RGB[1] + (MARK_RGB[1] - PRIMARY_RGB[1]) * c),
        Math.round(PRIMARY_RGB[2] + (MARK_RGB[2] - PRIMARY_RGB[2]) * c),
      ];
    }
  }
  return rgbPng(size, pixels);
}

writeFileSync(join(__dirname, 'icon.png'), render(256));
writeFileSync(join(__dirname, 'tray-icon.png'), render(32));
console.log('Wrote icon.png (256) and tray-icon.png (32) from clipboard-check.');
