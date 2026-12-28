import { Quaternion, Vector3 } from 'three';
import { clamp } from '../utils/MathUtils.js';

const STEP = 1 / 30, LENGTH = 14;
const wheel = (w) => ({ length: w.length, spin: w.spin, contact: w.contact, slip: w.slip, surface: w.surface, front: w.front, hit: { ...w.hit } });
const goal = new Vector3(), look = new Vector3(), dir = new Vector3();

/** Remembers the last seconds of a race and plays them back from cameras beside the road. */
export class Replay {
  constructor(game) {
    this.game = game;
    this.clear();
  }
  clear() {
    this.frames = [];
    this.clock = 0;
    this.time = 0;
    this.spot = null;
  }
  get ready() {
    return this.frames.length > 60;
  }
  record(dt) {
    this.clock += dt;
    if (this.clock < STEP) return;
    this.clock %= STEP;
    this.frames.push(new Map(this.game.cores.map((c) => [c, {
      position: c.position.clone(), rotation: c.rotation.clone(), velocity: c.velocity.clone(), mode: c.mode, health: c.health, nitroActive: c.nitroActive, boostTime: c.boostTime, stallTime: c.stallTime,
      transformer: { progress: c.transformer.progress, active: c.transformer.active }, stand: { grounded: c.stand.grounded, yaw: c.stand.yaw },
      robot: { stride: c.robot.stride, crouch: c.robot.crouch, attackTime: c.robot.attackTime, dodgeTime: c.robot.dodgeTime },
      vehicle: { wheels: c.vehicle.wheels.map(wheel), steer: c.vehicle.steer, grounded: c.vehicle.grounded, surface: c.vehicle.surface, speed: c.vehicle.speed },
    }])));
    if (this.frames.length > LENGTH / STEP) this.frames.shift();
  }
  /** Move on and return stand-ins that look like each machine did at that moment. */
  step(dt) {
    this.time = (this.time + dt) % ((this.frames.length - 1) * STEP);
    const k = this.time / STEP, i = Math.floor(k), t = k - i, a = this.frames[i], b = this.frames[i + 1] ?? a, out = new Map();
    for (const [core, was] of a) {
      const next = b.get(core) ?? was;
      out.set(core, Object.assign(Object.create(core), was, { position: new Vector3().lerpVectors(was.position, next.position, t), rotation: new Quaternion().slerpQuaternions(was.rotation, next.rotation, t) }));
    }
    return out;
  }
  /** Trackside camera: holds a spot, follows with a long lens, then cuts to the next. Returns true on a cut. */
  film(camera, target, dt) {
    const { env, physics } = this.game, { track } = env, p = target.position, near = track.nearest(p.x, p.y, p.z), n = Math.floor((near.s + 30) / 75), cut = this.spot?.n !== n;
    if (cut) {
      const s = track.wrap(n * 75 + 22), inside = track.zoneAt(s, 'tunnel'), side = n % 2 ? 1 : -1;
      const at = track.pointAt(s, side * (inside ? track.half - 0.6 : track.half + 2.6));
      at.y = Math.max(at.y, inside || track.zoneAt(s, 'bridge') ? at.y : env.groundAt(at.x, at.z)) + [1.3, 3.8, 2.2][((n % 3) + 3) % 3];
      this.spot = { n, at, look: p.clone() };
    }
    const { at } = this.spot;
    dir.copy(p).sub(at);
    const far = dir.length(), hit = physics.raycast(at.x, at.y, at.z, dir.x / far, dir.y / far, dir.z / far, far - 3);
    if (hit && !hit.collider.parent()) { // something is in the way: ride alongside instead
      const yaw = track.yawAt(near.s) + 2.5;
      goal.set(p.x + Math.sin(yaw) * 7, p.y + 1.5, p.z + Math.cos(yaw) * 7);
    } else goal.copy(at);
    camera.position.copy(goal);
    this.spot.look.lerp(p, cut ? 1 : 1 - Math.exp(-14 * dt));
    camera.up.set(0, 1, 0);
    camera.lookAt(look.copy(this.spot.look).setY(this.spot.look.y + 0.4));
    camera.fov = clamp((Math.atan(4.6 / Math.max(goal.distanceTo(p), 1)) * 360) / Math.PI, 11, 62);
    camera.updateProjectionMatrix();
    return cut;
  }
}
