import { Quaternion, Vector3 } from 'three';
import { fbm, makeRng, smoothstep } from '../utils/MathUtils.js';
import { Track } from '../racing/Track.js';
import { Environment } from './Environment.js';
import { buildJungle } from './jungle/JungleScene.js';

export const riverX = (z) => 46 * Math.sin(z / 95);
const RADII = [285, 235, 300, 215, 280, 250, 270, 225, 305, 240, 300, 225];
const TRUNK = { giant: 1, broad: 0.42, slim: 0.3, palm: 0.32 }; // collision radius at scale 1
const FORD = 6, BRIDGE = 0; // control points where the trail meets the river

/** Jungle hills with a dirt trail, one ford, one bridge and the remains of an older machine age. */
export class VerdantWild extends Environment {
  id = 'verdant_wild';
  name = 'Verdant Wild';
  roadSurface = 'dirt';
  groundSurface = 'grass';
  look = {
    sky: { top: 0x3d7fa8, mid: 0xa5cfc8, horizon: 0xf1e6bd, stars: 0 },
    fog: { color: 0xa9c4ae, near: 70, far: 560 },
    sun: { color: 0xfff0c4, intensity: 3.3, dir: [-0.4, 0.75, 0.42] },
    hemi: { sky: 0xbfe0cf, ground: 0x4a5a30, intensity: 1.3 },
    ambience: 'jungle', headlights: false, exposure: 0.98,
  };
  trees = [];
  rocks = [];
  ruins = [];
  logs = [];

  constructor() {
    super();
    const rng = makeRng(33);
    const natural = (x, z) => {
      const hills = 3 + fbm(x * 0.009 + 5, z * 0.009, 4) * 30 + smoothstep(330, 460, Math.hypot(x, z)) * 34;
      const bank = smoothstep(9, 42, Math.abs(x - riverX(z)));
      return -2.6 + (hills + 2.6) * bank;
    };
    const n = RADII.length;
    const pts = RADII.map((r, i) => {
      const a = (i / n) * Math.PI * 2;
      const z = Math.cos(a) * r;
      const x = i === FORD || i === BRIDGE ? riverX(z) : Math.sin(a) * r;
      const y = i === FORD ? -0.42 : i === BRIDGE ? 7 : natural(x, z) * 0.72 + 1.5;
      return new Vector3(x, y, z);
    });
    // Control point 0 is the river bridge, so the start line sits on it
    const track = (this.track = new Track(pts, { width: 12 }));
    const L = track.length;
    this.addZone('bridge', L - 34, L);
    this.addZone('bridge', 0, 34);
    for (const side of [1, -1]) this.addWall(-40, 40, side, 'timber');
    for (const f of [0.2, 0.41, 0.72]) this.addZone('mud', L * f, L * f + 42);
    this.addRamp(L * 0.31, -2.4, { width: 4.4, height: 1.5 });
    this.addRamp(L * 0.62, 2.4, { width: 4.4, height: 1.7 });
    this.addRamp(L * 0.86, -2.4, { width: 4.4, height: 1.5 });
    this.addBoost(L * 0.15, 0);
    this.addBoost(L * 0.57, 0);
    this.addBoost(L * 0.93, 0);

    // The trail follows the broad hills; gullies and knolls are added to the ground beside it
    const rugged = (x, z) => {
      const ridge = 1 - Math.abs(fbm(x * 0.021 + 40, z * 0.021, 3) * 2 - 1);
      return natural(x, z) + ((ridge - 0.72) * 9 + (fbm(x * 0.055, z * 0.055 + 9, 2) - 0.5) * 3.2) * smoothstep(22, 60, Math.abs(x - riverX(z)));
    };
    this.buildTerrain(940, 188, rugged, 20);
    this.#buildRuins(rng);

    this.#plant(makeRng(71));
    for (const t of this.trees) if (TRUNK[t.kind]) this.cylinders.push({ x: t.x, y: t.y, z: t.z, r: TRUNK[t.kind] * t.scale, h: 7 });
    for (const r of this.rocks) if (r.scale > 0.9) this.cylinders.push({ x: r.x, y: r.y - 1, z: r.z, r: r.scale * 0.85, h: r.scale * 1.4 + 1 });
    for (const l of this.logs) this.boxes.push({ x: l.x, y: l.y, z: l.z, hx: l.r * 0.8, hy: l.r * 0.8, hz: l.length / 2, q: l.q, kind: 'log' });
  }

  riverAt(z) {
    return riverX(z);
  }

