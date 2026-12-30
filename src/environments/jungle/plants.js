import {
  BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshLambertMaterial,
  MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector3,
} from 'three';
import { clamp, makeRng } from '../../utils/MathUtils.js';
import { patch, wind, WORLD_NORMAL, WORLD_POS } from '../shared/shading.js';

// --- leaf artwork: one sheet, 3 x 3 cells -------------------------------------
const CELL = 340, COLS = 3, ROWS = 3;
const SHEET = { broad: [0, 0], fine: [1, 0], palm: [2, 0], fern: [0, 1], grass: [1, 1], herb: [2, 1], needle: [0, 2], spray: [1, 2], birch: [2, 2] };

function blade(ctx, x, y, a, l, w, c0, c1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const g = ctx.createLinearGradient(0, 0, l, 0);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(l * 0.25, -w, l * 0.7, -w * 0.8, l, 0);
  ctx.bezierCurveTo(l * 0.7, w * 0.8, l * 0.25, w, 0, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,210,120,0.35)';
  ctx.lineWidth = Math.max(0.8, w * 0.08);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(l * 0.92, 0); ctx.stroke();
  ctx.restore();
}
const GREENS = [['#2f4d1c', '#557a2c'], ['#38591f', '#6a8c35'], ['#27431a', '#486b28'], ['#41622a', '#7a9a42']];
const DRAW = {
  // Leaves on twigs, dense in the middle with gaps at the rim
  broad: (c, r) => cluster(c, r, 9, 74, 0.27, 62),
  fine: (c, r) => cluster(c, r, 13, 38, 0.3, 150),
  palm(c) { frond(c, 25, 150, 9, 0.62); },
  fern(c) { frond(c, 30, 96, 8, 0.25); },
  grass(c, r) {
    for (let i = 0; i < 46; i++) blade(c, 170 + r.range(-105, 105), 338, -Math.PI / 2 + r.range(-0.55, 0.55), r.range(110, 310), r.range(4, 8), '#31471d', r.pick(['#7b9340', '#5f7d33', '#99a255']));
  },
  // A pine bough seen from above: side twigs, each lined with needles
  needle(c, r) {
    const comb = (x, y, a, l, w) => {
      const dx = Math.cos(a), dy = Math.sin(a);
      c.strokeStyle = '#4b3826'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * l, y + dy * l); c.stroke();
      for (let d = 2; d < l; d += 2.1) for (const k of [1, -1]) {
        const b = a + k * r.range(0.5, 0.95), n = w * r.range(0.7, 1.1) * (1 - 0.4 * (d / l));
        c.strokeStyle = r.pick(['#24401f', '#2f5127', '#3c6230', '#4d7539']); c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(x + dx * d, y + dy * d); c.lineTo(x + dx * d + Math.cos(b) * n, y + dy * d + Math.sin(b) * n); c.stroke();
      }
    };
    for (let i = 0; i < 12; i++) { const t = i / 11, y = 322 - t * 262, l = 146 * (1 - t) ** 0.7 + 20; for (const k of [1, -1]) comb(170, y, -Math.PI / 2 + k * (1.05 - t * 0.35), l, 19); }
    comb(170, 334, -Math.PI / 2, 322, 20);
  },
  // Twigs carrying separate small leaves, with sky showing between them
  spray: (c, r) => twigs(c, r, 30, 16, 0.42, GREENS),
  birch: (c, r) => twigs(c, r, 32, 13, 0.5, [['#7a7a22', '#c2a531'], ['#8f7a1e', '#d9b03a'], ['#6d7a26', '#a9a83a'], ['#9a6a1c', '#cf8d2e']]),
  herb(c, r) {
    for (let i = 0; i < 17; i++) { const a = -Math.PI / 2 + ((i / 16) - 0.5) * 2.5; blade(c, 170, 334, a, r.range(170, 290) * (1 - Math.abs(i / 16 - 0.5) * 0.45), r.range(26, 40), ...r.pick(GREENS)); }
  },
};
function cluster(c, r, twigs, l, w, n) {
  c.strokeStyle = '#4a3a22';
  c.lineWidth = 3;
  for (let i = 0; i < twigs; i++) { const a = (i / twigs) * 6.28; c.beginPath(); c.moveTo(170, 170); c.lineTo(170 + Math.cos(a) * 118, 170 + Math.sin(a) * 118); c.stroke(); }
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * (158 - l * 0.8);
    blade(c, 170 + Math.cos(a) * d, 170 + Math.sin(a) * d, a + r.range(-0.9, 0.9), l * r.range(0.7, 1.05), l * w, ...r.pick(GREENS));
  }
}
function twigs(c, r, n, l, w, tones) {
  for (let i = 0; i < n; i++) {
    const from = r() * 6.283, out = r.range(0, 62);
    let a = from + r.range(-1.1, 1.1), x = 170 + Math.cos(from) * out, y = 170 + Math.sin(from) * out;
    const reach = r.range(60, 92), steps = 9;
    for (let k = 0; k < steps; k++) {
      const nx = x + Math.cos(a) * (reach / steps), ny = y + Math.sin(a) * (reach / steps);
      c.strokeStyle = '#4a3a26'; c.lineWidth = 3.2 * (1 - k / steps) + 0.8;
      c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
      x = nx; y = ny; a += r.range(-0.22, 0.22);
      for (const s of [1, -1]) blade(c, x, y, a + s * r.range(0.5, 1.25), l * r.range(0.75, 1.2), l * w, ...r.pick(tones));
    }
    blade(c, x, y, a, l, l * w, ...r.pick(tones));
  }
}
function frond(c, pairs, reach, w, sweep) {
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1), y = 330 - t * 300, l = reach * Math.sin(Math.PI * (0.16 + t * 0.8)) ** 0.7;
    for (const k of [1, -1]) blade(c, 170, y, -Math.PI / 2 + k * (Math.PI / 2 - sweep), l, w, ...GREENS[(i + (k > 0)) % 4]);
  }
  c.strokeStyle = '#8a8a48';
  c.lineWidth = 5;
  c.beginPath(); c.moveTo(170, 338); c.lineTo(170, 28); c.stroke();
}
let sheet;
/** Leaf sheet with colour bled into the clear areas, so small mip levels have no dark rims. */
function leafSheet() {
  if (sheet) return sheet;
  const el = document.createElement('canvas'), w = (el.width = CELL * COLS), h = (el.height = CELL * ROWS), ctx = el.getContext('2d', { willReadFrequently: true });
  for (const [name, [x, y]] of Object.entries(SHEET)) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x * CELL + 3, y * CELL + 3, CELL - 6, CELL - 6); ctx.clip();
    ctx.translate(x * CELL, y * CELL);
    DRAW[name](ctx, makeRng(5));
    ctx.restore();
  }
  const src = ctx.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, a = src[i + 3] / 255;
    out[o] = src[i] * a + 74 * (1 - a); out[o + 1] = src[i + 1] * a + 104 * (1 - a); out[o + 2] = src[i + 2] * a + 42 * (1 - a); out[o + 3] = src[i + 3];
  }
  sheet = new DataTexture(out, w, h);
  Object.assign(sheet, { colorSpace: SRGBColorSpace, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return sheet;
}
const cellUv = (name, u, v) => { const [x, y] = SHEET[name]; return [(x + 0.012 + u * 0.976) / COLS, (ROWS - 1 - y + 0.012 + v * 0.976) / ROWS]; };

let barkMap;
/** Vertical ridges with cross cracks; height in alpha. */
function bark() {
  if (barkMap) return barkMap;
  const S = 256, d = new Uint8Array(S * S * 4), r = makeRng(3), ridges = Array.from({ length: 13 }, () => [r() * S, r.range(5, 11), r.range(1, 3) | 0, r() * 6]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0.2;
    for (const [cx, w, f, ph] of ridges) {
      let dx = Math.abs(x - cx - Math.sin((y / S) * 6.283 * f + ph) * 9);
      dx = Math.min(dx, Math.abs(S - dx));
      h = Math.max(h, 1 - (dx / w) ** 2 * 0.8);
    }
    h *= 0.92 + 0.08 * Math.sin((y / S) * 6.283 * 9 + Math.sin(x * 0.12) * 2.4);
    h = clamp(h * (0.85 + r() * 0.2), 0, 1);
    d.set([48 + h * 82, 38 + h * 66, 28 + h * 48, h * 255], (y * S + x) * 4);
  }
  barkMap = new DataTexture(d, S, S);
  Object.assign(barkMap, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return barkMap;
}

// --- geometry -------------------------------------------------------------------
class Mesh3 {
  pos = []; nor = []; uv = []; col = []; sway = []; idx = [];
  vert(p, n, uv, shade, bend, flutter) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(...uv); this.col.push(shade, shade, shade); this.sway.push(bend, flutter);
    return this.pos.length / 3 - 1;
  }
  /** Tapered limb along a list of points. */
  limb(points, radii, sides, bendAt) {
    let first = 0, len = 0;
    const dir = new Vector3(), a = new Vector3(), b = new Vector3(), n = new Vector3(), p = new Vector3();
    points.forEach((c, i) => {
      dir.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]).normalize();
      a.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      b.crossVectors(dir, a);
      if (i) len += c.distanceTo(points[i - 1]);
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        n.copy(a).multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        p.copy(c).addScaledVector(n, radii[i]);
        const id = this.vert(p, n, [(k / sides) * Math.max(1, Math.round(radii[0] * 2.6)), len / 3.4], 0.75 + 0.25 * clamp(c.y / 2, 0, 1), bendAt(c.y), 0);
        if (i === 0 && k === 0) first = id;
      }
    });
    for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < sides; k++) {
      const o = first + i * (sides + 1) + k;
      this.idx.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1);
    }
  }
  /** Flat sheet of leaves. Its normals point away from `heart`, so a crown shades as one soft mass. */
  card(cell, c, u, v, heart, shade, bend, flutter, v0 = -1) {
    const ids = [[-1, v0], [1, v0], [1, 1], [-1, 1]].map(([s, t]) => {
      const p = new Vector3().copy(c).addScaledVector(u, s).addScaledVector(v, t);
      const n = new Vector3().subVectors(p, heart).normalize();
      n.y += 0.35;
      return this.vert(p, n.normalize(), cellUv(cell, (s + 1) / 2, t > 0 ? 1 : 0), shade, bend, flutter);
    });
    this.idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  /** Arched frond: a strip with a raised spine. */
  frond(cell, from, yaw, length, width, rise, droop, steps, bend) {
    const side = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), rows = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, c = new Vector3().copy(from).addScaledVector(fwd, t * length * (1 - 0.18 * t * droop));
      c.y += (rise * t - droop * t * t) * length;
      const n = new Vector3(0, 1, 0).addScaledVector(fwd, 0.5 * t).normalize();
      rows.push([-1, 0, 1].map((k) => {
        const p = new Vector3().copy(c).addScaledVector(side, k * width);
        p.y -= Math.abs(k) * width * 0.35;
        return this.vert(p, n, cellUv(cell, (k + 1) / 2, t), 0.6 + 0.4 * t, bend, t * t * 0.09);
      }));
    }
    for (let i = 0; i < steps; i++) for (let k = 0; k < 2; k++) {
      const [a, b, c, d] = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]];
      this.idx.push(a, b, c, a, c, d);
    }
  }
  geometry() {
    if (!this.idx.length) return null;
    const g = new BufferGeometry();
    for (const [k, v, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3], ['sway', this.sway, 2]]) g.setAttribute(k, new Float32BufferAttribute(v, n));
    g.setIndex(this.idx);
    return g;
  }
}
const V = (x, y, z) => new Vector3(x, y, z);

