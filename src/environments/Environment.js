import { Euler, Quaternion, Vector3 } from 'three';
import { clamp } from '../utils/MathUtils.js';
import { Branch } from '../racing/Branch.js';

const SHOULDER = 1.6, DROP = 0.65;

/** Loose objects. `breakAt` is the speed (m/s) at which a machine smashes one instead of shoving it. */
export const LOOSE = {
  cone: { hx: 0.2, hy: 0.36, hz: 0.2, mass: 5 },
  barrel: { hx: 0.32, hy: 0.46, hz: 0.32, mass: 45, breakAt: 26 },
  barrier: { hx: 1.0, hy: 0.52, hz: 0.28, mass: 130, breakAt: 15 },
  sign: { hx: 0.75, hy: 1.0, hz: 0.09, mass: 24, breakAt: 9 },
  crate: { hx: 0.7, hy: 0.7, hz: 0.7, mass: 60, breakAt: 32 },
  rock: { hx: 0.75, hy: 0.62, hz: 0.75, mass: 420 },
};

/**
 * Base for every world. Subclasses describe a layout (track, solids, terrain) as plain
 * data; this class turns it into colliders, and `buildVisuals` turns the same data into meshes.
 */
export class Environment {
  boxes = []; // solid boxes: { x, y, z, hx, hy, hz, q, kind }
  cylinders = []; // tree trunks and boulders: { x, y, z, r, h }
  ramps = [];
  boosts = [];
  dropped = []; // things that fell on the road during play: { loose, s, lat }
  crates = []; // loose objects: { x, y, z, hx, hy, hz, mass, kind, yaw, breakAt }
  branches = []; // alternate routes
  holes = []; // missing pieces of deck: { from, to, lo, hi }
  runs = []; // continuous stretches of wall, for drawing: { from, to, side, kind }
  pillars = []; // bridge supports: { x, z, y, h, yaw }
  landmarks = []; // named places missions can send the player to
  raceEvents = []; // extra events the Director may start here
  terrain = null;
  roadSurface = 'asphalt';
  groundSurface = 'concrete';

  // --- layout helpers -------------------------------------------------------

  /** Orientation of the road at s: yaw, slope and banking. */
  roadQuat(s) {
    return new Quaternion().setFromEuler(new Euler(-this.track.pitchAt(s), this.track.yawAt(s), Math.atan(this.track.ly[this.track.index(s)]), 'YXZ'));
  }

  addZone(type, from, to) {
    this.track.zones.push({ type, from, to });
  }

  /** Barriers along one side of the road (side: 1 left, -1 right), split into short straight pieces. */
  addWall(from, to, side, kind = 'rail', height = 1.5) {
    const { track } = this;
    const n = Math.max(1, Math.round((to - from) / 8)), len = (to - from) / n;
    const a = new Vector3(), b = new Vector3();
    for (let i = 0; i < n; i++) {
      const lat = side * (track.half + 0.7);
      track.pointAt(from + i * len, lat, a);
      track.pointAt(from + (i + 1) * len, lat, b);
      const l = a.distanceTo(b);
      if (l < 0.5) continue;
      if (this.branches.some((o) => o.nearest((a.x + b.x) / 2, (a.z + b.z) / 2).dist < o.half + 5)) continue; // leave the way in open
      const last = this.runs.at(-1);
      if (last && last.side === side && last.kind === kind && Math.abs(last.to - (from + i * len)) < 0.01) last.to = from + (i + 1) * len;
      else this.runs.push({ from: from + i * len, to: from + (i + 1) * len, side, kind });
      const q = new Quaternion().setFromEuler(
        new Euler(-Math.asin((b.y - a.y) / l), Math.atan2(b.x - a.x, b.z - a.z), 0, 'YXZ'));
      this.boxes.push({
        x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + height / 2 - 0.2, z: (a.z + b.z) / 2,
        hx: 0.2, hy: height / 2 + 0.2, hz: l / 2 + 0.15, q, kind, side,
      });
    }
  }

