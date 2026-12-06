/**
 * 纯 Node 图标生成器（无第三方依赖）
 * 设计：深绿底 + 铜金硬币 + ¥ 符号（德育币）
 * 用法：node tools/gen-icons.mjs
 * 产出：favicon.ico、favicon-16/32/48.png、apple-touch-icon.png、icon-192/512.png
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const OUT = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/* ---------------- PNG 编码 ---------------- */
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, c]);
}
function png(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------------- 绘制（3 倍超采样抗锯齿） ---------------- */
const SS = 3;
function mix(a, b, t) { return a + (b - a) * t; }

function draw(size) {
  const N = size * SS;
  const buf = new Float32Array(N * N * 4); // r,g,b,a 0..1
  const c = N / 2;
  const set = (x, y, col, alpha) => {
    if (x < 0 || y < 0 || x >= N || y >= N || alpha <= 0) return;
    const i = (y * N + x) * 4;
    const a = Math.min(1, alpha);
    buf[i] = mix(buf[i], col[0] / 255, a);
    buf[i + 1] = mix(buf[i + 1], col[1] / 255, a);
    buf[i + 2] = mix(buf[i + 2], col[2] / 255, a);
    buf[i + 3] = Math.min(1, buf[i + 3] + a);
  };

  // 深绿圆形底
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const edge = N * 0.5;
      if (d <= edge - SS) set(x, y, [13, 74, 65], 1);
      else if (d < edge) set(x, y, [13, 74, 65], edge - d);
    }
  }
  // 金色硬币（带竖向渐变）
  const rCoin = N * 0.355;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d > rCoin + 1.2) continue;
      const t = Math.min(1, Math.max(0, (y / N - 0.12) / 0.72));
      const col = [Math.round(mix(246, 178, t)), Math.round(mix(216, 124, t)), Math.round(mix(150, 24, t))];
      if (d <= rCoin - 0.8) set(x, y, col, 1);
      else set(x, y, col, Math.max(0, rCoin + 0.6 - d));
    }
  }
  // 内圈装饰环
  const rRing = N * 0.283;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.abs(Math.hypot(x + 0.5 - c, y + 0.5 - c) - rRing);
      if (d < N * 0.008) set(x, y, [122, 84, 18], Math.min(1, (N * 0.008 - d) / 1.2) * 0.45);
    }
  }
  // ¥ 符号
  const ink = [74, 50, 8];
  const thick = N * 0.026;
  const line = (x1, y1, x2, y2) => {
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
    for (let s = 0; s <= steps; s++) {
      const px = mix(x1, x2, s / steps), py = mix(y1, y2, s / steps);
      for (let oy = -Math.ceil(thick); oy <= thick; oy++) {
        for (let ox = -Math.ceil(thick); ox <= thick; ox++) {
          const d = Math.hypot(ox, oy);
          if (d <= thick) set(Math.round(px + ox), Math.round(py + oy), ink, Math.min(1, thick - d + 0.6));
        }
      }
    }
  };
  const topY = c - N * 0.115, midY = c + N * 0.015, botY = c + N * 0.175;
  const armX = N * 0.125;
  line(c - armX, topY, c, midY);
  line(c + armX, topY, c, midY);
  line(c, midY, c, botY);
  line(c - N * 0.085, midY + N * 0.028, c + N * 0.085, midY + N * 0.028);
  line(c - N * 0.085, midY + N * 0.088, c + N * 0.085, midY + N * 0.088);

  // 下采样
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * N + (x * SS + sx)) * 4;
          r += buf[i]; g += buf[i + 1]; b += buf[i + 2]; a += buf[i + 3];
        }
      }
      const n = SS * SS;
      const o = (y * size + x) * 4;
      out[o] = Math.round((r / n) * 255);
      out[o + 1] = Math.round((g / n) * 255);
      out[o + 2] = Math.round((b / n) * 255);
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  return out;
}

/* ---------------- ICO（内嵌 PNG） ---------------- */
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dirs = entries.map((e) => {
    const d = Buffer.alloc(16);
    d[0] = e.size >= 256 ? 0 : e.size;
    d[1] = e.size >= 256 ? 0 : e.size;
    d[2] = 0; d[3] = 0;
    d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
    d.writeUInt32LE(e.data.length, 8);
    d.writeUInt32LE(offset, 12);
    offset += e.data.length;
    return d;
  });
  return Buffer.concat([header, ...dirs, ...entries.map((e) => e.data)]);
}

const files = [];
const targets = [16, 32, 48, 180, 192, 512];
const rendered = {};
for (const size of targets) {
  rendered[size] = png(size, draw(size));
  files.push(`icon-${size}.png ${rendered[size].length} bytes`);
}
writeFileSync(OUT + "favicon-16.png", rendered[16]);
writeFileSync(OUT + "favicon-32.png", rendered[32]);
writeFileSync(OUT + "favicon-48.png", rendered[48]);
writeFileSync(OUT + "apple-touch-icon.png", rendered[180]);
writeFileSync(OUT + "icon-192.png", rendered[192]);
writeFileSync(OUT + "icon-512.png", rendered[512]);
writeFileSync(OUT + "favicon.ico", ico([16, 32, 48].map((s) => ({ size: s, data: rendered[s] }))));

console.log("生成完成：\n" + files.join("\n"));
