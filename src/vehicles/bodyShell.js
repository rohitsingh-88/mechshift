import { BufferGeometry, Float32BufferAttribute } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../utils/MathUtils.js';

/**
 * The car body as one continuous surface, cut into panels.
 * Every panel is sampled from the same cross-section function, so in vehicle form the
 * seams line up exactly, and in robot form each panel is a free-standing plate.
 */
const FRONT = 2.28, REAR = -2.28;
export const AXLE_FRONT = 1.42, AXLE_REAR = -1.38, WHEEL_Y = -0.37;
const ARCH = 0.47;

/** Half cross-section at length z: points from the sill up and over to the centre line. */
export function sectionAt(shape, z) {
  const { width: w0, nose, hood, roof, tail } = shape;
  const front = smoothstep(1.2, FRONT, z), back = smoothstep(-1.5, REAR, z);
  // Wide hips over the wheels, pinched waist at the doors
  const hips = 0.06 * Math.exp(-(((z - AXLE_FRONT) / 0.55) ** 2)) + 0.09 * Math.exp(-(((z - AXLE_REAR) / 0.6) ** 2));
  const w = w0 * (0.95 + hips - 0.13 * front * front - 0.07 * back * back);
  const floor = -0.38 + 0.1 * front ** 3 + 0.14 * back ** 2;
  // Hood height flows into tail height along the doors
  const along = smoothstep(-0.7, 1.0, z);
  const deck = lerp(tail, hood, along);
  const drop = z > 0 ? front ** 1.4 : back;
  const top = lerp(deck, z > 0 ? nose + 0.02 : tail - 0.06, drop);
  const crest = lerp(deck + 0.02, z > 0 ? nose + 0.08 : tail - 0.04, drop);
  const fender = 0.07 * Math.exp(-(((z - AXLE_FRONT) / 0.4) ** 2)) * (1 - front * 0.6) + 0.06 * Math.exp(-(((z - AXLE_REAR) / 0.45) ** 2));
  const waist = lerp(floor, crest, 0.42);
  const pts = [
    [w * 0.9, floor], [w * 0.985, floor + 0.1], [w * 0.95, waist - 0.04], [w, waist + 0.1],
    [w * 0.965, crest - 0.06 + fender * 0.6], [w * 0.8, crest + fender], [w * 0.62, top + 0.015], [w * 0.34, top + 0.045 * (1 - front)], [0, top + 0.05 * (1 - front)],
  ];
  // Wheel arches: push the lower points up out of the wheel's way
  for (const axle of [AXLE_FRONT, AXLE_REAR]) {
    const d = Math.abs(z - axle);
    if (d >= ARCH) continue;
    const y = WHEEL_Y + Math.sqrt(ARCH * ARCH - d * d);
    for (let i = 0; i < 5; i++) if (pts[i][1] < y) pts[i][1] = y;
  }
  return pts;
}

/** Half-width and height of the glasshouse at length z. */
function cabin(shape, z) {
  const up = smoothstep(1.0, 0.12, z) * smoothstep(-1.62, -0.55, z);
  const base = lerp(shape.tail, shape.hood, smoothstep(-0.7, 1.0, z));
  const y = base + (shape.roof - base) * up ** 0.8;
  const w = shape.width;
  return [
    [w * 0.8, base - 0.03], [w * lerp(0.8, 0.76, up), lerp(base, y, 0.35)], [w * lerp(0.74, 0.62, up), lerp(base, y, 0.86)],
    [w * lerp(0.6, 0.5, up), y], [0, y + 0.03 * up],
  ];
}

/** Points along a smooth curve through `pts`, from position i0 to i1 (fractions allowed). `end` mirrors the last point's neighbour. */
function smooth(pts, i0, i1, per = 5) {
  const at = (i) => (i < 0 ? pts[0] : i < pts.length ? pts[i] : [-pts[2 * pts.length - 2 - i][0], pts[2 * pts.length - 2 - i][1]]);
  const n = Math.max(1, Math.round((i1 - i0) * per)), out = [];
  for (let k = 0; k <= n; k++) {
    const f = i0 + ((i1 - i0) * k) / n, i = Math.min(Math.floor(f), pts.length - 2), t = f - i, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)));
  }
  return out;
}

