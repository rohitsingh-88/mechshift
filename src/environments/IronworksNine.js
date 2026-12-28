import { Vector3 } from 'three';
import { makeRng } from '../utils/MathUtils.js';
import { Track } from '../racing/Track.js';
import { Environment } from './Environment.js';
import { buildIronworks } from './ironworks.js';

const ROUTE = [
  [-300, 0, -120], [-240, 0, -262], [-60, 0, -285], [140, 0, -280], [290, 0, -215], [325, 0, -50], [225, 5, 70], [75, 13, 72], [-70, 15, 10],
  [-195, 14, 50], [-255, 8, 170], [-150, 1, 280], [20, 0, 292], [140, 0, 190], [110, 0, 40], [70, 0, -110], [-60, 0, -165], [-190, 0, -40],
];

/** A steelworks that never stopped: multi-level road between furnaces, pipelines, cranes and stacked cargo. */
export class IronworksNine extends Environment {
  id = 'ironworks_nine';
  name = 'Ironworks Nine';
  floorSize = 900;
  groundSurface = 'concrete';
  raceEvents = ['steam_burst'];
  look = {
    sky: { top: 0x3a5068, mid: 0x9a8478, horizon: 0xf0a566, stars: 0 },
    fog: { color: 0x927866, near: 90, far: 700 },
    sun: { color: 0xffc391, intensity: 3.0, dir: [0.7, 0.36, -0.45] },
    hemi: { sky: 0xa9bbd0, ground: 0x6b5a4c, intensity: 2.1 },
    ambience: 'city', probes: 8, headlights: true, exposure: 1.12,
  };
  plant = []; // everything standing in the yards: { kind, x, z, yaw, w, d, h }
  spans = []; // structures that cross over the road: { kind, s, yaw }
  lamps = [];
  steam = []; // vents beside the road
  steamBurst = 0; // seconds left of a steam burst

