import { BOT_HEIGHT } from '../utils/Constants.js';
import { clamp, damp, wrapAngle } from '../utils/MathUtils.js';
import { SURFACES } from '../physics/TerrainPhysics.js';

const JUMP_SPEED = 10.5;

/** Walking, running, jumping, dodging and melee. */
export class RobotController {
  constructor(stand, spec) {
    this.stand = stand;
    this.spec = spec;
    this.reset();
  }
  reset() {
    this.jumpTime = 0;
    this.airTime = 0;
    this.dodgeTime = 0;
    this.dodgeCooldown = 0;
    this.attackTime = 0;
    this.fallSpeed = 0;
    this.crouch = 0;
    this.stride = 0;
  }
  /** @returns {{landed?: number, jumped?: boolean, strike?: boolean, step?: boolean, dodged?: boolean}} */
  step(dt, input) {
    const { stand, spec } = this;
    const { body } = stand;
    const events = {};
    const v = body.linvel();

    // Input is relative to `heading` (the camera for players, the target direction for drivers).
    const fwd = input.throttle - input.brake, side = -input.steer;
    const amount = Math.min(1, Math.hypot(fwd, side));
    const grip = SURFACES[stand.surface];
    let vx = 0, vz = 0;
    if (amount > 0.05) {
      const dir = input.heading + Math.atan2(side, fwd);
      const speed = spec.run * (input.walk ? 0.35 : input.nitro ? 1.3 : 1) * amount * (1 - grip.drag * 0.5);
      vx = Math.sin(dir) * speed;
      vz = Math.cos(dir) * speed;
      stand.yaw += clamp(wrapAngle(dir - stand.yaw) * 9, -7, 7) * dt;
    }

    this.dodgeCooldown -= dt;
    if (input.dodge && this.dodgeCooldown <= 0 && stand.grounded) {
      this.dodgeTime = 0.34;
      this.dodgeCooldown = 0.9;
      const dir = amount > 0.05 ? Math.atan2(vx, vz) : stand.yaw + Math.PI / 2;
      this.dodgeDir = dir;
      events.dodged = true;
    }
    let accel = 42 * grip.grip;
    if (this.dodgeTime > 0) {
      this.dodgeTime -= dt;
      vx = Math.sin(this.dodgeDir) * 24;
      vz = Math.cos(this.dodgeDir) * 24;
      accel = 260;
    }

    if (this.attackTime > 0) {
      const before = this.attackTime;
      this.attackTime -= dt;
      if (before > 0.28 && this.attackTime <= 0.28) events.strike = true;
    } else if (input.attack) this.attackTime = 0.5;

    const wasGrounded = stand.grounded;
    this.jumpTime = Math.max(0, this.jumpTime - dt);
    if (input.jump && wasGrounded && this.jumpTime === 0) {
      body.setLinvel({ x: v.x, y: JUMP_SPEED, z: v.z }, true);
      this.jumpTime = 0.3;
      events.jumped = true;
    }
    if (!wasGrounded) this.fallSpeed = Math.max(0, -v.y);
    stand.step(dt, { height: BOT_HEIGHT - this.crouch * 0.35, vx, vz, accel, airborne: this.jumpTime > 0 });
    if (stand.grounded) {
      if (this.airTime > 0.2) {
        events.landed = this.fallSpeed;
        this.crouch = clamp(this.fallSpeed / 14, 0.2, 1);
      }
      this.airTime = 0;
      const s = Math.hypot(v.x, v.z);
      const before = Math.floor(this.stride);
      this.stride += (s / (2.2 + s * 0.16)) * dt;
      if (s > 1 && Math.floor(this.stride) !== before) events.step = true;
    } else this.airTime += dt;
    this.crouch = damp(this.crouch, 0, 6, dt);
    return events;
  }
}
