// Generates the raster app icons from the design in public/icon.svg, without a
// native image dependency: raw RGBA pixels, 4x supersampled, written as PNG.
// Run after changing the icon: node scripts/make-icons.mjs
import { writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";

const BRAND = [0x33, 0x66, 0x55];
const PAPER = [0xf7, 0xf3, 0xea];
const SIZE = 512;
const SS = 4;

// The mark in 512-unit coordinates: a rounded square, a cream arch and a hole.
function pixel(x, y) {
  const inSquare = roundedSquare(x, y, 0, 0, 512, 112);
  if (!inSquare) return null;
  const arch =
    (y >= 218 && y <= 402 && x >= 144 && x <= 368) || (y >= 106 && y < 218 && Math.hypot(x - 256, y - 218) <= 112);
  if (!arch) return BRAND;
  if (Math.hypot(x - 256, y - 322) <= 38) return BRAND;
  return PAPER;
}

function roundedSquare(x, y, left, top, size, radius) {
  const right = left + size;
  const bottom = top + size;
  if (x < left || x > right || y < top || y > bottom) return false;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  return Math.hypot(x - cx, y - cy) <= radius;
}

function render(size) {
  const scale = 512 / size;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const colour = pixel((x + (sx + 0.5) / SS) * scale, (y + (sy + 0.5) / SS) * scale);
          if (!colour) continue;
          r += colour[0];
          g += colour[1];
          b += colour[2];
          a += 255;
        }
      }
      const covered = a / 255;
      const index = (y * size + x) * 4;
      out[index] = covered ? Math.round(r / covered) : 0;
      out[index + 1] = covered ? Math.round(g / covered) : 0;
      out[index + 2] = covered ? Math.round(b / covered) : 0;
      out[index + 3] = Math.round(a / (SS * SS));
    }
  }
  return encodePng(size, size, out);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

await writeFile(new URL("../public/icon-512.png", import.meta.url), render(SIZE));
await writeFile(new URL("../public/icon-192.png", import.meta.url), render(192));
await writeFile(new URL("../public/apple-touch-icon.png", import.meta.url), render(180));
console.log("Wrote public/icon-512.png, public/icon-192.png and public/apple-touch-icon.png.");
