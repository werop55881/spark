// Renders Spark's app icon procedurally: amber sparkle on a dark rounded square.
// Zero dependencies - raw RGBA pixels encoded to PNG with node:zlib.
// Writes build/icon.png (512) plus the PWA icons in renderer/.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// ---- color helpers ----
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG = hex('#0e1116');
const BG_CENTER = hex('#1b2333');
const STAR_EDGE = hex('#f5b942');
const STAR_CORE = hex('#ffd977');

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// ---- shape helpers (normalized coords in [-1, 1]) ----
// Rounded-square background: superellipse.
function bgField(x, y) {
  return Math.pow(Math.abs(x), 6) + Math.pow(Math.abs(y), 6);
}

// Four-point sparkle: generalized astroid |x|^p + |y|^p = r^p with p < 1.
const P = 0.55;
const R = 0.66;
function starField(x, y) {
  return (Math.pow(Math.abs(x), P) + Math.pow(Math.abs(y), P)) / Math.pow(R, P);
}

function shade(nx, ny) {
  // Background with a soft radial gradient.
  const bgT = smoothstep(1.2, 0.1, Math.hypot(nx, ny));
  let rgb = mix(BG, BG_CENTER, bgT * 0.8);

  // Glow around the star.
  const s = starField(nx, ny);
  const glow = smoothstep(2.6, 0.9, s) * 0.22;
  rgb = mix(rgb, STAR_EDGE, glow);

  // Star body with core-to-edge gradient.
  const core = smoothstep(0.75, 0.0, s);
  const star = mix(STAR_EDGE, STAR_CORE, core);
  const starA = smoothstep(1.0, 0.92, s);
  rgb = mix(rgb, star, starA);

  // Small companion sparkle, upper-right.
  const cx = nx - 0.52;
  const cy = ny + 0.52;
  const s2 = starField(cx / 0.34, cy / 0.34);
  rgb = mix(rgb, STAR_CORE, smoothstep(1.0, 0.85, s2) * 0.9);

  return rgb;
}

// ---- PNG encode ----
const crcTable = (() => {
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
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makePng(size) {
  const SS = 2; // supersampling for anti-aliasing
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / SS) / size) * 2 - 1;
          const inside = smoothstep(1.02, 0.98, bgField(x, y));
          const [cr, cg, cb] = shade(x, y);
          r += cr * inside;
          g += cg * inside;
          b += cb * inside;
          a += inside;
        }
      }
      const n = SS * SS;
      const o = (py * size + px) * 4;
      pixels[o] = Math.round(r / n);
      pixels[o + 1] = Math.round(g / n);
      pixels[o + 2] = Math.round(b / n);
      pixels[o + 3] = Math.round((a / n) * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outputs = [
  [512, path.join(__dirname, '..', 'build', 'icon.png')],
  [512, path.join(__dirname, '..', 'renderer', 'icon-512.png')],
  [192, path.join(__dirname, '..', 'renderer', 'icon-192.png')]
];

for (const [size, out] of outputs) {
  const png = makePng(size);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
  console.log(`Wrote ${out} (${size}px, ${png.length} bytes)`);
}
