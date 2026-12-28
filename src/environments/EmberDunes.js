import { Vector3 } from 'three';
import { fbm, makeRng, smoothstep } from '../utils/MathUtils.js';
import { Track } from '../racing/Track.js';
import { Environment } from './Environment.js';
import { buildDesert } from './desert.js';

const RADII = [470, 520, 400, 540, 560, 380, 300, 470, 590, 560, 430, 330, 500, 560];
const HEIGHTS = [6, 9, 14, 10, 7, 12, 18, 15, 8, 6, 11, 17, 12, 7];

/** Long, fast desert road with sand shortcuts, a rock arch and what is left of a drilling town. */
export class EmberDunes extends Environment {
  id = 'ember_dunes';
  name = 'Ember Dunes';
  groundSurface = 'sand';
  raceEvents = ['sandstorm'];
  look = {
    sky: { top: 0x3f6fa6, mid: 0xc9b190, horizon: 0xf3c98e, stars: 0 },
    fog: { color: 0xd9ae7a, near: 200, far: 1300 },
    sun: { color: 0xffd9a0, intensity: 3.7, dir: [-0.55, 0.42, 0.5] },
    hemi: { sky: 0xd8cdb8, ground: 0x9a6a3c, intensity: 1.15 },
    ambience: 'wind', headlights: false, exposure: 0.92,
  };
  storm = 0; // 0 clear, 1 full sandstorm
  stormTime = 0;
  rocks = [];
  mesas = [];
  derricks = [];
  shrubs = [];