/** A tree with a crown: trunk, forked branches, leaf cards on the branch ends, roots and lianas. */
function tree(o, detail) {
  const r = makeRng(o.seed), wood = new Mesh3(), leaves = new Mesh3();
  const { height: H, radius: R, crown: C, squash, lean = 0.4 } = o, cy = H - C * squash * 0.55;
  const bend = (y) => 0.5 * clamp(y / H, 0, 1.2) ** 2, heart = V(lean, cy, 0);
  const sides = [9, 5, 3][detail];
  const spine = (t) => V(lean * t * t + Math.sin(t * 5 + o.seed) * R * 0.5 * t, H * 0.94 * t - 0.4, Math.cos(t * 4) * R * 0.5 * t);
  const steps = [7, 3, 1][detail];
  const flare = (t) => 1 + 0.9 * Math.max(0, 1 - t * 9);
  wood.limb(Array.from({ length: steps + 1 }, (_, i) => spine(i / steps)), Array.from({ length: steps + 1 }, (_, i) => R * (1 - 0.72 * (i / steps)) * flare(i / steps)), sides, bend);
  if (o.roots && detail < 2) for (let i = 0; i < o.roots; i++) { // roots that stand clear of the soil
    const a = (i / o.roots) * 6.28 + r.range(-0.3, 0.3), l = r.range(2.6, 4.4) * R, d = V(Math.cos(a), 0, Math.sin(a)), s = V(-d.z, 0, d.x), w = r.range(-0.5, 0.5);
    const at = (k, y, j) => V(0, y, 0).addScaledVector(d, l * k).addScaledVector(s, j * w * l * 0.4);
    wood.limb([at(0.1, R * 2.4, 0), at(0.36, R * 1.1, 0.2), at(0.66, R * 0.36, 0.6), at(1, -0.15, 1), at(1.25, -0.6, 1.3)], [R * 0.42, R * 0.4, R * 0.3, R * 0.2, 0.03], detail ? 4 : 6, () => 0);
  }
  const tips = [];
  for (let i = 0; i < o.branches; i++) {
    const t = 0.52 + 0.42 * ((i + r() * 0.6) / o.branches), a = i * 2.4 + r.range(-0.3, 0.3), from = spine(t);
    const reach = C * r.range(0.62, 0.9) * (1 - Math.max(0, t - 0.7) * 1.2), end = V(heart.x + Math.cos(a) * reach, cy + r.range(-0.35, 0.5) * C * squash, Math.sin(a) * reach);
    const mid = from.clone().lerp(end, 0.5);
    mid.y -= reach * 0.08;
    if (detail < 2) wood.limb([from, mid, end], [R * 0.34, R * 0.2, R * 0.06], detail ? 3 : 5, bend);
    tips.push(end, mid.clone().lerp(end, 0.6));
    if (!detail) for (const k of [1, -1]) { // forks
      const f = V(heart.x + Math.cos(a + k * 0.5) * reach * 0.8, end.y + r.range(0.1, 0.6) * C * squash, Math.sin(a + k * 0.5) * reach * 0.8);
      wood.limb([mid, f], [R * 0.13, R * 0.04], 4, bend);
      tips.push(f);
    }
  }
  const n = o.cards[detail], size = C * [0.3, 0.46, 0.72][detail] * (o.leafSize ?? 1);
  for (let i = 0; i < n; i++) {
    const p = V(0, 0, 0);
    if (i < tips.length && detail < 2) { // kept inside the crown, so that no tuft stands clear of it
      p.copy(tips[i]).sub(heart);
      p.multiplyScalar(Math.min(1, 0.86 / Math.hypot(p.x / C, p.y / (C * squash), p.z / C))).add(heart);
    }
    else { // the rest fill the outside of the crown evenly
      const y = 1 - ((i + 0.5) / n) * 1.55, a = i * 2.39996, k = Math.sqrt(Math.max(0, 1 - y * y)), d = r.range(0.62, 0.95) * (detail === 2 ? 0.75 : 1);
      p.set(heart.x + Math.cos(a) * k * C * d, cy + y * C * squash * d, Math.sin(a) * k * C * d);
    }
    const out = p.clone().sub(heart), depth = clamp(Math.hypot(out.x, out.y / squash, out.z) / C, 0, 1), up = clamp(out.y / (C * squash) * 0.5 + 0.5, 0, 1);
    const f = out.normalize().add(V(r.range(-0.7, 0.7), r.range(-0.2, 0.9), r.range(-0.7, 0.7))).normalize();
    const u = V(f.z, r.range(-0.3, 0.3), -f.x).normalize(), w = new Vector3().crossVectors(f, u).normalize(), s = size * r.range(0.8, 1.2);
    leaves.card(o.leaf ?? 'broad', p, u.multiplyScalar(s), w.multiplyScalar(s), heart, 0.32 + 0.38 * depth + 0.36 * up, bend(p.y), detail ? 0 : 0.06);
  }
  if (o.lianas && !detail) for (let i = 0; i < o.lianas; i++) {
    const a = r() * 6.28, d = C * r.range(0.3, 0.75), x = heart.x + Math.cos(a) * d, z = Math.sin(a) * d, low = r.range(H * 0.32, H * 0.55);
    const pts = [0, 1, 2, 3].map((k) => V(x + Math.sin(k * 2 + a) * 0.3, cy + (low - cy) * (k / 3), z + Math.cos(k * 2) * 0.3));
    wood.limb(pts, [0.05, 0.045, 0.04, 0.02], 3, bend);
    for (let k = 0; k < 5; k++) { const p = pts[1].clone().lerp(pts[3], k / 4); leaves.card('fine', p, V(Math.cos(k) * 0.2, 0, Math.sin(k) * 0.2), V(0, 0.5, 0), V(x, p.y - 1, z), 0.95, bend(p.y), 0.06); }
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}
function palm(detail) {
  const wood = new Mesh3(), leaves = new Mesh3(), H = 8.4, bend = (y) => 0.6 * clamp(y / H, 0, 1.2) ** 2, n = [7, 3, 1][detail];
  const at = (t) => V(1.5 * t * t, H * t - 0.3, 0.3 * Math.sin(t * 3));
  wood.limb(Array.from({ length: n + 1 }, (_, i) => at(i / n)), Array.from({ length: n + 1 }, (_, i) => 0.24 - 0.1 * (i / n) + (i ? 0 : 0.1)), [8, 5, 3][detail], bend);
  const top = at(1), count = [16, 9, 6][detail];
  for (let i = 0; i < count; i++) {
    const k = (i * 0.618) % 1;
    leaves.frond('palm', top, i * 2.39996, 4.1 - k * 0.7, [0.85, 1, 1.3][detail], 0.85 - k * 0.95, 0.95, [5, 3, 2][detail], bend(H));
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}
/** Conifer: whorls of layered boughs, uneven like a real tree, that shorten and lift towards the tip. */
function pine(detail) {
  const r = makeRng(21), wood = new Mesh3(), leaves = new Mesh3(), H = 11, bend = (y) => 0.35 * clamp(y / H, 0, 1) ** 2, whorls = [25, 13, 7][detail];
  wood.limb([V(0, -0.4, 0), V(0.05, H * 0.5, 0), V(0, H, 0)], [0.3, 0.17, 0.02], [8, 4, 3][detail], bend);
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1), y = 1.1 + t * (H - 1.4), n = Math.round([7, 6, 4][detail] * (1 - t * 0.35)), l = 3.0 * (1 - t) ** 0.85 + 0.35;
    for (let k = 0; k < n; k++) {
      const reach = l * r.range(0.72, 1.12);
      leaves.frond('needle', V(0, y + r.range(-0.15, 0.15), 0), i * 2.1 + (k / n) * 6.283 + r.range(-0.25, 0.25), reach, reach * [0.46, 0.55, 0.8][detail], 0.12 + t * 0.7, 0.5 - t * 0.15, [3, 2, 1][detail], bend(y));
    }
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}
function fern(detail) {
  const leaves = new Mesh3(), n = [11, 6][detail];
  for (let i = 0; i < n; i++) leaves.frond('fern', V(0, 0.05, 0), i * 2.39996, 1.3 + (i % 3) * 0.28, 0.3, 0.95 - (i % 4) * 0.16, 0.95, [4, 2][detail], 0.02);
  return { wood: null, leaves: leaves.geometry() };
}
function bush(detail) {
  const leaves = new Mesh3(), r = makeRng(8), n = [15, 6][detail], heart = V(0, 0.2, 0);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, d = r.range(0.1, 0.8), s = [0.75, 1.05][detail] * r.range(0.8, 1.15);
    leaves.card(i % 3 ? 'broad' : 'herb', V(Math.cos(a) * d, 0.35 + r() * 0.75, Math.sin(a) * d), V(Math.cos(a + 1.3) * s, 0, Math.sin(a + 1.3) * s), V(Math.cos(a) * 0.3 * s, s * 0.9, Math.sin(a) * 0.3 * s), heart, 0.5 + r() * 0.4, 0.03, 0.05);
  }
  return { wood: null, leaves: leaves.geometry() };
}
/** Three crossed sheets for the ground layer. The sheet cell comes from a per-copy attribute. */
export function tuft() {
  const g = new Mesh3();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + 0.2;
    g.card('grass', V(Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12), V(Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55), V(0, 0.72, 0), V(0, -2, 0), 1, 0, 0, -0.06);
  }
  const { pos, col, sway } = g;
  for (let i = 0; i < pos.length / 3; i++) { const up = pos[i * 3 + 1] > 0.2; for (let k = 0; k < 3; k++) col[i * 3 + k] = up ? 1.1 : 0.42; sway[i * 2] = up ? 0.14 : 0; sway[i * 2 + 1] = up ? 0.03 : 0; }
  return g.geometry();
}
export const TUFT_SHIFT = { grass: [0, 0], herb: [1 / COLS, 0], fern: [-1 / COLS, 0] };

