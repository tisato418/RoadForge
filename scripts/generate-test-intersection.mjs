/**
 * トレース試験用の簡易俯瞰交差点 PNG を生成する。
 * 出力: test-fixtures/intersection-topdown.png
 */
import { createWriteStream } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 800;
const H = 600;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-fixtures', 'intersection-topdown.png');

function rgb(r, g, b) {
  return [r, g, b];
}

const GRASS = rgb(58, 110, 62);
const ASPHALT = rgb(72, 76, 82);
const LINE = rgb(240, 220, 80);
const CURB = rgb(180, 178, 170);

const pixels = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    pixels[i] = GRASS[0];
    pixels[i + 1] = GRASS[1];
    pixels[i + 2] = GRASS[2];
  }
}

function fillRect(x0, y0, x1, y1, color) {
  const xa = Math.max(0, Math.min(x0, x1));
  const xb = Math.min(W - 1, Math.max(x0, x1));
  const ya = Math.max(0, Math.min(y0, y1));
  const yb = Math.min(H - 1, Math.max(y0, y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const i = (y * W + x) * 3;
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
    }
  }
}

// 東西道路 (幅 80px)
fillRect(0, H / 2 - 40, W - 1, H / 2 + 40, ASPHALT);
// 南北道路 (幅 80px)
fillRect(W / 2 - 40, 0, W / 2 + 40, H - 1, ASPHALT);

// 縁石帯
fillRect(0, H / 2 - 44, W - 1, H / 2 - 40, CURB);
fillRect(0, H / 2 + 40, W - 1, H / 2 + 44, CURB);
fillRect(W / 2 - 44, 0, W / 2 - 40, H - 1, CURB);
fillRect(W / 2 + 40, 0, W / 2 + 44, H - 1, CURB);

// 中心線
fillRect(0, H / 2 - 2, W - 1, H / 2 + 2, LINE);
fillRect(W / 2 - 2, 0, W / 2 + 2, H - 1, LINE);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
  const row = y * (W * 3 + 1);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    const src = (y * W + x) * 3;
    const dst = row + 1 + x * 3;
    raw[dst] = pixels[src];
    raw[dst + 1] = pixels[src + 1];
    raw[dst + 2] = pixels[src + 2];
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;
ihdr[9] = 2;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);

mkdirSync(dirname(OUT), { recursive: true });
createWriteStream(OUT).end(png);
console.log(`Wrote ${OUT} (${png.length} bytes)`);
