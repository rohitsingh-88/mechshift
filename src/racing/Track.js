import { CatmullRomCurve3, Vector3 } from 'three';
import { clamp, wrapAngle } from '../utils/MathUtils.js';

const HASH = 24;

/**
 * A closed road, sampled at an even spacing. Positions along it are given as
 * `s` (metres from the start line) and `lat` (metres to the left of the centre line).
 */
export class Track {
  /** @param points ordered Vector3 list. @param o.smooth true to run a spline through them. @param o.bank steepest cross slope in bends. */
  constructor(points, { width = 14, smooth = true, spacing = 2, zones = [], bank = 0 } = {}) {
    if (smooth) points = new CatmullRomCurve3(points, true, 'centripetal').getSpacedPoints(points.length * 60).slice(0, -1);
    this.width = width;
    this.half = width / 2;
    this.#resample(points, spacing);
    /** Zones are ranges in metres: { type, from, to, ... } */
    this.zones = zones.map((z) => ({ ...z, from: z.from * this.length, to: z.to * this.length }));
    this.obstacles = []; // { s, lat, half, kind } used by drivers to plan around or over things
    this.#buildHash();
    this.#racingLine();
    this.#bank(bank);
  }

  #resample(points, spacing) {
    const cum = [0];
    for (let i = 0; i < points.length; i++) cum.push(cum[i] + points[i].distanceTo(points[(i + 1) % points.length]));
    this.length = cum[points.length];
    const n = (this.count = Math.round(this.length / spacing));
    this.spacing = this.length / n;
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n);
    this.tx = new Float32Array(n); this.ty = new Float32Array(n); this.tz = new Float32Array(n);
    this.lx = new Float32Array(n); this.lz = new Float32Array(n);
    const v = new Vector3();
    for (let i = 0, j = 0; i < n; i++) {
      const d = i * this.spacing;
      while (cum[j + 1] < d) j++;
      v.lerpVectors(points[j], points[(j + 1) % points.length], (d - cum[j]) / Math.max(cum[j + 1] - cum[j], 1e-6));
      this.px[i] = v.x; this.py[i] = v.y; this.pz[i] = v.z;
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      v.set(this.px[b] - this.px[a], this.py[b] - this.py[a], this.pz[b] - this.pz[a]).normalize();
      this.tx[i] = v.x; this.ty[i] = v.y; this.tz[i] = v.z;
      const h = Math.hypot(v.x, v.z);
      this.lx[i] = v.z / h; this.lz[i] = -v.x / h;
    }
  }

  #buildHash() {
    this.hash = new Map();
    for (let i = 0; i < this.count; i++) {
      const k = `${Math.floor(this.px[i] / HASH)},${Math.floor(this.pz[i] / HASH)}`;
      if (!this.hash.has(k)) this.hash.set(k, []);
      this.hash.get(k).push(i);
    }
  }

  /** Relax the centre line towards straight within the road width, then measure its curvature. */
  #racingLine() {
    const { count: n } = this;
    const off = (this.line = new Float32Array(n));
    const max = Math.max(0, this.half - 2.6);
    for (const step of [16, 8, 4]) {
      for (let it = 0; it < 90; it++) {
        for (let i = 0; i < n; i++) {
          const a = (i + n - step) % n, b = (i + step) % n;
          const mx = (this.px[a] + this.lx[a] * off[a] + this.px[b] + this.lx[b] * off[b]) / 2 - this.px[i];
          const mz = (this.pz[a] + this.lz[a] * off[a] + this.pz[b] + this.lz[b] * off[b]) / 2 - this.pz[i];
          off[i] = clamp(mx * this.lx[i] + mz * this.lz[i], -max, max);
        }
      }
    }
    const k = (this.curvature = new Float32Array(n)); // positive bends left
    const step = 5;
    const X = (i) => this.px[i] + this.lx[i] * off[i], Z = (i) => this.pz[i] + this.lz[i] * off[i];
    for (let i = 0; i < n; i++) {
      const a = (i + n - step) % n, b = (i + step) % n;
      const h1 = Math.atan2(X(i) - X(a), Z(i) - Z(a)), h2 = Math.atan2(X(b) - X(i), Z(b) - Z(i));
      k[i] = wrapAngle(h2 - h1) / (step * this.spacing);
    }
  }

  /** Tilt the road into its bends. `ly` is the height gained per metre to the left. */
  #bank(max) {
    const { count: n } = this;
    this.ly = new Float32Array(n);
    if (!max) return;
    const want = this.curvature.map((k) => -clamp(k * 14, -1, 1) * max), R = 14;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -R; k <= R; k++) sum += want[(i + k + n) % n];
      this.ly[i] = sum / (2 * R + 1);
    }
  }

  wrap(s) {
    s %= this.length;
    return s < 0 ? s + this.length : s;
  }
  index(s) {
    return Math.floor(this.wrap(s) / this.spacing) % this.count;
  }
  pointAt(s, lat = 0, out = new Vector3()) {
    const u = this.wrap(s) / this.spacing;
    const i = Math.floor(u) % this.count, j = (i + 1) % this.count, t = u - Math.floor(u);
    const L = (a) => a[i] + (a[j] - a[i]) * t;
    return out.set(L(this.px) + L(this.lx) * lat, L(this.py) + L(this.ly) * lat, L(this.pz) + L(this.lz) * lat);
  }
  yawAt(s) {
    const i = this.index(s);
    return Math.atan2(this.tx[i], this.tz[i]);
  }
  pitchAt(s) {
    return Math.asin(this.ty[this.index(s)]);
  }

  /** Signed shortest distance along the loop from a to b. */
  delta(a, b) {
    const d = this.wrap(b - a);
    return d > this.length / 2 ? d - this.length : d;
  }

  /** Closest road sample to a point. Pass the last index as `hint` to search only nearby. */
  nearest(x, y, z, hint = -1) {
    let best = -1, bd = Infinity;
    const test = (i) => {
      const dx = this.px[i] - x, dy = (this.py[i] - y) * 1.5, dz = this.pz[i] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = i; }
    };
    if (hint >= 0) for (let k = -14; k <= 14; k++) test((hint + k + this.count) % this.count);
    if (hint < 0 || bd > 30 * 30) for (let i = 0; i < this.count; i++) test(i);
    const dx = x - this.px[best], dz = z - this.pz[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    return { index: best, s: this.wrap(best * this.spacing + along), lat: dx * this.lx[best] + dz * this.lz[best], dy: y - this.py[best] };
  }

  /** Horizontal distance to the road within `range`, optionally ignoring some samples. */
  nearXZ(x, z, range = 72, skip) {
    let best = -1, bd = range * range;
    const c = Math.ceil(range / HASH), cx = Math.floor(x / HASH), cz = Math.floor(z / HASH);
    for (let a = cx - c; a <= cx + c; a++) for (let b = cz - c; b <= cz + c; b++) {
      const cell = this.hash.get(`${a},${b}`);
      if (!cell) continue;
      for (const i of cell) {
        if (skip?.(i)) continue;
        const dx = this.px[i] - x, dz = this.pz[i] - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
    }
    if (best < 0) return null;
    const lat = clamp((x - this.px[best]) * this.lx[best] + (z - this.pz[best]) * this.lz[best], -this.half - 2, this.half + 2);
    return { index: best, dist: Math.sqrt(bd), y: this.py[best] + lat * this.ly[best] };
  }

  zoneAt(s, type) {
    s = this.wrap(s);
    return this.zones.find((z) => z.type === type && s >= z.from && s <= z.to);
  }

  /** Target speed at every sample for a given cornering and braking ability. */
  speedProfile(cornerAcc, brakeAcc, top) {
    const n = this.count, v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = Math.min(top, Math.sqrt(cornerAcc / Math.max(Math.abs(this.curvature[i]), 1e-4)));
    for (let pass = 0; pass < 2; pass++)
      for (let i = n - 1; i >= 0; i--)
        v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * brakeAcc * this.spacing));
    return v;
  }
}
