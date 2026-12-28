import { BOT_HEIGHT } from '../utils/Constants.js';
import { clamp, damp, wrapAngle } from '../utils/MathUtils.js';

const CEILING = 140;

/** Hover and forward flight in robot form. Gravity is off; thrust holds the body up. */
export class FlightController {
  constructor(stand, spec) {
    this.stand = stand;
    this.spec = spec;
    this.time = 0;
    this.altitude = 0;
  }
  start() {
    const { body } = this.stand;
    const v = body.linvel();
    body.setGravityScale(0, true);
    body.setLinvel({ x: v.x, y: 7, z: v.z }, true);
    this.time = 0;
  }
  stop() {
    this.stand.body.setGravityScale(1, true);
  }
  /** @returns true when the robot has touched down */
  step(dt, input) {
    const { stand, spec } = this;
    const { body, physics } = stand;
    this.time += dt;
    const v = body.linvel(), p = body.translation();
    const fwd = input.throttle - input.brake, side = -input.steer;
    const amount = Math.min(1, Math.hypot(fwd, side));
    const speed = spec.run * (input.nitro ? 3.4 : 2.1) * amount;
    const dir = input.heading + Math.atan2(side, fwd);
    if (amount > 0.05) stand.yaw += clamp(wrapAngle(dir - stand.yaw) * 5, -3.5, 3.5) * dt;
    let climb = (input.jump ? 13 : 0) - (input.descend ? 13 : 0);
    if (this.time < 0.6 && !input.descend) climb = Math.max(climb, 6);
    const hit = physics.raycast(p.x, p.y, p.z, 0, -1, 0, CEILING + 20, body);
    this.altitude = hit ? hit.distance - BOT_HEIGHT : CEILING;
    if (this.altitude > CEILING) climb = Math.min(climb, -4);
    if (this.altitude < 0.4 && climb >= 0) climb = Math.max(climb, 3);
    const landing = this.time > 0.6 && input.descend && this.altitude < 0.5;
    body.setLinvel({
      x: damp(v.x, amount > 0.05 ? Math.sin(dir) * speed : 0, 2.6, dt),
      y: damp(v.y, climb, 4, dt),
      z: damp(v.z, amount > 0.05 ? Math.cos(dir) * speed : 0, 2.6, dt),
    }, true);
    body.setRotation({ x: 0, y: Math.sin(stand.yaw / 2), z: 0, w: Math.cos(stand.yaw / 2) }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    return landing;
  }
}