  /** Turn every raised stretch into a walled bridge on pillars, keeping any road below clear. */
  elevate(inset, spacing) {
    const { track } = this, p = new Vector3();
    let from = -1;
    for (let i = 0; i <= track.count; i++) {
      const high = i < track.count && track.py[i] > 1.2, s = i * track.spacing;
      if (high && from < 0) from = s;
      if (high || from < 0) continue;
      this.addZone('bridge', from, s);
      this.addWall(from - 6, s + 6, 1, 'barrier');
      this.addWall(from - 6, s + 6, -1, 'barrier');
      for (let t = from + inset; t < s - 20; t += spacing) {
        track.pointAt(t, 0, p);
        const under = track.nearXZ(p.x, p.z, 16, (k) => Math.abs(track.delta(k * track.spacing, t)) < 60);
        if (p.y < 4 || under) continue;
        this.pillars.push({ x: p.x, z: p.z, h: p.y - 1, yaw: track.yawAt(t) });
        this.boxes.push({ x: p.x, y: (p.y - 1) / 2, z: p.z, hx: 1, hy: (p.y - 1) / 2, hz: 1, kind: 'hidden' });
      }
      from = -1;
    }
  }

  /** Enclosed road: solid walls and a roof. */
  addTunnel(from, to) {
    this.addZone('tunnel', from, to);
    for (const side of [1, -1]) this.addWall(from, to, side, 'tunnel', 8);
    const { track } = this, p = new Vector3();
    for (let s = from; s < to; s += 8) {
      track.pointAt(s + 4, 0, p);
      this.boxes.push({ x: p.x, y: p.y + 8.6, z: p.z, hx: track.half + 1.5, hy: 0.4, hz: 4.6, q: this.roadQuat(s + 4), kind: 'tunnel' });
    }
  }

  addRamp(s, lat, { width = 5, length = 11, height = 1.6 } = {}) {
    const p = this.track.pointAt(s, lat);
    this.ramps.push({ s, lat, width, length, height, x: p.x, y: p.y, z: p.z, q: this.roadQuat(s) });
    this.track.obstacles.push({ s, lat, half: width / 2, length, kind: 'ramp' });
  }

  /** Points for a branch that cuts inside a bend. `depth` 1 is the straight line, 0 the road itself. */
  cutAcross(from, to, depth) {
    const { track } = this, a = track.pointAt(from), b = track.pointAt(to);
    return [0.25, 0.5, 0.75].map((t) => {
      const road = track.pointAt(from + (to - from) * t), k = depth * Math.sin(t * Math.PI) ** 0.5;
      return road.lerp(new Vector3().lerpVectors(a, b, t), k);
    });
  }

  addBranch(options) {
    const b = new Branch(this.track, options);
    this.branches.push(b);
    return b;
  }

  /**
   * Broken deck: one side of the road is missing. A ramp lines up with the gap for anyone fast enough
   * to jump it; the other side stays open, and robots may fly across.
   */
  addGap(s, length, side) {
    const { half } = this.track, lat = (side * half) / 2;
    this.holes.push({ from: s, to: s + length, lo: side > 0 ? 0 : -half - 2, hi: side > 0 ? half + 2 : 0 });
    this.addRamp(s - 5.6, lat, { width: half - 1.2, length: 11, height: 1.9 });
    this.track.obstacles.push({ s: s + length / 2, lat, half: half / 2 - 0.4, length: length / 2 + 6, kind: 'gap' });
    this.addZone('flight', s - 90, s + length + 90);
  }

  /** Staggered rows of heavy barriers: cars weave through, robots vault them or punch a hole. */
  addBlockade(s, rows = 2) {
    const { half } = this.track, span = half * 0.98;
    for (let r = 0; r < rows; r++) {
      const side = r % 2 ? 1 : -1, at = s + r * 34, n = Math.floor(span / 2.1);
      for (let i = 0; i < n; i++) this.addLoose('barrier', at, side * (half - 1.1 - i * 2.1));
      this.track.obstacles.push({ s: at, lat: side * (half - span / 2), half: span / 2, length: 2, kind: 'blockade' });
    }
    this.addZone('blockade', s - 60, s + rows * 34);
  }

  /** Cones, barrels, signs and barriers along the verge, away from walls, ramps and turnings. */
  addRoadside(rng, kinds, spacing) {
    const { track } = this, lat = track.half + 0.1;
    for (let s = 60; s < track.length - 60; s += spacing * rng.range(0.6, 1.4)) {
      if (['bridge', 'tunnel', 'flight', 'mud'].some((z) => track.zoneAt(s, z))) continue;
      if (track.obstacles.some((o) => Math.abs(track.delta(o.s, s)) < o.length + 22) || this.branches.some((b) => [b.from, b.from + b.span].some((e) => Math.abs(track.delta(e, s)) < 40))) continue;
      const side = rng() < 0.5 ? 1 : -1, kind = rng.pick(kinds), n = kind === 'cone' ? 4 : kind === 'sign' ? 1 : 2;
      for (let i = 0; i < n; i++) this.addLoose(kind, s + i * (kind === 'cone' ? 3 : 2.2), side * (lat - 0.4), kind === 'sign' ? 0 : rng() * 0.3);
    }
  }

