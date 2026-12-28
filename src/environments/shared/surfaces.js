import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { tile } from '../../core/textures.js';
import { makeRng } from '../../utils/MathUtils.js';

const SIZE = 512;

/** Draw something at a random spot and again across the edges, so the tile still repeats. */
function scatter(ctx, rng, n, draw) {
  for (let i = 0; i < n; i++) {
    const x = rng() * SIZE, y = rng() * SIZE, a = rng() * Math.PI * 2, seed = (rng() * 1e9) | 0;
    for (const ox of [0, x < 40 ? SIZE : x > SIZE - 40 ? -SIZE : null]) for (const oy of [0, y < 40 ? SIZE : y > SIZE - 40 ? -SIZE : null]) {
      if (ox === null || oy === null) continue;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(a);
      draw(ctx, makeRng(seed), i / n);
      ctx.restore();
    }
  }
}
/** Tinted noise base. Octaves are [cells, weight]. */
function base(ctx, [r, g, b], octaves, lo = 0.6, hi = 1.3) {
  const img = ctx.createImageData(SIZE, SIZE), d = img.data, sum = octaves.reduce((a, o) => a + o[1], 0);
  for (let y = 0, i = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i += 4) {
    let n = 0;
    for (const [c, w] of octaves) n += tile((x / SIZE) * c, (y / SIZE) * c, c) * w;
    const k = lo + (hi - lo) * (n / sum);
    d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
const leaf = (ctx, l, w, fill) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(-l, 0);
  ctx.quadraticCurveTo(0, -w, l, 0);
  ctx.quadraticCurveTo(0, w, -l, 0);
  ctx.fill();
};
const crackLine = (ctx, rng, steps, step) => {
  ctx.beginPath();
  let x = 0, y = 0;
  ctx.moveTo(0, 0);
  for (let i = 0; i < steps; i++) ctx.lineTo((x += step), (y += rng.range(-step, step) * 0.6));
  ctx.stroke();
};

const PAINT = {
  litter(ctx, rng) {
    base(ctx, [62, 46, 32], [[8, 1], [40, 0.8], [128, 0.5]]);
    const tones = ['#6d4a2a', '#835c34', '#54381f', '#9a7542', '#5f5a2c', '#7a3f24', '#8c8048'];
    scatter(ctx, rng, 900, (c, r, t) => {
      const l = r.range(7, 17), w = l * r.range(0.5, 0.85);
      c.globalAlpha = 0.5;
      c.translate(1.5, 2);
      leaf(c, l, w, '#120c07');
      c.translate(-1.5, -2);
      c.globalAlpha = 0.55 + t * 0.45;
      leaf(c, l, w, r.pick(tones));
      c.strokeStyle = 'rgba(30,18,8,0.5)';
      c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(-l, 0); c.lineTo(l, 0); c.stroke();
    });
    scatter(ctx, rng, 50, (c, r) => { c.strokeStyle = '#3a2a1b'; c.lineWidth = r.range(1.2, 3); crackLine(c, r, 5, 8); });
  },
  moss(ctx, rng) {
    base(ctx, [62, 82, 34], [[6, 1], [24, 0.7], [96, 0.7]], 0.5, 1.25);
    const tones = ['#5b7a2f', '#6f8f3a', '#46622a', '#7f9a48', '#3d5626'];
    scatter(ctx, rng, 5200, (c, r) => { c.strokeStyle = r.pick(tones); c.globalAlpha = 0.65; c.lineWidth = 1.3; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(3, 1, r.range(5, 11), r.range(-3, 3)); c.stroke(); });
  },
  mud(ctx, rng) {
    base(ctx, [74, 54, 36], [[5, 1], [14, 1], [60, 0.35]], 0.55, 1.35);
    scatter(ctx, rng, 90, (c, r) => { const s = r.range(3, 13); c.globalAlpha = 0.35; c.fillStyle = '#2b1d11'; c.beginPath(); c.ellipse(0, 0, s * 1.5, s, 0, 0, 7); c.fill(); c.fillStyle = '#8a6a49'; c.globalAlpha = 0.25; c.beginPath(); c.ellipse(-2, -2, s, s * 0.6, 0, 0, 7); c.fill(); });
  },
  rock(ctx, rng) {
    base(ctx, [112, 108, 94], [[4, 1], [16, 0.8], [64, 0.6], [128, 0.4]], 0.5, 1.35);
    scatter(ctx, rng, 46, (c, r) => { c.strokeStyle = 'rgba(28,27,22,0.6)'; c.lineWidth = r.range(1, 3); crackLine(c, r, 9, 13); });
    scatter(ctx, rng, 60, (c, r) => { c.globalAlpha = 0.16; c.fillStyle = r.pick(['#a9ab86', '#60704a']); c.beginPath(); c.ellipse(0, 0, r.range(5, 26), r.range(4, 18), 0, 0, 7); c.fill(); });
  },
  dirt(ctx, rng) {
    base(ctx, [116, 84, 55], [[6, 1], [28, 0.7], [128, 0.6]], 0.62, 1.28);
    scatter(ctx, rng, 420, (c, r) => { const s = r.range(1, 5); c.fillStyle = '#3a2817'; c.globalAlpha = 0.5; c.beginPath(); c.ellipse(1, 1.4, s, s * 0.7, 0, 0, 7); c.fill(); c.fillStyle = r.pick(['#a08463', '#8a7256', '#b39a78']); c.globalAlpha = 0.9; c.beginPath(); c.ellipse(0, 0, s, s * 0.7, 0, 0, 7); c.fill(); });
  },
  concrete(ctx, rng) {
    base(ctx, [146, 144, 140], [[4, 1], [20, 0.5], [128, 0.5]], 0.75, 1.15);
    scatter(ctx, rng, 420, (c, r) => { c.fillStyle = 'rgba(50,48,46,0.55)'; c.beginPath(); c.arc(0, 0, r.range(0.5, 2), 0, 7); c.fill(); });
    scatter(ctx, rng, 9, (c, r) => { c.strokeStyle = 'rgba(60,58,55,0.5)'; c.lineWidth = 1; crackLine(c, r, 8, 12); });
  },
  brick(ctx, rng) {
    ctx.fillStyle = '#7d756b';
    ctx.fillRect(0, 0, SIZE, SIZE);
    const h = SIZE / 32, w = SIZE / 8;
    for (let r = 0; r < 32; r++) for (let c = -1; c < 8; c++) {
      const k = makeRng(r * 31 + ((c + 8) % 8) * 7)(), x = c * w + (r % 2 ? w / 2 : 0);
      ctx.fillStyle = `rgb(${118 + k * 44},${66 + k * 24},${50 + k * 18})`;
      ctx.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
    }
    scatter(ctx, rng, 1800, (c, r) => { c.fillStyle = r() < 0.5 ? 'rgba(30,18,14,0.3)' : 'rgba(220,190,170,0.16)'; c.fillRect(0, 0, r.range(1, 4), r.range(1, 3)); });
  },
  stone(ctx, rng) {
    base(ctx, [158, 148, 130], [[5, 1], [30, 0.6], [128, 0.4]], 0.78, 1.15);
    const h = SIZE / 8;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) {
      const w = SIZE / 4, x = c * w + (r % 2 ? w / 2 : 0), k = makeRng(r * 13 + c)();
      for (const ox of [0, -SIZE]) {
        ctx.fillStyle = `rgba(${k > 0.5 ? '255,244,220' : '40,34,24'},${Math.abs(k - 0.5) * 0.28})`;
        ctx.fillRect(x + ox, r * h, w, h);
        ctx.strokeStyle = 'rgba(48,42,34,0.75)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + ox, r * h, w, h);
      }
    }
    scatter(ctx, rng, 300, (c, r) => { c.fillStyle = 'rgba(60,52,40,0.35)'; c.beginPath(); c.arc(0, 0, r.range(0.5, 2.2), 0, 7); c.fill(); });
  },
  asphalt(ctx, rng) {
    base(ctx, [66, 67, 70], [[6, 0.7], [64, 0.7], [128, 1]], 0.6, 1.3);
    scatter(ctx, rng, 5000, (c, r) => { const k = 60 + r() * 90; c.fillStyle = `rgba(${k},${k},${k * 1.02},0.7)`; c.fillRect(0, 0, r.range(1, 2.6), r.range(1, 2.6)); });
  },
};

/** Several painted materials in one texture: colour in RGB, height in alpha. */
export function surfaceArray(names) {
  const data = new Uint8Array(SIZE * SIZE * 4 * names.length);
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  names.forEach((name, layer) => {
    ctx.globalAlpha = 1;
    PAINT[name](ctx, makeRng(layer + 11));
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data, o = layer * SIZE * SIZE * 4;
    let lo = 255, hi = 0;
    for (let i = 0; i < px.length; i += 4) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; lo = Math.min(lo, l); hi = Math.max(hi, l); }
    for (let i = 0; i < px.length; i += 4) {
      data[o + i] = px[i]; data[o + i + 1] = px[i + 1]; data[o + i + 2] = px[i + 2];
      data[o + i + 3] = (((px[i] + px[i + 1] + px[i + 2]) / 3 - lo) / (hi - lo)) * 255;
    }
  });
  const t = new DataArrayTexture(data, SIZE, SIZE, names.length);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}
