import { Quaternion, Vector3 } from 'three';
import { clamp, damp, approach } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { SURFACES, bumpAt } from './TerrainPhysics.js';

export const WHEEL_RADIUS = 0.38;
const REST = 0.66; // spring length with no load (hardpoint to wheel centre)
const HARDPOINT_Y = 0.2;
const SPRING = 46000;
const DAMPER = 3700;
const TYRE_MU = 1.55;
const WHEELBASE = 2.8;

const q = new Quaternion();
const up = new Vector3(), fwd = new Vector3(), left = new Vector3();
const wFwd = new Vector3(), wLeft = new Vector3(), n = new Vector3();
const p = new Vector3(), r = new Vector3(), v = new Vector3(), f = new Vector3();
const lin = new Vector3(), ang = new Vector3(), com = new Vector3();

/**
 * Raycast vehicle. Each wheel is a sprung ray; the spring load feeds a tyre
 * friction limit shared between driving, braking and cornering.
 * Axes: +Z forward, +Y up, +X left.
 */
export class VehiclePhysics {
  constructor(physics, body, spec) {
    this.physics = physics;
    this.body = body;
    this.spec = spec;
    this.wheels = [
      { x: 0.86, z: 1.42, front: true },
      { x: -0.86, z: 1.42, front: true },
      { x: 0.86, z: -1.38, front: false },
      { x: -0.86, z: -1.38, front: false },
    ].map((w) => ({ ...w, length: REST, compression: 0, contact: false, spin: 0, slip: 0, surface: 'asphalt', hit: new Vector3() }));
    this.steer = 0;
    this.rearGrip = 1;
    this.reset();
  }

  reset() {
    this.speed = 0; // signed forward speed
    this.slipAngle = 0;
    this.drifting = false;
    this.airTime = 0;
    this.grounded = 0;
    this.surface = 'asphalt';
    this.steer = 0;
    this.rearGrip = 1;
    for (const w of this.wheels) {
      w.compression = 0;
      w.length = REST;
    }
  }

