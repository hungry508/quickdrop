'use strict';
// App icon drawn in code and encoded as PNG / ICO, so no image files or packages are needed.

const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** True when point (u, v) in 0..1 falls on the white up/down arrows. */
function arrowCoverage(u, v) {
  const hw = 0.14;
  const up = (Math.abs(u - 0.37) <= 0.045 && v >= 0.40 && v <= 0.76) ||
    (v >= 0.22 && v <= 0.45 && Math.abs(u - 0.37) <= hw * (v - 0.22) / 0.23);
  const down = (Math.abs(u - 0.63) <= 0.045 && v >= 0.24 && v <= 0.60) ||
    (v >= 0.55 && v <= 0.78 && Math.abs(u - 0.63) <= hw * (0.78 - v) / 0.23);
  return up || down;
}

/** Square PNG: indigo-to-teal gradient with two white arrows (3x3 supersampled). */
function makePng(size) {
  const rowLen = size * 4 + 1;
  const raw = Buffer.alloc(rowLen * size);
  const S = 3;
  for (let y = 0; y < size; y++) {
    raw[y * rowLen] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          if (arrowCoverage((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / size)) hit++;
        }
      }
      const a = hit / (S * S);
      const t = (x + y) / (2 * size); // #4f46e5 -> #0ea5a4
      const br = 0x4f + (0x0e - 0x4f) * t, bg = 0x46 + (0xa5 - 0x46) * t, bb = 0xe5 + (0xa4 - 0xe5) * t;
      const o = y * rowLen + 1 + x * 4;
      raw[o] = Math.round(br + (255 - br) * a);
      raw[o + 1] = Math.round(bg + (255 - bg) * a);
      raw[o + 2] = Math.round(bb + (255 - bb) * a);
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Windows .ico containing one 256x256 PNG (used for the desktop shortcut). */
function makeIco() {
  const png = makePng(256);
  const header = Buffer.from([0, 0, 1, 0, 1, 0]);
  const entry = Buffer.alloc(16);
  entry.writeUInt16LE(1, 4);  // colour planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16
  return Buffer.concat([header, entry, png]);
}

module.exports = { crc32, makePng, makeIco };