/** Skin a list of rows of points into a mesh. `flip` reverses the winding. */
function skin(rows, flip) {
  const pos = [];
  const quad = (a, b, c, d) => {
    const area = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) + Math.hypot(b[0] - d[0], b[1] - d[1], b[2] - d[2]);
    if (area < 1e-4) return;
    pos.push(...(flip ? [...a, ...c, ...b, ...b, ...c, ...d] : [...a, ...b, ...c, ...b, ...d, ...c]));
  };
  for (let r = 0; r < rows.length - 1; r++)
    for (let i = 0; i < rows[r].length - 1; i++) quad(rows[r][i], rows[r][i + 1], rows[r + 1][i], rows[r + 1][i + 1]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return toCreasedNormals(g, 0.62);
}

const stations = (z0, z1) => {
  const n = Math.max(2, Math.ceil(Math.abs(z1 - z0) / 0.045));
  return Array.from({ length: n + 1 }, (_, i) => lerp(z0, z1, i / n));
};

const GAP = 0.007, LIP = 0.05;
/**
 * A plate of the body between z0 and z1, covering cross-section points i0..i1. Its edges stop just short of
 * the next panel and fold inwards, which leaves the dark shut lines of a real car.
 * @param side 1 left, -1 right, 0 both halves joined over the top
 * @param lift metres the plate stands proud of the body
 */
export function panel(shape, z0, z1, i0, i1, side, lift = 0) {
  const a = z0 <= REAR ? z0 : z0 + GAP, b = z1 >= FRONT ? z1 : z1 - GAP, zs = stations(a, b);
  const row = (z, inset) => {
    const all = sectionAt(shape, z), arch = Math.min(...[AXLE_FRONT, AXLE_REAR].map((w) => Math.abs(z - w))), low = arch < ARCH ? WHEEL_Y + Math.sqrt(ARCH * ARCH - arch * arch) : -9;
    const pts = smooth(all, i0, i1).map(([x, y]) => [x + (x > 0.01 ? lift : 0), Math.max(y, i0 < 5 ? low : -9) + lift]);
    const tuck = ([x, y], by) => [x * (1 - by / Math.max(Math.hypot(x, y), 0.2)), y - by * 0.7];
    if (i0 > 0) pts.unshift(tuck([pts[0][0], pts[0][1] + (i0 >= 5 ? 0 : GAP)], LIP + lift));
    if (i1 < 8) pts.push(tuck(pts.at(-1), LIP + lift));
    const half = (inset ? pts.map((p) => tuck(p, LIP + lift)) : pts).map(([x, y]) => [x, y, z]);
    if (side === 1) return half;
    const r = half.map(([x, y]) => [-x, y, z]);
    return side === -1 ? r : [...half, ...r.reverse().slice(1)];
  };
  const rows = zs.map((z) => row(z));
  if (a !== z0 || lift) rows.unshift(row(a, true));
  if (b !== z1 || lift) rows.push(row(b, true));
  return skin(rows, side === -1);
}