  /** One loose or breakable object standing on the road or beside it. */
  addLoose(kind, s, lat, turn = 0) {
    const p = this.track.pointAt(s, lat), o = LOOSE[kind];
    if (Math.abs(lat) > this.track.half + 1.6) p.y = this.groundAt(p.x, p.z);
    this.crates.push({ ...o, kind, x: p.x, y: p.y + o.hy + 0.02, z: p.z, yaw: this.track.yawAt(s) + turn });
  }

  addBoost(s, lat = 0) {
    const p = this.track.pointAt(s, lat);
    this.boosts.push({ s, lat, half: 2.4, length: 9, x: p.x, y: p.y, z: p.z, q: this.roadQuat(s) });
  }

  addCrates(s, lat, count, size = 0.7) {
    for (let i = 0; i < count; i++) {
      const row = i % 3, p = this.track.pointAt(s, lat + (row - 1) * (size * 2.1));
      this.crates.push({ x: p.x, y: p.y + size + 0.1 + Math.floor(i / 3) * size * 2.02, z: p.z, hx: size, hy: size, hz: size, mass: 60, kind: 'crate', breakAt: LOOSE.crate.breakAt });
    }
    this.track.obstacles.push({ s, lat, half: size * 3.4, length: size * 2, kind: 'crates' });
  }

