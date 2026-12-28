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
  const n = Math.max(2, Math.ceil(Math.abs(z1 - z0) / 0.06));
  return Array.from({ length: n + 1 }, (_, i) => lerp(z0, z1, i / n));
};

/**
 * A plate of the body between z0 and z1, covering cross-section points i0..i1.
 * @param side 1 left, -1 right, 0 both halves joined over the top
 */
export function panel(shape, z0, z1, i0, i1, side) {
  const rows = stations(z0, z1).map((z) => {
    const half = sectionAt(shape, z).slice(i0, i1 + 1);
    const l = half.map(([x, y]) => [x, y, z]);
    if (side === 1) return l;
    const r = half.map(([x, y]) => [-x, y, z]);
    return side === -1 ? r : [...l, ...r.reverse().slice(1)];
  });
  return skin(rows, side === -1);
}

/** Glass and roof: `lift` offsets it slightly so painted roof panels sit proud of the glass. */
export function cabinShell(shape, z0, z1, i0 = 0, i1 = 4, lift = 0) {
  const rows = stations(z0, z1).map((z) => {
    const half = cabin(shape, z).slice(i0, i1 + 1).map(([x, y]) => [x + (x > 0 ? lift : 0), y + lift, z]);
    return [...half, ...half.map(([x, y, a]) => [-x, y, a]).reverse().slice(1)];
  });
  return skin(rows, false);
}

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
