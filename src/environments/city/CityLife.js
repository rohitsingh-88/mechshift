import { Quaternion, Vector3 } from 'three';
import { clamp, damp, makeRng } from '../../utils/MathUtils.js';

const UP = new Vector3(0, 1, 0), q = new Quaternion();
const CYCLE = 26, GREEN = 10.5, AMBER = 2;

/** Which way may go at a crossing: 'green', 'amber' or 'red' for traffic along x or along z. */
export function signalAt(time, column, row, alongX) {
  const t = (time + (((column + row) % 3) + 3) * 4 + (alongX ? CYCLE / 2 : 0)) % CYCLE;
  return t < GREEN ? 'green' : t < GREEN + AMBER ? 'amber' : 'red';
}

/** Closed route round a rectangle of streets with rounded corners, sampled every metre. */
function ring(x0, z0, x1, z1, r, clockwise) {
  const pts = [], corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  corners.forEach(([cx, cz], i) => {
    const [px, pz] = corners[(i + 3) % 4], [nx, nz] = corners[(i + 1) % 4];
    const a = [Math.sign(px - cx), Math.sign(pz - cz)], b = [Math.sign(nx - cx), Math.sign(nz - cz)], n = Math.ceil((r * Math.PI) / 2);
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * (Math.PI / 2), u = r * (1 - Math.sin(t)), w = r * (1 - Math.cos(t));
      pts.push([cx + a[0] * u + b[0] * w, cz + a[1] * u + b[1] * w]);
    }
    const from = [cx + b[0] * r, cz + b[1] * r], to = [nx - b[0] * r, nz - b[1] * r], l = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (let d = 1; d < l; d++) pts.push([from[0] + b[0] * d, from[1] + b[1] * d]);
  });
  return clockwise ? pts : pts.reverse();
}