  /**
   * Plants grow where they would: giants on flat rich ground, palms near water, ferns in shade.
   * Each species keeps its own spacing, tallest first.
   */
  #plant(rng) {
    const { track } = this, taken = new Map(), key = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    const crowded = (x, z, r) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
        for (const o of taken.get(key(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(o.x - x, o.z - z) < (r + o.r) / 2) return true;
      return false;
    };
    const grow = (tries, spacing, clear, chance, make) => {
      for (let i = 0; i < tries; i++) {
        const x = rng.range(-445, 445), z = rng.range(-445, 445), y = this.groundAt(x, z), size = rng();
        const near = track.nearXZ(x, z, 40);
        if (y < 0.6 || (near && near.dist < track.half + clear) || this.ruins.some((r) => Math.hypot(r.x - x, r.z - z) < 26)) continue;
        const slope = Math.hypot(this.groundAt(x + 2, z) - y, this.groundAt(x, z + 2) - y) / 2;
        const site = { rich: fbm(x * 0.014, z * 0.014, 2), damp: Math.exp(-Math.abs(x - riverX(z)) / 45), slope };
        if (rng() > chance(site) || (spacing && crowded(x, z, spacing))) continue;
        if (spacing) { const k = key(x, z); if (!taken.has(k)) taken.set(k, []); taken.get(k).push({ x, z, r: spacing }); }
        make({ x, y: y - 0.2, z, yaw: rng() * 6.28, tilt: rng.range(-0.05, 0.05) }, size, site);
      }
    };
    const plant = (kind, lo, hi) => (at, size) => this.trees.push({ ...at, kind, scale: lo + (hi - lo) * size });
    grow(5200, 8, 6.5, (s) => (s.slope > 0.55 ? 0 : s.rich * 1.3 - 0.2), plant('giant', 0.75, 1.15));
    grow(6000, 5.2, 4, (s) => (s.slope > 0.8 ? 0.05 : s.rich * 1.5 - 0.3), plant('broad', 0.75, 1.35));
    grow(3600, 4, 4, (s) => (s.slope > 0.8 ? 0 : s.damp + 0.12), plant('palm', 0.75, 1.2));
    grow(4200, 3.6, 4, (s) => (s.slope > 0.9 ? 0 : 0.7 - Math.abs(s.rich - 0.45) * 2), plant('slim', 0.65, 1.15));
    grow(7000, 0, 2.6, (s) => s.rich * 1.1 + s.damp * 0.4 - s.slope * 0.3, plant('fern', 0.7, 1.5));
    grow(5200, 0, 3, (s) => 0.75 - s.slope * 0.5, plant('bush', 0.7, 1.7));
    grow(620, 2.4, 4, (s) => 0.4 + s.slope, ({ x, y, z, yaw }, size) => this.rocks.push({ x, y: y + 0.2, z, yaw, scale: 0.5 + size ** 2 * 2.3 }));
    // Fallen trunks lie along the ground, away from the racing surface
    grow(420, 6, 9, (s) => (s.slope > 0.4 ? 0 : s.rich * 0.7), ({ x, z, yaw }, size) => {
      const length = 5 + size * 6, r = 0.35 + size * 0.35, dx = Math.sin(yaw) * length / 2, dz = Math.cos(yaw) * length / 2;
      const a = new Vector3(x - dx, 0, z - dz), b = new Vector3(x + dx, 0, z + dz);
      a.y = this.groundAt(a.x, a.z); b.y = this.groundAt(b.x, b.z);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      this.logs.push({ x, y: Math.max(mid.y, this.groundAt(x, z)) + r * 0.7, z, r, length, q: new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), b.sub(a).normalize()) });
    });
  }

  /** Three broken gate rings; the one by the river bend is well off the trail. */
  #buildRuins(rng) {
    const places = [['the Sunken Gate', 95, 40], ['the Moss Engine', -120, -60], ['the Silent Ring', -60, 110]];
    for (const [name, x, z] of places) {
      const y = this.groundAt(x, z);
      const yaw = rng() * Math.PI;
      this.ruins.push({ x, y, z, yaw });
      this.landmarks.push({ name, x, y, z });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.3, r = 17;
        const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, h = rng.range(2.5, 9);
        const py = this.groundAt(px, pz) - 1;
        this.boxes.push({ x: px, y: py + h / 2, z: pz, hx: 1.1, hy: h / 2, hz: 1.1, kind: 'ruin' });
      }
    }
  }

  surfaceAt(x, z, y) {
    return y < 0 ? 'water' : 'grass';
  }
  roadSurfaceAt(x, z, y) {
    if (y < -0.02) return 'water';
    const near = this.track.nearXZ(x, z, 24);
    return near && this.track.zoneAt(near.index * this.track.spacing, 'mud') ? 'mud' : 'dirt';
  }

  buildVisuals(kit) {
    const finish = buildJungle(kit);
    kit.bridges({ pillars: [], color: 0x6b4d31 });
    kit.walls();
    kit.ruins(this.ruins);
    kit.gantry('VERDANT WILD');
    finish();
  }
}