  /** @returns landing speed (m/s) when the car touches down after a jump, otherwise 0 */
  step(dt, input, nitro) {
    const { body, spec, physics } = this;
    q.copy(body.rotation());
    up.set(0, 1, 0).applyQuaternion(q);
    fwd.set(0, 0, 1).applyQuaternion(q);
    left.set(1, 0, 0).applyQuaternion(q);
    lin.copy(body.linvel());
    ang.copy(body.angvel());
    com.copy(body.worldCom());
    const pos = body.translation();
    const speed = (this.speed = lin.dot(fwd));
    const abs = Math.abs(speed);
    const verticalBefore = lin.y;

    const surf = SURFACES[this.surface];
    const mu = TYRE_MU * spec.grip;

    // Steering is limited to about what the tyres can hold at this speed.
    const maxSteer = Math.min(0.58, Math.atan((WHEELBASE * mu * surf.grip * GRAVITY * 1.15) / Math.max(speed * speed, 1)) + 0.03);
    this.steer = approach(this.steer, -input.steer * maxSteer, dt * (Math.abs(input.steer) < 0.1 ? 4.5 : 3.2));

    this.slipAngle = abs > 4 ? Math.atan2(lin.dot(left), abs) : 0;
    this.drifting = this.grounded > 1 && abs > 9 && Math.abs(this.slipAngle) > 0.16;
    const rearTarget = input.handbrake ? 0.42 : this.drifting && input.throttle > 0.3 && Math.abs(input.steer) > 0.2 ? 0.74 : 1;
    this.rearGrip = damp(this.rearGrip, rearTarget, input.handbrake ? 14 : 3, dt);

    // Engine: strong low down, fading to nothing at top speed.
    const top = spec.topSpeed * (nitro ? 1.28 : 1);
    let drive = 0, brake = 0;
    if (input.throttle > 0) {
      if (speed < -1) brake = input.throttle;
      else drive = input.throttle * spec.accel * (nitro ? 1.75 : 1) * clamp(1 - Math.max(speed / top, 0) ** 2.2, -0.4, 1);
    }
    if (input.brake > 0) {
      if (speed > 1) brake = Math.max(brake, input.brake);
      else drive = -input.brake * spec.accel * 0.55 * clamp(1 + speed / 14, 0, 1);
    }
    const coasting = input.throttle === 0 && input.brake === 0;

    const wasAirborne = this.airTime;
    let contacts = 0, frontSurface = null;
    const quarter = spec.mass / 4;
    for (const w of this.wheels) {
      p.set(w.x, HARDPOINT_Y, w.z).applyQuaternion(q).add(pos);
      // Only fixed ground carries the springs: another car's roof would push us up without being pushed down
      const hit = physics.raycast(p.x, p.y, p.z, -up.x, -up.y, -up.z, REST + WHEEL_RADIUS, body, true);
      if (!hit || hit.normal.y < 0.25) {
        w.contact = false;
        w.compression = 0;
        w.length = approach(w.length, REST, dt * 1.6);
        w.spin += ((input.handbrake && !w.front ? 0 : speed) / WHEEL_RADIUS) * dt;
        w.slip = 0;
        continue;
      }
      contacts++;
      w.contact = true;
      w.surface = hit.surface;
      frontSurface ??= hit.surface;
      const s = SURFACES[hit.surface];
      n.copy(hit.normal);
      w.hit.copy(p).addScaledVector(up, -hit.distance);
      const dist = hit.distance - WHEEL_RADIUS - (abs > 2 ? bumpAt(w.hit.x, w.hit.z, s.rough) : 0);
      const compression = clamp(REST - dist, 0, 0.5);
      const rate = clamp((compression - w.compression) / dt, -6, 6);
      w.compression = compression;
      w.length = REST - compression;
      let load = SPRING * compression + DAMPER * rate;
      if (compression > 0.26) load += (compression - 0.26) * 160000; // bump stop
      load = clamp(load, 0, spec.mass * GRAVITY * 3.2);

      // Velocity of the contact patch
      r.copy(w.hit).sub(com);
      v.crossVectors(ang, r).add(lin);

      const a = w.front ? this.steer : 0;
      wFwd.copy(fwd).multiplyScalar(Math.cos(a)).addScaledVector(left, Math.sin(a));
      wFwd.addScaledVector(n, -wFwd.dot(n)).normalize();
      wLeft.crossVectors(n, wFwd);
      const vLong = v.dot(wFwd), vLat = v.dot(wLeft);

      const limit = load * mu * s.grip * (w.front ? 1 : 1.06 * this.rearGrip);
      let fLong = drive * spec.mass * (w.front ? 0.2 : 0.3) * (0.45 + 0.55 * s.grip);
      let stop = brake * spec.mass * GRAVITY * 1.25 * (w.front ? 0.3 : 0.2) * s.grip;
      if (input.handbrake && !w.front) stop = Math.max(stop, limit * 0.55);
      if (coasting && abs < 1.5) stop = Math.max(stop, limit * 0.3);
      stop += load * (s.drag + (coasting ? 0.035 : 0));
      fLong -= clamp(vLong * quarter / dt, -stop, stop);
      let fLat = (-vLat * quarter * 0.42) / dt;

      // Friction circle: whatever is spent sideways is not available for drive.
      const want = Math.hypot(fLong, fLat);
      w.slip = want > limit ? clamp((want / limit - 1) * 0.35, 0, 1) * clamp(abs / 8, 0, 1) : 0;
      if (want > limit) {
        const k = (limit / want) * 0.94;
        fLong *= k;
        fLat *= k;
      }

      f.copy(n).multiplyScalar(load * dt);
      body.applyImpulseAtPoint(f, w.hit, true);
      // Tyre force acts partway up towards the centre of mass: some body roll and pitch, no rollovers.
      f.copy(wFwd).multiplyScalar(fLong * dt).addScaledVector(wLeft, fLat * dt);
      p.copy(w.hit).addScaledVector(up, Math.max(0, r.dot(up) * -0.62));
      body.applyImpulseAtPoint(f, p, true);

      const locked = input.handbrake && !w.front;
      w.spin += ((locked ? 0 : vLong) / WHEEL_RADIUS) * dt + (nitro && !w.front ? 0.15 : 0);
    }
    this.grounded = contacts;
    if (frontSurface) this.surface = frontSurface;

    // Air resistance and downforce
    const vLen = lin.length();
    f.copy(lin).multiplyScalar(-0.42 * vLen * dt);
    if (contacts > 0) f.addScaledVector(up, -0.9 * vLen * vLen * dt);
    body.applyImpulse(f, true);

    if (contacts === 0) {
      this.airTime += dt;
      // Gentle air control plus self-righting so jumps end wheels-down.
      n.crossVectors(up, r.set(0, 1, 0));
      const I = spec.mass;
      f.copy(n).multiplyScalar(I * 9 * dt);
      f.addScaledVector(left, (input.throttle - input.brake) * I * 0.25 * dt);
      f.addScaledVector(up, -input.steer * I * 0.7 * dt);
      f.addScaledVector(ang, -I * 3.4 * dt);
      body.applyTorqueImpulse(f, true);
    } else {
      this.airTime = 0;
      f.copy(up).multiplyScalar(-ang.dot(up) * spec.mass * (input.handbrake ? 0.25 : 0.8) * dt);
      if (contacts < 3 && up.y < 0.85) {
        // Two wheels up, usually from leaning on another car: roll back down instead of tipping over
        n.crossVectors(up, r.set(0, 1, 0));
        f.addScaledVector(fwd, (n.dot(fwd) * 16 - ang.dot(fwd) * 3) * spec.mass * dt);
      }
      body.applyTorqueImpulse(f, true);
    }
    return contacts > 0 && wasAirborne > 0.25 ? Math.max(0, -verticalBefore) : 0;
  }

  get upright() {
    q.copy(this.body.rotation());
    return up.set(0, 1, 0).applyQuaternion(q).y;
  }
}
