import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { makeRng, noise2 } from '../utils/MathUtils.js';

/** All surface textures are painted at load time, so the game ships no image files. */
const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

function canvas(w, h, draw, { color = true, repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  if (color) t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** Noise that repeats every `p` cells, so tiles have no seams. */
export const tile = (x, y, p) => {
  const fx = x / p, fy = y / p;
  return (noise2(x, y) * (1 - fx) + noise2(x - p, y) * fx) * (1 - fy) + (noise2(x, y - p) * (1 - fx) + noise2(x - p, y - p) * fx) * fy;
};
function pixels(ctx, w, h, fn) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const c = fn(x, y, d[i], d[i + 1], d[i + 2]);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Normal map from a tiling height function. */
const normalMap = (size, strength, height) => canvas(size, size, (ctx) => {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  pixels(ctx, size, size, (x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  });
}, { color: false });

export const grainNormal = () => once('grain', () => normalMap(256, 2.2, (u, v) => tile(u * 64, v * 64, 64) * 0.7 + tile(u * 16, v * 16, 16)));
export const lumpNormal = () => once('lump', () => normalMap(256, 5, (u, v) => tile(u * 24, v * 24, 24) * 0.6 + tile(u * 8, v * 8, 8) + tile(u * 96, v * 96, 96) * 0.2));

/** Road tile: u runs across the road, v covers 12 m. */
export const roadTexture = (kind) => once(`road-${kind}`, () => canvas(512, 512, (ctx, w, h) => {
  const dirt = kind === 'dirt';
  pixels(ctx, w, h, (x, y) => {
    const u = x / w, v = y / h, grit = tile(u * 128, v * 128, 128), blotch = tile(u * 8, v * 8, 8);
    // Darker, polished wheel tracks in each lane
    const lane = Math.exp(-(((Math.abs(u - 0.5) - 0.16) / 0.04) ** 2)) + Math.exp(-(((Math.abs(u - 0.5) - 0.34) / 0.04) ** 2));
    if (dirt) {
      const rut = Math.exp(-(((Math.abs(u - 0.5) - 0.14) / 0.06) ** 2)), edge = Math.max(0, Math.abs(u - 0.5) * 2 - 0.7) / 0.3;
      const k = 0.72 + grit * 0.3 + blotch * 0.25 - rut * 0.22;
      const g = Math.min(1, edge * (0.5 + blotch));
      return [(128 * k) * (1 - g) + 82 * k * g, (96 * k) * (1 - g) + 100 * k * g, (66 * k) * (1 - g) + 46 * k * g];
    }
    const k = 58 + grit * 26 + blotch * 14 - lane * 9;
    return [k, k * 1.01, k * 1.05];
  });
  if (dirt) return;
  const rng = makeRng(5);
  ctx.strokeStyle = 'rgba(20,20,22,0.42)';
  for (let i = 0; i < 3; i++) { // sealed cracks
    ctx.lineWidth = 1 + rng();
    ctx.beginPath();
    let x = rng() * w, y = rng() * h;
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) ctx.lineTo((x += rng.range(-12, 12)), (y += rng.range(6, 26)));
    ctx.stroke();
  }
  const paint = (x, y, pw, ph, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, pw, ph);
    ctx.fillStyle = 'rgba(60,60,64,0.5)';
    for (let i = 0; i < (pw * ph) / 34; i++) ctx.fillRect(x + rng() * pw, y + rng() * ph, 1.6, 1.6);
  };
  paint(w * 0.035, 0, 6, h, '#d8d8d2');
  paint(w * 0.965 - 6, 0, 6, h, '#d8d8d2');
  paint(w / 2 - 3, 0, 6, h * 0.42, '#e0a63a');
  paint(w / 2 - 3, h * 0.66, 6, h * 0.12, '#e0a63a');
}));

/** Window grid: 8 windows across 16 m, 8 floors over 28 m. Returns base colour and light maps. */
export const facade = (style) => once(`facade-${style}`, () => {
  const rng = makeRng(40 + style), cols = 8, rows = 8, S = 256, cw = S / cols, rh = S / rows;
  const wall = ['#3c424e', '#4a4540', '#2c3440', '#55585e'][style], lights = [['#ffd9a0', '#ffc47a'], ['#ffe2b8', '#ffb765'], ['#a8d8ff', '#e8f4ff'], ['#ffd9a0', '#bfe4ff']][style];
  const wide = style === 2 ? 0.94 : style === 1 ? 0.5 : 0.72, tall = style === 2 ? 0.8 : 0.58;
  const lit = Array.from({ length: cols * rows }, () => (rng() < 0.36 ? rng.range(0.35, 1) : 0));
  const each = (ctx, fn) => { for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) fn(ctx, c * cw + (cw * (1 - wide)) / 2, r * rh + (rh * (1 - tall)) / 2, cw * wide, rh * tall, lit[r * cols + c]); };
  return {
    map: canvas(S, S, (ctx) => {
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let r = 0; r < rows; r++) ctx.fillRect(0, r * rh, S, 2);
      each(ctx, (g, x, y, w, h) => { g.fillStyle = '#10151d'; g.fillRect(x, y, w, h); });
    }),
    emissiveMap: canvas(S, S, (ctx) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, S, S);
      each(ctx, (g, x, y, w, h, on) => {
        if (!on) return;
        g.globalAlpha = on;
        g.fillStyle = rng.pick(lights);
        g.fillRect(x, y, w, h);
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(x, y + h * rng.range(0.4, 0.8), w, h); // blinds and furniture
      });
    }),
  };
});