  /** Regular height grid. `height(x, z)` gives the natural ground; the road is cut into it. */
  buildTerrain(size, cells, height, blend) {
    const { track } = this;
    const n = cells + 1, step = size / cells, data = new Float32Array(n * n);
    const inner = track.half + step * 1.3;
    const onBridge = (i) => track.zoneAt(i * track.spacing, 'bridge');
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * step - size / 2, z = j * step - size / 2;
      let h = height(x, z);
      for (const b of this.branches) {
        const o = b.nearest(x, z), t = clamp((o.dist - b.half - step * 0.5) / 14, 0, 1);
        h = o.y - 0.1 + (h - o.y + 0.1) * t * t * (3 - 2 * t);
      }
      const near = track.nearXZ(x, z, inner + blend, onBridge);
      if (near) {
        const t = clamp((near.dist - inner) / blend, 0, 1);
        h = near.y - 0.55 + (h - near.y + 0.55) * t * t * (3 - 2 * t);
      }
      const bridge = track.nearXZ(x, z, inner + 4, (k) => !onBridge(k));
      if (bridge && h > bridge.y - 2.2 && !(near && near.dist < inner)) h = bridge.y - 2.2;
      data[j * n + i] = h;
    }
    this.terrain = { size, cells, n, step, data };
  }

  /** Ground height at a point: terrain or flat floor, ignoring the raised road. */
  groundAt(x, z) {
    if (!this.terrain) return 0;
    const { size, step, n, data } = this.terrain;
    const u = clamp((x + size / 2) / step, 0, n - 1.001), v = clamp((z + size / 2) / step, 0, n - 1.001);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const h00 = data[j * n + i], h10 = data[j * n + i + 1], h01 = data[(j + 1) * n + i], h11 = data[(j + 1) * n + i + 1];
    // Same diagonal split as the mesh, so props sit exactly on the drawn surface
    return a + b < 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
  }

  // --- raw geometry shared by physics and rendering -------------------------

  terrainMesh() {
    const { n, step, size, data } = this.terrain;
    const positions = new Float32Array(n * n * 3), indices = new Uint32Array((n - 1) * (n - 1) * 6);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++) {
      positions[k++] = i * step - size / 2;
      positions[k++] = data[j * n + i];
      positions[k++] = j * step - size / 2;
    }
    for (let j = 0, k = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      indices.set([a, c, b, b, c, d], k);
      k += 6;
    }
    return { positions, indices };
  }

  roadMesh() {
    const { track } = this, n = track.count, h = track.half;
    const lats = [h + SHOULDER, h, h / 2, 0, -h / 2, -h, -h - SHOULDER], K = lats.length;
    const positions = new Float32Array((n + 1) * K * 3), uvs = new Float32Array((n + 1) * K * 2), indices = [];
    const reps = Math.round(track.length / 12);
    for (let r = 0; r <= n; r++) {
      const i = r % n, s = i * track.spacing;
      lats.forEach((lat, k) => {
        const o = r * K + k;
        positions[o * 3] = track.px[i] + track.lx[i] * lat;
        positions[o * 3 + 1] = track.py[i] + track.ly[i] * lat - (k === 0 || k === K - 1 ? DROP : 0);
        positions[o * 3 + 2] = track.pz[i] + track.lz[i] * lat;
        uvs[o * 2] = 0.5 - lat / track.width;
        uvs[o * 2 + 1] = (r / n) * reps;
      });
      if (r < n) for (let k = 0; k < K - 1; k++) {
        const mid = (lats[k] + lats[k + 1]) / 2;
        if (this.holes.some((o) => s >= o.from && s < o.to && mid > o.lo && mid < o.hi)) continue;
        const a = r * K + k, b = a + 1, c = a + K, d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    return { positions, uvs, indices: new Uint32Array(indices) };
  }

  /** Corner points of a jump ramp in its own space: a wedge rising towards +Z. */
  static rampPoints({ width, length, height }) {
    const w = width / 2, l = length / 2;
    return [
      [w, 0, -l], [-w, 0, -l], [w, 0, l], [-w, 0, l], [w, height, l], [-w, height, l],
      [w + 0.7, -0.4, l], [-w - 0.7, -0.4, l], [w, -0.4, -l], [-w, -0.4, -l],
    ];
  }

  /** Start a scheduled event this world knows about. Returns false for any other. */
  startEvent() {
    return false;
  }
  /** Called every simulation step, for hazards that push machines around. */
  step() {}

  surfaceAt() {
    return this.groundSurface;
  }
  roadSurfaceAt() {
    return this.roadSurface;
  }

  buildPhysics(physics) {
    const road = this.roadMesh();
    physics.addMesh(road.positions, road.indices, (x, z, y) => this.roadSurfaceAt(x, z, y));
    if (this.terrain) {
      const t = this.terrainMesh();
      physics.addMesh(t.positions, t.indices, (x, z, y) => this.surfaceAt(x, z, y));
      // Invisible edge so nobody falls off the world
      const h = this.terrain.size / 2 - 6;
      for (const [x, z, hx, hz] of [[h, 0, 1, h], [-h, 0, 1, h], [0, h, h, 1], [0, -h, h, 1]])
        physics.addBox({ x, y: 80, z, hx, hy: 200, hz });
    } else {
      const s = this.floorSize / 2;
      physics.addBox({ x: 0, y: -1, z: 0, hx: s, hy: 1, hz: s, surface: this.groundSurface, friction: 0.6 });
      for (const [x, z, hx, hz] of [[s, 0, 1, s], [-s, 0, 1, s], [0, s, s, 1], [0, -s, s, 1]])
        physics.addBox({ x, y: 80, z, hx, hy: 200, hz });
    }
    for (const b of this.boxes) physics.addBox(b);
    for (const c of this.cylinders) physics.addCylinder(c);
    const v = new Vector3();
    for (const r of this.ramps) {
      const pts = Environment.rampPoints(r).flatMap((p) => v.set(...p).applyQuaternion(r.q).add(r).toArray());
      physics.addHull(new Float32Array(pts), 'metal');
    }
    this.crateBodies = this.crates.map((c) => physics.addDynamicBox(c, c));
  }

  /** The alternate route a point is on, if any: { branch, d }. */
  branchAt(x, z, s) {
    for (const branch of this.branches) {
      if (!branch.covers(s)) continue;
      const { d, dist } = branch.nearest(x, z);
      if (dist < branch.half + 3) return { branch, d };
    }
    return null;
  }

  /** Points for pickups: `count` spread along the road, or off it when `wild` is set. */
  spots(rng, count, wild = false) {
    const { track } = this, out = [];
    const start = rng() * track.length;
    for (let i = 0; i < count; i++) {
      const s = start + ((i + rng() * 0.5) / count) * track.length * 0.6;
      if (wild) {
        for (let tries = 0; tries < 20; tries++) {
          const p = track.pointAt(s + tries * 7, (rng() < 0.5 ? -1 : 1) * rng.range(track.half + 8, track.half + 34));
          p.y = this.groundAt(p.x, p.z);
          if (this.isClear(p.x, p.z, p.y, 5)) { out.push(p); break; }
        }
      } else out.push(track.pointAt(s, rng.range(-0.6, 0.6) * track.half));
    }
    return out;
  }
  isClear(x, z, y, r) {
    if (y < 0.2 && this.terrain) return false;
    return !this.boxes.some((b) => Math.abs(b.x - x) < r + Math.max(b.hx, b.hz) && Math.abs(b.z - z) < r + Math.max(b.hx, b.hz))
      && !this.cylinders.some((c) => Math.hypot(c.x - x, c.z - z) < r + c.r);
  }
}