const SPECIES = {
  giant: (d) => tree({ seed: 4, height: 19, radius: 0.78, crown: 7.6, squash: 0.42, branches: 9, roots: 7, lianas: 7, cards: [104, 32, 10], lean: 1.1 }, d),
  broad: (d) => tree({ seed: 9, height: 9.5, radius: 0.36, crown: 3.9, squash: 0.68, branches: 7, roots: 4, cards: [84, 24, 8] }, d),
  slim: (d) => tree({ seed: 14, height: 12.5, radius: 0.24, crown: 2.7, squash: 0.95, branches: 6, cards: [64, 18, 7], leaf: 'fine', lean: 0.8, leafSize: 1.15 }, d),
  // Leafy trees of cooler country
  oak: (d) => tree({ seed: 31, height: 10, radius: 0.4, crown: 4.6, squash: 0.74, branches: 9, roots: 3, cards: [230, 54, 12], leaf: 'spray', leafSize: 0.72, lean: 0.5 }, d),
  birch: (d) => tree({ seed: 17, height: 11.5, radius: 0.19, crown: 2.9, squash: 1.35, branches: 9, cards: [150, 38, 9], leaf: 'birch', leafSize: 0.85, lean: 0.5 }, d),
  palm, pine, fern: (d) => (d < 2 ? fern(d) : null), bush: (d) => (d < 2 ? bush(d) : null),
};