export const SIGN_WORDS = ['HELIX', 'NOVA 9', 'KINETIC', 'ORBITAL', 'SHIFT', 'AXLE BAR', 'MERIDIAN', 'VOLT CO'];
/** Eight vertical neon signs side by side. */
export const signAtlas = () => once('signs', () => canvas(1024, 512, (ctx) => {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1024, 512);
  const hues = ['#ff8a3c', '#4fe0ea', '#ff5f6b', '#8fb8ff', '#ffc35c', '#5df0c0', '#4fe0ea', '#ff8a3c'];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SIGN_WORDS.forEach((word, i) => {
    ctx.save();
    ctx.translate(i * 128 + 64, 256);
    ctx.strokeStyle = ctx.fillStyle = hues[i];
    ctx.lineWidth = 5;
    ctx.strokeRect(-50, -244, 100, 488);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `700 ${Math.min(88, 720 / word.length)}px "Saira Condensed", sans-serif`;
    ctx.fillText(word, 0, 4);
    ctx.restore();
  });
}, { repeat: false }));

export const bannerTexture = (text) => canvas(1024, 128, (ctx) => {
  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#ff7a1f';
  ctx.fillRect(0, 118, 1024, 10);
  ctx.fillStyle = '#f2f4f6';
  ctx.font = '700 88px "Saira Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 62);
}, { repeat: false });

export const checkerTexture = () => once('checker', () => canvas(256, 32, (ctx) => {
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { ctx.fillStyle = (x + y) % 2 ? '#e8e8e4' : '#17181b'; ctx.fillRect(x * 16, y * 16, 16, 16); }
}, { repeat: false }));


/** Lit emergency exit panel for tunnel walls: a running figure, a doorway and the word. */
export const exitSign = () => once('exit', () => canvas(256, 98, (ctx) => {
  ctx.fillStyle = '#04120b';
  ctx.fillRect(0, 0, 256, 98);
  ctx.fillStyle = '#0c7a45';
  ctx.fillRect(5, 5, 246, 88);
  ctx.fillStyle = ctx.strokeStyle = '#eafff2';
  ctx.fillRect(74, 18, 30, 62);
  ctx.lineWidth = 8;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(52, 24, 6.5, 0, 7);
  ctx.fill();
  for (const line of [[[48, 36], [42, 56], [54, 66], [50, 80]], [[42, 56], [32, 66], [20, 68]], [[48, 38], [60, 46], [68, 42]], [[46, 38], [32, 42], [28, 52]]]) {
    ctx.beginPath();
    for (const [x, y] of line) ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.textBaseline = 'middle';
  ctx.font = '700 62px "Saira Condensed", sans-serif';
  ctx.fillText('EXIT', 126, 52);
}));

/** Road signs, one per row: bend arrows first, then overhead boards. */
export const BOARDS = ['right', 'left', 'APEX JUNCTION|2 km', 'SHIFT ZONE|ROBOT LANE', 'KEEP LEFT|BROKEN DECK', 'HIGH SPEED|NITRO CLEAR', 'SECTOR 7|MERIDIAN'];
export const boardAtlas = () => once('boards', () => canvas(512, 128 * BOARDS.length, (ctx) => {
  ctx.fillStyle = '#05080c';
  ctx.fillRect(0, 0, 512, 128 * BOARDS.length);
  ctx.textBaseline = 'middle';
  BOARDS.forEach((text, i) => {
    ctx.save();
    ctx.translate(0, i * 128);
    if (i < 2) {
      ctx.fillStyle = '#ff9a24';
      for (let k = 0; k < 3; k++) {
        const x = 90 + k * 150, d = i ? -1 : 1;
        ctx.beginPath();
        for (const [px, py] of [[-50, 12], [10, 12], [55, 64], [10, 116], [-50, 116], [-5, 64]]) ctx.lineTo(x + px * d + 10, py);
        ctx.fill();
      }
    } else {
      const [a, b] = text.split('|');
      ctx.fillStyle = '#0b2f3f';
      ctx.fillRect(8, 8, 496, 112);
      ctx.fillStyle = '#e9f3f6';
      ctx.font = '700 58px "Saira Condensed", sans-serif';
      ctx.fillText(a, 28, 44, 440);
      ctx.fillStyle = '#58d6ea';
      ctx.font = '700 42px "Saira Condensed", sans-serif';
      ctx.fillText(b, 28, 92, 440);
    }
    ctx.restore();
  });
}, { repeat: false }));
