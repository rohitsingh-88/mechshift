import { Vector3 } from 'three';
import { makeRng } from '../utils/MathUtils.js';
import { Track } from '../racing/Track.js';
import { CityLife } from './city/CityLife.js';
import { buildCity } from './city/CityScene.js';
import { Environment } from './Environment.js';

const PITCH = 70, STREET = 20, GRID = 5;

/** Street-grid circuit: [column, row, corner radius, height]. The z=3..-1 leg is an elevated expressway. */
const ROUTE = [
  [-3, -3, 30, 0], [2, -3, 34, 0], [2, 0, 26, 0], [-2, 0, 26, 0], [-2, 3, 30, 0], [1, 3, 30, 9], [1, -1, 34, 9], [-3, -1, 30, 0],
];

/** Turns the corner list into points with rounded corners and smooth height changes. */
function layRoute() {
  const pts = [], n = ROUTE.length;
  const node = (i) => { const [c, r] = ROUTE[(i + n) % n]; return new Vector3(c * PITCH, 0, r * PITCH); };
  for (let i = 0; i < n; i++) {
    const p = node(i), a = node(i - 1).sub(p).normalize(), b = node(i + 1).sub(p).normalize(), r = ROUTE[i][2];
    const start = p.clone().addScaledVector(a, r), end = p.clone().addScaledVector(b, r);
    const c = p.clone().addScaledVector(a, r).addScaledVector(b, r);
    for (let k = 0; k <= 16; k++) {
      const t = (k / 16) * Math.PI / 2;
      const q = c.clone().addScaledVector(b, -r * Math.cos(t)).addScaledVector(a, -r * Math.sin(t));
      q.y = ROUTE[i][3];
      pts.push(k === 0 ? start.setY(q.y) : k === 16 ? end.setY(q.y) : q);
    }
    const y0 = ROUTE[i][3], y1 = ROUTE[(i + 1) % n][3];
    const next = node(i + 1).addScaledVector(b, -ROUTE[(i + 1) % n][2]);
    for (let k = 1; k < 24; k++) {
      const t = k / 24, q = end.clone().lerp(next, t);
      // The climb to the expressway and the descent both use the middle of their straight
      const e = Math.min(1, Math.max(0, (t - 0.05) / 0.9));
      q.y = y0 + (y1 - y0) * e * e * (3 - 2 * e);
      pts.push(q);
    }
  }
  // Begin the lap partway down the first straight
  const k = 17 + 6;
  const lap = [...pts.slice(k), ...pts.slice(0, k)];
  for (const p of lap) p.y += 0.08;
  return lap;
}

export class NexusCity extends Environment {
  id = 'nexus_city';
  name = 'Nexus City';
  floorSize = 860;
  look = {
    sky: { top: 0x050a18, mid: 0x15233f, horizon: 0x5b4a5e, stars: 1 },
    fog: { color: 0x1a2438, near: 90, far: 620 },
    sun: { color: 0xc3cdf2, intensity: 0.8, dir: [0.45, 0.8, 0.3] },
    hemi: { sky: 0x6f7ba0, ground: 0x4a3a34, intensity: 1.1 },
    ambience: 'city', probes: 10, headlights: true, exposure: 1.15,
  };
  buildings = [];
  blocks = [];
  lamps = [];
  trees = [];
  props = []; // street furniture: { kind, x, z, yaw }
  parked = [];
  sideLamps = []; // on streets the circuit does not use
  pitch = PITCH;
  street = STREET;
  grid = GRID;