/** Shared plant materials: bark with moss, and leaves that let sunlight through. */
export function plantMaterials(time, sunDir, softEdges) {
  const wood = wind(new MeshStandardMaterial({ map: bark(), vertexColors: true, roughness: 0.94 }), time);
  patch(wood, 'bark', {
    fragment: [['#include <map_fragment>', `@
      float ridge = sampledDiffuseColor.a; diffuseColor.a = 1.0;
      vec3 barkAt = ${WORLD_POS};`], ['#include <normal_fragment_maps>', `@
      { vec3 up = ${WORLD_NORMAL};
        float patchy = 0.5 + 0.5 * sin(barkAt.x * 1.7 + sin(barkAt.y * 1.3) * 2.0) * sin(barkAt.z * 1.9 + barkAt.y * 0.8);
        float moss = smoothstep(0.35, 0.95, up.y * 0.55 + up.z * 0.3 + patchy * 0.55 + (1.0 - ridge) * 0.2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.13, 0.03) * (0.6 + ridge * 0.8), moss * 0.85);
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
        normal = normalize(abs(det) * normal - 0.05 * sign(det) * (clamp(dFdx(ridge), -0.3, 0.3) * r1 + clamp(dFdy(ridge), -0.3, 0.3) * r2)); }`]],
  });
  const leaf = wind(leafMaterial(sunDir, softEdges), time);
  const depth = wind(new MeshDepthMaterial({ map: leafSheet(), alphaTest: 0.4, side: DoubleSide }), time);
  const woodDepth = wind(new MeshDepthMaterial(), time);
  return { wood, leaf, depth, woodDepth };
}
export function leafMaterial(sunDir, softEdges, color = 0xffffff) {
  const m = new MeshLambertMaterial({ color, map: leafSheet(), vertexColors: true, alphaTest: 0.4, side: DoubleSide, alphaToCoverage: softEdges });
  return patch(m, 'leaf', {
    uniforms: { leafSun: { value: sunDir } },
    vertexHead: 'varying float leafHue;\n',
    vertex: [['#include <project_vertex>', `@
      leafHue = 0.0;
      #ifdef USE_INSTANCING
        leafHue = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      #endif`]],
    fragmentHead: 'varying float leafHue; uniform vec3 leafSun;\n',
    fragment: [
      // Alpha thins out in small mip levels: strengthen it so far crowns stay full
      ['#include <map_fragment>', `@
        { vec2 w = fwidth(vMapUv) * vec2(1020.0, 1020.0); diffuseColor.a *= 1.0 + 0.32 * max(0.0, log2(max(w.x, w.y))); }
        diffuseColor.rgb *= mix(vec3(0.55, 0.72, 0.5), vec3(0.98, 0.86, 0.5), leafHue);`],
      ['#include <normal_fragment_begin>', '@\n normal *= faceDirection;'],
      ['#include <lights_fragment_end>', `@
        reflectedLight.indirectDiffuse *= 1.3;
        #if NUM_DIR_LIGHTS > 0
        { vec3 ray = normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz);
          float through = pow(max(dot(ray, leafSun), 0.0), 3.0) * 0.5 + 0.12;
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.2, 0.35) * directionalLights[0].color * through * RECIPROCAL_PI * vColor.g; }
        #endif`],
    ],
  });
}
export function plantModel(kind) {
  return [0, 1, 2].map((d) => SPECIES[kind](d));
}
export const leafTexture = leafSheet;
