import { Quaternion, Vector3 } from 'three';
import { approach, clamp } from '../utils/MathUtils.js';

const UP = new Vector3(0, 1, 0);
const q = new Quaternion(), tilt = new Quaternion(), n = new Vector3();

/**
 * Holds a body upright at a chosen height above the ground, like an active leg.
 * Shared by the robot and by the transformation itself, so physics never lets go mid-shift.
 */
export class StandController {
  constructor(physics, body) {
    this.physics = physics;
    this.body = body;
    this.yaw = 0;
    this.grounded = false;
    this.surface = 'asphalt';
    this.normal = new Vector3(0, 1, 0);
  }

  /**
   * @param o.height   target distance from body origin to ground
   * @param o.vx,o.vz  wanted horizontal velocity
   * @param o.accel    how fast velocity may change (m/s^2)
   * @param o.airborne true while a jump is still rising: do not stick to the ground
   * @param o.lean     0..1, how much to follow the ground slope (vehicle end of a transformation)
   */
  step(dt, { height, vx, vz, accel, airborne = false, lean = 0, blend = 1 }) {
    const { body, physics } = this;
    const p = body.translation(), v = body.linvel();
    const hit = physics.raycast(p.x, p.y, p.z, 0, -1, 0, height + 0.9, body);
    const ok = hit && hit.normal.y > 0.5 && !airborne;
    this.grounded = !!ok && hit.distance < height + 0.35;
    let vy = v.y;
    if (this.grounded) {
      this.surface = hit.surface;
      this.normal.copy(hit.normal);
      // Follow the slope, plus a spring towards the target height
      const slope = -(v.x * hit.normal.x + v.z * hit.normal.z) / hit.normal.y;
      vy = slope + clamp((height - hit.distance) * 14, -7, 9);
    } else this.normal.set(0, 1, 0);
    const k = this.grounded ? 1 : 0.35;
    const dx = vx - v.x, dz = vz - v.z, len = Math.hypot(dx, dz);
    const step = len > 1e-4 ? approach(0, len, accel * k * dt) / len : 0;
    body.setLinvel({ x: v.x + dx * step, y: vy, z: v.z + dz * step }, true);

    q.setFromAxisAngle(UP, this.yaw);
    if (lean > 0) q.premultiply(tilt.setFromUnitVectors(UP, n.copy(UP).lerp(this.normal, lean).normalize()));
    if (blend < 1) q.copy(tilt.copy(body.rotation()).slerp(q, blend));
    body.setRotation(q, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
}
