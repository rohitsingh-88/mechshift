import { Vector3 } from 'three';
import { fbm, makeRng, smoothstep } from '../utils/MathUtils.js';
import { Track } from '../racing/Track.js';
import { Environment } from './Environment.js';
import { buildMountain } from './mountain.js';

const RADII = [430, 385, 470, 400, 500, 350, 425, 500, 545, 440, 360, 440, 500, 455];
const HEIGHTS = [5, 8, 17, 32, 45, 50, 45, 40, 46, 52, 41, 27, 13, 6];

export class TitanHighway extends Environment {
  id = 'titan_highway';
  name = 'Titan Highway';
  groundSurface = 'rock';
  look = {
    sky: { top: 0x2b5ea8, mid: 0x86aede, horizon: 0xf6cfa0, shade: 0x8ea6c8, clouds: 0.5, stars: 0 },
    fog: { color: 0xc3c4cc, near: 260, far: 1250 },
    sun: { color: 0xffdcae, intensity: 3.6, dir: [0.62, 0.46, 0.35] },
    hemi: { sky: 0xa9c8f0, ground: 0x7a6a55, intensity: 1.25 },
    ambience: 'wind', headlights: false, exposure: 0.95,
  };
  trees = [];
  raceEvents = ['rockfall'];
  rocks = [];
  crags = [];