/** Glass and roof: `lift` offsets it slightly so painted roof panels sit proud of the glass. */
export function cabinShell(shape, z0, z1, i0 = 0, i1 = 4, lift = 0) {
  const rows = stations(z0, z1).map((z) => {
    const half = smooth(cabin(shape, z), i0, i1).map(([x, y]) => [x + (x > 0.01 ? lift : 0), y + lift, z]);
    return [...half, ...half.map(([x, y, a]) => [-x, y, a]).reverse().slice(1)];
  });
  return skin(rows, false);
}
/** The whole car in few triangles, for traffic: painted body, glass, and roof with its pillars. `light` halves the detail both ways. */
export function simpleBody(shape, light) {
  const both = (half, z) => { const a = half.map(([x, y]) => [x, y, z]); return [...a, ...half.map(([x, y]) => [-x, y, z]).reverse().slice(1)]; };
  const run = (z0, z1, n, row) => Array.from({ length: n + 1 }, (_, i) => { const z = lerp(z0, z1, i / n); return both(row(z), z); });
  const cut = [REAR, -0.72, 0.16, 1.02, FRONT], body = [];
  for (let i = 0; i < 4; i++) body.push(skin(run(cut[i] + (i ? 0.012 : 0), cut[i + 1] - (i < 3 ? 0.012 : 0), light ? (i % 3 ? 2 : 9) : i % 3 ? 5 : 18, (z) => smooth(sectionAt(shape, z), 0, 8, light ? 1 : 2)), false));
  const glass = skin(run(-1.62, 1.0, light ? 8 : 14, (z) => smooth(cabin(shape, z), 0, 4, light ? 1 : 2)), false);
  const proud = (z, i0) => smooth(cabin(shape, z), i0, 4, light ? 1 : 3).map(([x, y]) => [x + (x > 0.01 ? 0.012 : 0), y + 0.012]);
  const strips = [1, -1].flatMap((k) => [[0.34, 0.98], [-0.32, -0.22], [-1.55, -0.95]].map(([a, b], j) => {
    const lean = j === 0 ? [2.0, 2.7] : j === 1 ? [0, 2.4] : [0, 2.7];
    return cabinStrip(shape, a, b, lean[0], lean[1], k, 0.012, light ? [5, 3] : [16, 8]);
  }));
  return { body, glass, roof: [skin(run(-0.85, 0.34, 6, (z) => proud(z, 2.2)), false), ...strips], caps: [endCap(shape, true, -1, 1), endCap(shape, false, -1, 1)] };
}
export const cabinTop = (shape, z) => cabin(shape, z)[4][1];
/** One strip of the glasshouse on one side: pillars, window frames and trim. */
export function cabinStrip(shape, z0, z1, i0, i1, side, lift = 0.014, [along, across] = [0, 8]) {
  const zs = along ? Array.from({ length: along + 1 }, (_, i) => lerp(z0, z1, i / along)) : stations(z0, z1);
  return skin(zs.map((z) => smooth(cabin(shape, z), i0, i1, across).map(([x, y]) => [side * (x + lift), y + lift, z])), side === -1);
}
/** Height of the hood or tail skin at a point, for seating trim on it. */
export const skinHeight = (shape, x, z) => {
  const pts = smooth(sectionAt(shape, z), 4, 8);
  for (let i = pts.length - 1; i > 0; i--) if (x <= pts[i - 1][0]) return lerp(pts[i][1], pts[i - 1][1], clamp((x - pts[i][0]) / (pts[i - 1][0] - pts[i][0] || 1), 0, 1));
  return pts[0][1];
};

/** Flat end cap that closes the body at the nose or tail, optionally only part-way across. */
export function endCap(shape, front, x0, x1) {
  const z = front ? FRONT : REAR, pts = sectionAt(shape, z);
  const at = (x) => {
    for (let i = pts.length - 1; i > 3; i--) if (x <= pts[i - 1][0]) {
      const [xa, ya] = pts[i], [xb, yb] = pts[i - 1];
      return lerp(ya, yb, clamp((x - xa) / (xb - xa || 1), 0, 1));
    }
    return pts[3][1];
  };
  const wMax = pts[3][0], floor = pts[0][1];
  const cols = Array.from({ length: 13 }, (_, i) => lerp(x0, x1, i / 12) * wMax);
  const rows = cols.map((x) => [[x, floor + 0.12 * smoothstep(0.8, 1, Math.abs(x) / wMax), z], [x, at(Math.abs(x)), z]]);
  return skin(rows, !front);
}