  constructor() {
    super();
    const rng = makeRng(7);
    const track = (this.track = new Track(layRoute(), { width: 15, smooth: false }));
    const L = track.length;
    this.elevate(24, 26);
    // Covered section on the return straight
    const t0 = track.nearest(0.35 * PITCH, 0, 0).s, t1 = track.nearest(-1.35 * PITCH, 0, 0).s;
    this.addTunnel(t0, t1);

    // Barriers on the outside of ground-level corners; inside corners stay open as shortcuts
    for (let s = 0; s < L; s += 8) {
      const k = track.curvature[track.index(s + 4)];
      if (Math.abs(k) > 0.012 && !track.zoneAt(s, 'bridge') && !track.zoneAt(s + 8, 'bridge')) this.addWall(s, s + 8, k > 0 ? -1 : 1, 'barrier');
    }

    this.addBoost(track.nearest(-PITCH, 0, -3 * PITCH).s + 60, 0);
    this.addBoost(track.nearest(PITCH, 9, PITCH).s, 2);
    this.addBoost(track.nearest(-2 * PITCH, 0, 1.5 * PITCH).s, -2);
    this.addRamp(track.nearest(-2 * PITCH, 0, 0.8 * PITCH).s, 4.2, { height: 1.6 });
    this.addRamp(track.nearest(-3 * PITCH, 0, -2 * PITCH).s, -4.2, { height: 1.8 });
    this.addCrates(track.nearest(2 * PITCH, 0, -1.6 * PITCH).s, 5, 6);
    this.addCrates(track.nearest(-0.2 * PITCH, 0, -3 * PITCH).s + 20, -5.4, 6);

    this.addBlockade(track.nearest(-1.7 * PITCH, 0, -PITCH).s);
    this.addRoadside(makeRng(8), ['cone', 'barrier', 'cone', 'sign'], 75);
    this.#buildBlocks(rng);
    this.#buildLamps();
    this.#furnish(makeRng(23));
    this.landmarks = [
      { name: 'the Helix Plaza', ...this.#open(0, 0) },
      { name: 'the East Exchange', ...this.#open(3, 1) },
      { name: 'the Foundry Yard', ...this.#open(-4, -2) },
    ];
  }

  #open(c, r) {
    // Street intersections are always clear of buildings
    return { x: c * PITCH, y: 0, z: r * PITCH };
  }

  #buildBlocks(rng) {
    const { track } = this;
    for (let i = -GRID; i < GRID; i++) for (let j = -GRID; j < GRID; j++) {
      const cx = (i + 0.5) * PITCH, cz = (j + 0.5) * PITCH, half = (PITCH - STREET) / 2;
      this.blocks.push({ x: cx, z: cz, half });
      const split = rng() < 0.3 ? 1 : 2;
      const cell = (half * 2) / split;
      for (let a = 0; a < split; a++) for (let b = 0; b < split; b++) {
        const x = cx - half + (a + 0.5) * cell, z = cz - half + (b + 0.5) * cell;
        const hx = cell / 2 - rng.range(3.1, 4.4), hz = cell / 2 - rng.range(3.1, 4.4);
        const near = track.nearXZ(x, z, 60);
        if (near && near.dist < Math.hypot(hx, hz) + track.half + 1.2) {
          if (near.dist > track.half + 6) this.trees.push({ x, z, y: 0, scale: rng.range(0.7, 1) });
          continue;
        }
        if (split === 2 && rng() < 0.08) { this.trees.push({ x, z, y: 0, scale: 1 }); continue; }
        const centre = Math.max(0, 1 - Math.hypot(cx, cz) / 420);
        const h = (split === 1 ? 40 : 16) + rng() ** 1.6 * 85 * (0.35 + centre);
        this.buildings.push({ x, z, hx, hz, h, style: rng.int(0, 4), sign: rng() < 0.75, seed: rng() });
        this.boxes.push({ x, y: h / 2, z, hx, hy: h / 2, hz, kind: 'hidden' });
      }
    }
  }

  #buildLamps() {
    const { track } = this, p = new Vector3();
    let side = 1;
    for (let s = 10; s < track.length; s += 34, side = -side) {
      if (track.zoneAt(s, 'tunnel')) continue;
      const lat = side * (track.half + 1.3);
      track.pointAt(s, lat, p);
      // Do not plant a street lamp in the road that passes underneath
      if (track.zoneAt(s, 'bridge') || !track.nearXZ(p.x, p.z, track.half, (i) => Math.abs(track.delta(i * track.spacing, s)) < 60))
        this.lamps.push({ x: p.x, y: p.y, z: p.z, yaw: track.yawAt(s) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
    }
  }

  /** Street furniture, parked cars and lamps along every kerb the circuit stays away from. */
  #furnish(rng) {
    const { track } = this, clear = (x, z, r) => { const n = track.nearXZ(x, z, 24); return !n || n.dist > track.half + r; };
    for (const b of this.blocks) for (let side = 0; side < 4; side++) {
      const yaw = (side * Math.PI) / 2, nx = Math.sin(yaw), nz = Math.cos(yaw); // out towards the street
      for (let t = -19; t <= 19; t += 4.75) {
        const at = (out) => ({ x: b.x + nx * out + nz * t, z: b.z + nz * out - nx * t });
        const kerb = at(b.half - 0.75), roll = rng();
        if (!clear(kerb.x, kerb.z, 2.6)) continue;
        const i = Math.round((t + 19) / 4.75), kind = i % 4 === 2 ? 'tree' : roll < 0.16 ? 'bin' : roll < 0.3 ? 'bench' : roll < 0.38 ? 'kiosk' : roll < 0.44 ? 'shelter' : roll < 0.62 ? 'bollards' : roll < 0.68 ? 'hydrant' : null;
        if (i % 4 === 0 && clear(kerb.x, kerb.z, 13)) { if (i === 4) { this.sideLamps.push({ ...kerb, y: 0, yaw }); continue; } }
        if (kind) {
          this.props.push({ kind, ...kerb, y: 0, yaw, seed: rng() });
          const size = { tree: [0.6, 0.6, 0.6], bin: [0.4, 0.5, 0.4], bench: [0.9, 0.4, 0.4], kiosk: [0.6, 1.3, 0.6], shelter: [2, 1.3, 0.7], bollards: [1.3, 0.45, 0.12], hydrant: [0.25, 0.4, 0.25] }[kind];
          const across = side % 2 ? [size[2], size[0]] : [size[0], size[2]];
          this.boxes.push({ x: kerb.x, y: size[1], z: kerb.z, hx: across[0], hy: size[1], hz: across[1], kind: 'hidden' });
        }
        const bay = at(b.half + 1.35);
        const busy = [-5, -4, 3, 5].some((c) => Math.abs(bay.x - c * PITCH) < 9) || [-5, -4, 4, 5].some((r) => Math.abs(bay.z - r * PITCH) < 9);
        if (rng() < 0.42 && !busy && Math.abs(t) < 17 && i % 2 && clear(bay.x, bay.z, 3.2)) {
          this.parked.push({ position: new Vector3(bay.x, 0.75, bay.z), yaw: yaw + Math.PI / 2, kind: rng() < 0.2 ? 'van' : 'sedan', seed: rng() });
          this.boxes.push({ x: bay.x, y: 0.7, z: bay.z, hx: side % 2 ? 0.95 : 2.3, hy: 0.7, hz: side % 2 ? 2.3 : 0.95, kind: 'hidden' });
        }
      }
    }
  }
  makeLife(physics) {
    return new CityLife(physics, this, { pitch: PITCH, street: STREET });
  }

  buildVisuals(kit) {
    buildCity(kit);
  }
}