  constructor() {
    super();
    const rng = makeRng(29);
    const track = (this.track = new Track(ROUTE.map(([x, y, z]) => new Vector3(x, y + 0.08, z)), { width: 15, bank: 0.08 }));
    for (let i = 0; i < track.count; i++) if (track.py[i] < 0.6) { // ground level is flat: no dips below the yard, no banking into it
      track.py[i] = Math.max(track.py[i], 0.08);
      track.ly[i] = 0;
    }
    const L = track.length, at = (x, y, z) => track.nearest(x, y, z).s;
    this.elevate(20, 24);
    this.addTunnel(at(70, 0, -110) + 8, at(-60, 0, -165) + 20);
    this.addGap(at(-70, 15, 10) - 8, 16, -1);
    this.addBlockade(at(-60, 0, -285) - 20);
    this.addBlockade(at(20, 0, 292) - 40);
    this.addBoost(at(140, 0, -280), 0);
    this.addBoost(at(225, 5, 70) + 40, 0);
    this.addBoost(at(-190, 0, -40), 0);
    this.addRamp(at(325, 0, -50) - 60, 4.2, { height: 1.8 });
    this.addRamp(at(140, 0, 190) - 10, -4.2, { height: 1.5 });
    this.addCrates(at(-240, 0, -262) + 30, 5, 6);
    this.addCrates(at(110, 0, 40) + 70, -5, 6);
    for (let s = 0; s < L; s += 8) {
      const k = track.curvature[track.index(s + 4)];
      if (Math.abs(k) > 0.009 && !track.zoneAt(s, 'bridge') && !track.zoneAt(s + 8, 'bridge')) this.addWall(s, s + 8, k > 0 ? -1 : 1, 'barrier');
    }
    this.addRoadside(makeRng(3), ['barrel', 'barrel', 'cone', 'barrier', 'sign'], 48);
    this.#fillYards(rng);
    // Pipe bridges and gantry cranes over ground-level straights
    let last = -99;
    for (let s = 40; s < L - 30; s += 6) {
      if (s - last < 62 || track.py[track.index(s)] > 0.6 || ['tunnel', 'bridge'].some((z) => track.zoneAt(s - 14, z) || track.zoneAt(s + 14, z)) || Math.abs(track.curvature[track.index(s)]) > 0.012) continue;
      const kind = ['pipes', 'crane', 'pipes', 'conveyor'][this.spans.length % 4], w = kind === 'crane' ? 21 : track.half + 3.2;
      const feet = [1, -1].map((k) => track.pointAt(s, k * w));
      const blocked = feet.some((p) => this.boxes.some((b) => b.kind !== 'barrier' && Math.abs(b.x - p.x) < b.hx + b.hz && Math.abs(b.z - p.z) < b.hx + b.hz) || track.nearXZ(p.x, p.z, track.half + 2.4));
      if (blocked) continue;
      last = s;
      const c = track.pointAt(s);
      this.spans.push({ kind, x: c.x, y: 0, z: c.z, yaw: track.yawAt(s), w, seed: rng() });
      for (const p of feet) this.boxes.push({ x: p.x, y: 4, z: p.z, hx: 0.7, hy: 4, hz: 0.7, kind: 'hidden' });
    }
    let side = 1;
    for (let s = 16; s < L; s += 36, side = -side) {
      if (track.zoneAt(s, 'tunnel')) continue;
      const p = track.pointAt(s, side * (track.half + 1.3));
      if (!track.nearXZ(p.x, p.z, track.half, (i) => Math.abs(track.delta(i * track.spacing, s)) < 60)) this.lamps.push({ x: p.x, y: p.y, z: p.z, yaw: track.yawAt(s) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
    }
    for (let i = 0; i < 9; i++) {
      const p = track.pointAt(((i + 0.5) / 9) * L, (i % 2 ? 1 : -1) * (track.half + 2.6));
      if (p.y < 1) this.steam.push({ x: p.x, y: 0, z: p.z });
    }
    this.landmarks = [['Furnace Row', -120, -210], ['the Container Port', 230, 200], ['the Assembly Yard', -330, 60]].map(([name, x, z]) => {
      const p = track.pointAt(track.nearest(x, 0, z).s);
      return { name, x: p.x, y: p.y, z: p.z };
    });
  }

  /** Buildings, tanks, stacks and cargo in every yard that is clear of the road. */
  #fillYards(rng) {
    const { track } = this, CELL = 34;
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      const x = i * CELL + rng.range(-4, 4), z = j * CELL + rng.range(-4, 4), far = Math.hypot(x, z), roll = rng();
      const cargo = x > 60 && z > 20, kind = far > 330 && roll < 0.55 ? 'hall' : cargo ? (roll < 0.72 ? 'cargo' : 'tank') : roll < 0.3 ? 'hall' : roll < 0.48 ? 'tank' : roll < 0.62 ? 'stack' : roll < 0.78 ? 'furnace' : roll < 0.92 ? 'cargo' : 'arm';
      const size = { hall: [13, 14], cargo: [12, 8], tank: [8, 8], stack: [4, 4], furnace: [9, 9], arm: [3, 3] }[kind];
      const near = track.nearXZ(x, z, 60), turn = Math.floor(rng() * 4) * (Math.PI / 2), [w, d] = turn % Math.PI > 0.1 ? [size[1], size[0]] : size;
      if (near && near.dist < Math.hypot(w, d) + track.half + 3) {
        // Too tight for a building: a robot arm still fits beside the road
        if (kind !== 'arm' && near.dist > track.half + 7 && rng() < 0.4) this.#place({ kind: 'arm', x, z, yaw: rng() * 6.28, w: 2, d: 2, h: 3, seed: rng() });
        continue;
      }
      const h = { hall: rng.range(12, 30), cargo: 2.6 * rng.int(1, 5), tank: rng.range(8, 17), stack: rng.range(38, 72), furnace: rng.range(24, 40), arm: 3 }[kind];
      this.#place({ kind, x, z, yaw: turn, w, d, h, seed: rng() });
    }
  }
  #place(o) {
    this.plant.push(o);
    this.boxes.push({ x: o.x, y: o.h / 2, z: o.z, hx: o.w, hy: o.h / 2, hz: o.d, kind: 'hidden' });
  }
  startEvent(name) {
    if (name !== 'steam_burst') return false;
    this.steamBurst = 9;
    return true;
  }
  step(dt, cores) {
    if (this.steamBurst <= 0) return;
    this.steamBurst -= dt;
    // Vents shove machines that pass close by towards the middle of the road
    for (const c of cores) for (const v of this.steam) {
      const dx = c.position.x - v.x, dz = c.position.z - v.z, d = Math.hypot(dx, dz);
      if (d < 7 && c.position.y < 4) c.push(dx / d, 0, dz / d, (7 - d) * 2.2 * dt);
    }
  }

  buildVisuals(kit) {
    buildIronworks(kit);
  }
}