  constructor() {
    super();
    const rng = makeRng(57), n = RADII.length;
    const track = (this.track = new Track(RADII.map((r, i) => {
      const a = (i / n) * Math.PI * 2;
      return new Vector3(Math.sin(a) * r, HEIGHTS[i], Math.cos(a) * r);
    }), { width: 17, bank: 0.1 }));
    const L = track.length;
    this.addBranch({ from: 90, to: 390, half: 6, surface: 'sand', name: 'the Dry Wash', via: this.cutAcross(90, 390, 0.8) });
    this.addBranch({ from: 2520, to: 2820, half: 6, surface: 'sand', name: 'the Salt Cut', via: this.cutAcross(2520, 2820, 0.85) });
    this.addTunnel(L * 0.548, L * 0.566);
    for (const [a, b] of [[0.13, 0.2], [0.36, 0.45], [0.6, 0.67]]) for (const side of [1, -1]) this.addWall(L * a, L * b, side);
    for (const [f, lat] of [[0.155, 0], [0.31, 3], [0.49, 0], [0.655, -3], [0.87, 0], [0.955, 2]]) this.addBoost(L * f, lat);
    for (const [f, lat, height] of [[0.215, 4.6, 2.2], [0.41, -4.6, 1.8], [0.7, 4.6, 2.2], [0.91, 0, 1.6]]) this.addRamp(L * f, lat, { width: 6, length: 13, height });
    this.addBlockade(L * 0.32);
    this.addCrates(L * 0.47, 5.6, 6);

    const natural = (x, z) => {
      // Dunes: long slopes facing the wind and short steep faces behind, on slow swells
      const u = x * 0.8 + z * 0.6 + fbm(x * 0.006, z * 0.006, 2) * 150, phase = (u / 88) % 1, k = phase < 0 ? phase + 1 : phase;
      const crest = k < 0.72 ? smoothstep(0, 0.72, k) : 1 - smoothstep(0.72, 1, k);
      const size = 3 + 13 * fbm(x * 0.004 + 9, z * 0.004, 2) * smoothstep(0.35, 0.6, fbm(x * 0.0035, z * 0.0035 + 4, 2));
      const r = Math.hypot(x, z);
      return 1 + fbm(x * 0.0045, z * 0.0045 + 2, 3) * 16 + crest * size + smoothstep(620, 760, r) * 46;
    };
    this.buildTerrain(1560, 156, natural, 38);
    this.addRoadside(makeRng(9), ['barrel', 'sign', 'cone', 'barrel'], 85);

    const clear = (x, z, r) => {
      const near = track.nearXZ(x, z, r + 40);
      return (!near || near.dist > track.half + r) && this.branches.every((b) => b.nearest(x, z).dist > b.half + r);
    };
    // Mesas and pillars of rock: solid, and big enough to steer by
    for (let i = 0; i < 260 && this.mesas.length < 46; i++) {
      const x = rng.range(-720, 720), z = rng.range(-720, 720), r = rng() < 0.35 ? rng.range(22, 46) : rng.range(6, 15);
      if (!clear(x, z, r + 9) || this.mesas.some((m) => Math.hypot(m.x - x, m.z - z) < m.r + r + 12)) continue;
      const y = this.groundAt(x, z) - 3, h = r > 20 ? rng.range(26, 58) : rng.range(12, 34);
      this.mesas.push({ x, y, z, r, h, seed: rng() * 100, yaw: rng() * 6.28 });
      this.cylinders.push({ x, y, z, r: r * 0.92, h });
    }
    for (let i = 0; i < 900 && this.rocks.length < 330; i++) {
      const x = rng.range(-700, 700), z = rng.range(-700, 700), scale = 0.4 + rng() ** 3 * 3;
      if (!clear(x, z, 4 + scale)) continue;
      const y = this.groundAt(x, z);
      this.rocks.push({ x, y, z, scale, yaw: rng() * 6.28 });
      if (scale > 0.9) this.cylinders.push({ x, y: y - 1, z, r: scale * 0.85, h: scale * 1.4 + 1 });
    }
    for (let i = 0; i < 2600; i++) {
      const x = rng.range(-680, 680), z = rng.range(-680, 680);
      if (fbm(x * 0.02, z * 0.02, 2) > 0.52 && clear(x, z, 2)) this.shrubs.push({ x, y: this.groundAt(x, z) - 0.05, z, yaw: rng() * 6.28, scale: rng.range(0.5, 1.3) });
    }
    // The drilling town: derricks, tanks and sheds in loose groups beside the road
    for (const [f, side] of [[0.25, 1], [0.34, -1], [0.5, 1], [0.8, -1], [0.93, 1]]) for (let i = 0; i < 5; i++) {
      const p = track.pointAt(L * f + rng.range(-55, 55), side * rng.range(track.half + 22, track.half + 70)), kind = ['derrick', 'tank', 'shed', 'tank', 'shed'][i], r = kind === 'derrick' ? 5 : 7;
      if (!clear(p.x, p.z, r + 5) || this.derricks.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < 16)) continue;
      const d = { kind, x: p.x, y: this.groundAt(p.x, p.z) - 0.6, z: p.z, yaw: rng() * 6.28, seed: rng() };
      this.derricks.push(d);
      const h = kind === 'derrick' ? 26 : kind === 'tank' ? 7 : 5;
      this.cylinders.push({ x: d.x, y: d.y, z: d.z, r: kind === 'derrick' ? 3.4 : 5, h });
    }
    this.landmarks = [['the Glass Flats', 0.05], ['the Broken Derricks', 0.5], ['the Red Arch', 0.557]].map(([name, f]) => ({ name, ...track.pointAt(L * f) }));
  }

  surfaceAt() {
    return 'sand';
  }
  startEvent(name) {
    if (name !== 'sandstorm') return false;
    this.stormTime = 20;
    return true;
  }
  step(dt, cores) {
    this.stormTime = Math.max(0, this.stormTime - dt);
    this.storm = this.stormTime > 0 ? 1 : 0;
    if (this.storm) for (const c of cores) if (c.mode === 'vehicle' && !this.track.zoneAt(c.road.s, 'tunnel')) c.push(0.8, 0, 0.6, (1 + Math.sin(this.stormTime * 1.3)) * 0.9 * dt); // gusts from the side
  }

  buildVisuals(kit) {
    buildDesert(kit);
  }
}
