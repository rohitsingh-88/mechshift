import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { clamp, damp, smoothstep, wrapAngle } from '../utils/MathUtils.js';

export const CAMERA_MODES = ['chase', 'close', 'cockpit'];
const VIEWS = {
  chase: { car: [7.6, 2.5], bot: [9.2, 3.4] },
  close: { car: [5.7, 1.7], bot: [6.4, 2.6] },
};
const goal = new Vector3(), look = new Vector3(), dir = new Vector3(), q = new Quaternion();

/** Follow, first-person and cinematic views, with one continuous move between them. */
export class CameraManager {
  constructor(game) {
    this.game = game;
    this.camera = new PerspectiveCamera(62, innerWidth / innerHeight, 0.2, 2600);
    this.camera.layers.enable(1); // small detail that mirrors leave out
    this.mode = 'chase';
    this.yaw = 0;
    this.pitch = 0.1;
    this.lookIdle = 10; // seconds since the player last moved the view
    this.shake = 0;
    this.focus = new Vector3();
    this.distance = 8;
    this.fov = 62;
    this.snap = true;
    this.lookBack = false;
    this.jump = 0; // 0 on the ground, 1 in the middle of a big jump
    this.show = 0; // 0 driving view, 1 full transformation shot
    this.showHold = 0; // seconds the shot stays on after the last part locks
    this.showSide = 1;
  }
  cycle() {
    this.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length];
    return this.mode;
  }
  /** Mouse or stick movement, in radians. */
  turn(dx, dy) {
    this.yaw = wrapAngle(this.yaw - dx);
    this.pitch = clamp(this.pitch + dy, -0.45, 1.1);
    this.lookIdle = 0;
  }
  bump(amount) {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** @param pos,rot the smoothed pose being drawn this frame */
  update(dt, core, pos, rot, time) {
    const { camera } = this, p = core.transformer.progress;
    const vehicle = core.mode === 'vehicle';
    this.lookIdle += dt;
    // Swing back behind the machine once the player stops looking around
    const travel = core.speed > 3 ? Math.atan2(core.velocity.x, core.velocity.z) : core.yaw;
    let behind = vehicle && core.vehicle.speed > 3 ? core.yaw + clamp(wrapAngle(travel - core.yaw), -0.5, 0.5) * 0.6 : core.yaw;
    if (vehicle && core.vehicle.speed < -4) behind = core.yaw;
    if (this.snap) {
      this.yaw = behind;
      this.pitch = 0.1;
    } else if (this.lookIdle > (vehicle ? 1.2 : 2.5)) {
      const rate = vehicle ? 5.5 : core.speed > 2 ? 1.1 : 0;
      this.yaw += wrapAngle(behind - this.yaw) * (1 - Math.exp(-rate * dt));
      this.pitch = damp(this.pitch, vehicle ? 0.08 : 0.12, 2, dt);
    }
    const speed01 = clamp(core.speed / 75, 0, 1);
    const flying = vehicle && !core.transformer.active && core.vehicle.airTime > 0.3 && core.speed > 12;
    this.jump = this.snap ? 0 : damp(this.jump, flying ? 1 : 0, flying ? 2.6 : 3.4, dt);

    this.#transformShot(dt, core);

    if (this.mode === 'cockpit' && !core.transformer.active) {
      goal.set(0, vehicle ? 0.52 : 2.05, vehicle ? 0.5 : 0.45).applyQuaternion(rot).add(pos);
      camera.position.copy(goal);
      const yaw = this.yaw + (this.lookBack ? Math.PI : 0);
      dir.set(Math.sin(yaw) * Math.cos(this.pitch), -Math.sin(this.pitch - 0.08), Math.cos(yaw) * Math.cos(this.pitch));
      if (vehicle && this.lookIdle > 1.2) dir.set(0, -0.03, this.lookBack ? -1 : 1).applyQuaternion(rot);
      camera.up.set(0, 1, 0);
      if (vehicle) camera.up.applyQuaternion(rot);
      camera.lookAt(look.copy(goal).add(dir));
      this.fov = damp(this.fov, 74 + speed01 * 14, 4, dt);
      this.focus.copy(pos);
    } else {
      const view = VIEWS[this.mode] ?? VIEWS.chase, t = smoothstep(0, 1, p);
      let dist = view.car[0] + (view.bot[0] - view.car[0]) * t, height = view.car[1] + (view.bot[1] - view.car[1]) * t;
      let yaw = this.yaw + (this.lookBack ? Math.PI : 0), pitch = this.pitch;
      if (core.mode === 'flight') dist += 2.5;
      // Transformation: sweep round to the front corner, low and close, looking up as the robot rises
      const show = smoothstep(0, 1, this.show), racing = this.game.phase === 'race';
      yaw += show * this.showSide * (racing ? 0.8 : 2.15);
      dist += (5.6 + t * 2.4 - dist) * show * (racing ? 0.4 : 1);
      height += (1.15 - height) * show * (racing ? 0.4 : 1);
      pitch += (0.02 - pitch) * show;
      // Jumps: drop low, fall back and drift to the side so the height shows
      yaw += this.jump * 0.42;
      dist += this.jump * 3.2;
      height -= this.jump * 1.5;
      dist += (speed01 * 1.6 + (core.nitroActive ? 0.9 : 0)) * (1 - show);
      this.distance = this.snap ? dist : damp(this.distance, dist, 5, dt);
      // Follow height softly so suspension chatter never reaches the camera
      if (this.snap) this.focus.copy(pos);
      this.focus.x = pos.x;
      this.focus.z = pos.z;
      this.focus.y = damp(this.focus.y, pos.y, 11, dt);
      look.copy(this.focus);
      look.y += 0.75 + t * (0.7 - 0.95 * show);
      dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      goal.copy(look).addScaledVector(dir, this.distance);
      goal.y += height - 1.4;
      // Stay out of walls and hillsides
      dir.copy(goal).sub(look);
      const len = dir.length();
      dir.divideScalar(len);
      const hit = this.game.physics.raycast(look.x, look.y, look.z, dir.x, dir.y, dir.z, len + 0.4, core.body);
      if (hit && !hit.collider.parent()) goal.copy(look).addScaledVector(dir, Math.max(1.8, hit.distance - 0.4));
      camera.position.copy(goal);
      camera.up.set(0, 1, 0);
      look.addScaledVector(dir.set(Math.sin(yaw), 0, Math.cos(yaw)), (3 + speed01 * 4) * (1 - show));
      camera.lookAt(look);
      this.fov = damp(this.fov, 60 + speed01 * 17 + (core.nitroActive ? 7 : 0) + this.jump * 6 - show * 8, 4, dt);
    }
    this.shake = damp(this.shake, 0, 5, dt);
    const s = this.shake * 0.35 + (core.nitroActive ? 0.012 : 0) + speed01 ** 3 * 0.012;
    camera.position.x += Math.sin(time * 61) * s;
    camera.position.y += Math.sin(time * 73 + 1) * s;
    camera.rotateZ(Math.sin(time * 47) * s * 0.06);
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    this.snap = false;
  }

  /** Runs while the parts move and a moment longer, then hands the view back. Looking around cancels it. */
  #transformShot(dt, core) {
    const { active } = core.transformer;
    if (active && !this.showHold) { // take the side with more open space
      const { x, y, z } = core.position, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      const open = (k) => this.game.physics.raycast(x, y + 1, z, k * -c, 0, k * s, 9, core.body)?.distance ?? 9;
      const left = open(1), right = open(-1);
      this.showSide = left === right ? -this.showSide : left > right ? 1 : -1;
    }
    this.showHold = this.snap || this.lookIdle < 0.4 ? 0 : active ? 0.55 : Math.max(0, this.showHold - dt);
    const rate = this.showHold ? 1.5 : -0.95;
    this.show = this.snap ? 0 : clamp(this.show + rate * dt, 0, 1);
  }

  /** Slow orbit used on the results screen. */
  orbit(dt, pos, time, radius = 9, height = 2.6) {
    const a = time * 0.22;
    goal.set(pos.x + Math.sin(a) * radius, pos.y + height, pos.z + Math.cos(a) * radius);
    this.camera.position.lerp(goal, this.snap ? 1 : 1 - Math.exp(-2.5 * dt));
    this.camera.up.set(0, 1, 0);
    q.copy(this.camera.quaternion);
    this.camera.lookAt(look.set(pos.x, pos.y + 0.6, pos.z));
    if (!this.snap) this.camera.quaternion.slerpQuaternions(q, this.camera.quaternion.clone(), 1 - Math.exp(-6 * dt));
    this.fov = damp(this.fov, 48, 3, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.snap = false;
  }
}