  constructor() {
    super();
    const rng = makeRng(21);
    const n = RADII.length;
    const pts = RADII.map((r, i) => {
      const a = (i / n) * Math.PI * 2;
      return new Vector3(Math.sin(a) * r, HEIGHTS[i], Math.cos(a) * r);
    });
    const track = (this.track = new Track(pts, { width: 15, bank: 0.11 }));
    const L = track.length;

    this.addBranch({ from: L * 0.81, to: L * 0.903, half: 5, surface: 'dirt', name: 'the Goat Track', via: this.cutAcross(L * 0.81, L * 0.903, 0.55) });
    const mid = L * 0.52;
    this.addZone('bridge', mid - 78, mid + 78);
    this.addTunnel(L * 0.265, L * 0.315);
    this.addTunnel(L * 0.71, L * 0.75);
    for (const side of [1, -1]) {
      this.addWall(0, L * 0.265, side);
      this.addWall(L * 0.315, L * 0.71, side);
      this.addWall(L * 0.75, L, side);
    }
    for (const [f, lat] of [[0.045, 0], [0.2, -3], [0.43, 2], [0.6, 0], [0.84, 3], [0.95, 0]]) this.addBoost(L * f, lat);
    for (const [f, lat] of [[0.12, 4.4], [0.385, -4.4], [0.65, 4.4], [0.935, -4.4]]) this.addRamp(L * f, lat);
    this.addCrates(L * 0.23, 5.2, 6);
    this.addCrates(L * 0.775, -5.2, 6);
    this.addGap(mid - 9, 17, 1);
    this.addBlockade(L * 0.445);

    const c = track.pointAt(mid), len = Math.hypot(c.x, c.z), ux = c.x / len, uz = c.z / len;
    const natural = (x, z) => {
      const r = Math.hypot(x, z);
      const ridge = 1 - Math.abs(fbm(x * 0.0052 + 3, z * 0.0052 + 8, 5) * 2 - 1);
      let h = -8 + smoothstep(150, 640, r) * 92 + (ridge - 0.62) * 95 * smoothstep(120, 420, r) + fbm(x * 0.03, z * 0.03, 3) * 7;
      // Canyon under the bridge, running outwards from the lake
      const along = x * ux + z * uz, across = Math.abs(-x * uz + z * ux);
      if (along > 0) h -= 62 * Math.exp(-((across / 40) ** 2)) * smoothstep(120, 330, along);
      return Math.max(h, -14);
    };
    this.buildTerrain(1520, 152, natural, 46);

    this.addRoadside(makeRng(5), ['cone', 'sign', 'barrel', 'cone'], 90);
    const p = new Vector3();
    for (let s = mid - 52; s <= mid + 52; s += 26) {
      track.pointAt(s, 0, p);
      const g = this.groundAt(p.x, p.z);
      if (p.y - g > 5) this.pillars.push({ x: p.x, z: p.z, y: g - 1, h: p.y - g, yaw: track.yawAt(s) });
    }

    for (let i = 0; i < 5200; i++) {
      const x = rng.range(-720, 720), z = rng.range(-720, 720), y = this.groundAt(x, z);
      const near = track.nearXZ(x, z, 60);
      if (y < 3 || (near && near.dist < track.half + 6) || this.branches.some((b) => b.nearest(x, z).dist < b.half + 4)) continue;
      const steep = Math.abs(this.groundAt(x + 4, z) - y) + Math.abs(this.groundAt(x, z + 4) - y);
      if (steep < 4.4 && y < 82 && fbm(x * 0.011, z * 0.011, 2) > 0.42) this.trees.push({ x, y: y - 0.3, z, scale: rng.range(0.7, 1.5), kind: 'pine' });
      else if (steep < 6 && rng() < 0.12) this.rocks.push({ x, y, z, scale: rng.range(0.6, 3.2), yaw: rng() * 6 });
    }
    // Leafy woods on the lower, gentler ground, thickest beside the road
    const leafy = makeRng(77);
    for (let i = 0; i < 5200; i++) {
      const s = leafy() * L, side = leafy() < 0.5 ? 1 : -1, q = track.pointAt(s, side * (track.half + 6 + leafy() ** 1.7 * 120)), y = this.groundAt(q.x, q.z), near = track.nearXZ(q.x, q.z, 60);
      if (y < 3 || y > 74 || (near && near.dist < track.half + 6) || this.branches.some((b) => b.nearest(q.x, q.z).dist < b.half + 4)) continue;
      const steep = Math.abs(this.groundAt(q.x + 4, q.z) - y) + Math.abs(this.groundAt(q.x, q.z + 4) - y), grove = fbm(q.x * 0.014 + 5, q.z * 0.014, 2);
      if (steep > 4.6 || grove < 0.4 + leafy() * 0.22 || this.trees.some((t) => Math.abs(t.x - q.x) < 3.4 && Math.abs(t.z - q.z) < 3.4)) continue;
      const roll = leafy();
      this.trees.push({ x: q.x, y: y - 0.25, z: q.z, scale: leafy.range(0.65, 1.25), kind: roll < 0.42 ? 'oak' : roll < 0.68 ? 'birch' : 'pine' });
    }
    for (const t of this.trees) if (track.nearXZ(t.x, t.z, 45)) this.cylinders.push({ x: t.x, y: t.y, z: t.z, r: 0.35 * t.scale, h: 7 });
    for (const r of this.rocks) if (r.scale > 1) this.cylinders.push({ x: r.x, y: r.y - 1, z: r.z, r: r.scale * 0.85, h: r.scale * 1.5 + 1 });

    // Crags standing out of the steep slopes
    for (let i = 0; i < 2600 && this.crags.length < 260; i++) {
      const x = rng.range(-700, 700), z = rng.range(-700, 700), y = this.groundAt(x, z), scale = rng.range(2.5, 8), near = track.nearXZ(x, z, 60);
      const steep = Math.hypot(this.groundAt(x + 4, z) - y, this.groundAt(x, z + 4) - y) / 4;
      if (steep < 0.75 || steep > 1.25 || y < 0 || (near && near.dist < track.half + scale * 1.4 + 3) || this.branches.some((b) => b.nearest(x, z).dist < b.half + scale * 1.4 + 2)) continue;
      this.crags.push({ x, y, z, scale, yaw: rng() * 6.28, tilt: rng.range(-0.3, 0.3) });
      this.cylinders.push({ x, y: y - scale, z, r: scale * 0.8, h: scale * 1.7 });
    }

    this.landmarks = [0.06, 0.47, 0.88].map((f, i) => {
      const q = track.pointAt(L * f);
      return { name: ['the Lakeside Straight', 'the Canyon Span', 'the Old Relay'][i], x: q.x, y: q.y, z: q.z };
    });
  }

  surfaceAt(x, z, y) {
    if (this.branches.some((b) => b.nearest(x, z).dist < b.half + 1)) return 'dirt';
    return y > 104 ? 'snow' : 'rock';
  }

  buildVisuals(kit) {
    buildMountain(kit);
  }
}