/** Everyday city life off the racing line: cars that obey the signals, and people who get out of the way. */
export class CityLife {
  constructor(physics, env, { pitch, street }) {
    const rng = makeRng(31), lane = street * 0.21;
    this.time = 0;
    this.pitch = pitch;
    this.loops = [];
    this.cars = [];
    for (const [c0, r0, c1, r1, n] of [[-4, -4, 3, 4, 9], [-5, -5, 5, 5, 8]]) for (const dir of [1, -1]) {
      const o = lane * dir, pts = ring(c0 * pitch + o, r0 * pitch + o, c1 * pitch - o, r1 * pitch - o, 8 + (dir < 0 ? lane * 2 : 0), dir > 0), stops = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], alongX = Math.abs(b[0] - a[0]) > 0.9;
        if (!alongX && Math.abs(b[1] - a[1]) < 0.9) continue;
        const pos = alongX ? a[0] : a[1], ahead = Math.sign(alongX ? b[0] - a[0] : b[1] - a[1]), line = pos + ahead * 15;
        if (Math.abs(line / pitch - Math.round(line / pitch)) * pitch < 0.5) stops.push({ at: i, alongX, column: Math.round((alongX ? line : a[0]) / pitch), row: Math.round((alongX ? a[1] : line) / pitch) });
      }
      const loop = { pts, stops, cars: [] };
      this.loops.push(loop);
      for (let i = 0; i < n; i++) {
        const car = { loop, s: ((i + rng() * 0.4) / n) * pts.length, v: 8, cruise: rng.range(9, 13), kind: rng() < 0.22 ? 'van' : 'sedan', seed: rng(), position: new Vector3(), yaw: 0, body: physics.addKinematicBox({ x: 0, y: -40, z: 0, hx: 0.95, hy: 0.7, hz: 2.3 }) };
        loop.cars.push(car);
        this.cars.push(car);
      }
    }
    // People keep to the stretches of pavement that the circuit does not touch
    this.people = [];
    for (const b of env.blocks) {
      const r = b.half - 1.9, free = (s) => { const p = this.#kerb(b, r, s); const near = env.track.nearXZ(p.x, p.z, 14); return !near || near.dist > env.track.half + 2.2; };
      const total = r * 8, walks = [];
      let from = null;
      for (let s = 0; s <= total; s += 1.5) {
        if (s < total && free(s)) from ??= s;
        else if (from !== null) { if (s - from > 14) walks.push([from, s - 1.5]); from = null; }
      }
      for (const [a, z] of walks) for (let i = 0, n = Math.round((z - a) / 46 + rng() * 0.9); i < n; i++)
        this.people.push({ b, r, a, z, s: rng.range(a, z), dir: rng() < 0.5 ? 1 : -1, speed: rng.range(1.1, 1.75), side: rng.range(-0.55, 0.55), dodge: 0, seed: rng(), position: new Vector3(), yaw: 0 });
    }
  }
  /** Point on the pavement round a block, `s` metres from its corner, facing along the walk. */
  #kerb(b, r, s) {
    const side = Math.min(3, Math.floor(s / (r * 2))), t = s - side * r * 2 - r;
    return [{ x: b.x + t, z: b.z - r, nx: 0, nz: 1, yaw: Math.PI / 2 }, { x: b.x + r, z: b.z + t, nx: -1, nz: 0, yaw: 0 }, { x: b.x - t, z: b.z + r, nx: 0, nz: -1, yaw: -Math.PI / 2 }, { x: b.x - r, z: b.z - t, nx: 1, nz: 0, yaw: Math.PI }][side];
  }
  step(dt, cores) {
    this.time += dt;
    for (const { pts, stops, cars } of this.loops) {
      const L = pts.length;
      cars.forEach((c, i) => {
        const ahead = cars[(i + 1) % cars.length];
        let gap = (ahead.s - c.s + L) % L - 6.5;
        for (const o of stops) {
          const d = (o.at - c.s + L) % L, light = signalAt(this.time, o.column, o.row, o.alongX);
          if (d < 45 && (light === 'red' || (light === 'amber' && d > 12))) gap = Math.min(gap, d);
        }
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        for (const core of cores) {
          const dx = core.position.x - c.position.x, dz = core.position.z - c.position.z, along = dx * fx + dz * fz;
          if (along > 0 && along < 26 && Math.abs(dx * fz - dz * fx) < 2.6 && core.position.y < 5) gap = Math.min(gap, along - 6);
        }
        const target = Math.min(c.cruise, Math.sqrt(Math.max(0, gap - 0.4) * 6));
        c.v = clamp(target, c.v - 9 * dt, c.v + 2.6 * dt);
        c.s = (c.s + c.v * dt) % L;
        const k = Math.floor(c.s), a = pts[k], b = pts[(k + 1) % L], far = pts[(k + 3) % L], t = c.s - k;
        c.position.set(a[0] + (b[0] - a[0]) * t, 0.75, a[1] + (b[1] - a[1]) * t);
        const yaw = Math.atan2(far[0] - a[0], far[1] - a[1]);
        c.yaw += Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw)) * Math.min(1, dt * 6);
        c.body.setNextKinematicTranslation(c.position);
        c.body.setNextKinematicRotation(q.setFromAxisAngle(UP, c.yaw));
      });
    }
    for (const p of this.people) {
      let fear = 0;
      for (const { position, velocity } of cores) {
        const dx = p.position.x - position.x, dz = p.position.z - position.z, d = Math.hypot(dx, dz);
        if (d < 15 && position.y < 6) fear = Math.max(fear, clamp((dx * velocity.x + dz * velocity.z) / (d + 0.1) / 7, 0, 1), d < 4 ? 0.8 : 0);
      }
      p.dodge = damp(p.dodge, fear, fear > p.dodge ? 9 : 1.2, dt);
      p.s += p.dir * p.speed * (1 + p.dodge) * dt;
      if (p.s > p.z || p.s < p.a) { p.dir = p.s > p.z ? -1 : 1; p.s = clamp(p.s, p.a, p.z); }
      const k = this.#kerb(p.b, p.r, p.s), inward = p.side + (1.05 - p.side) * p.dodge, yaw = k.yaw + (p.dir < 0 ? Math.PI : 0);
      p.position.set(k.x + k.nx * inward, 0.06, k.z + k.nz * inward);
      p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 5);
    }
  }
}
