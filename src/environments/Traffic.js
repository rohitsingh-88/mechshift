import { Quaternion, Vector3 } from 'three';

const p = new Vector3(), q = new Quaternion(), UP = new Vector3(0, 1, 0);

/** Slow civilian haulers that share the road in free roam. Off during races. */
export class Traffic {
  constructor(physics, track, count = 7) {
    this.track = track;
    this.cars = Array.from({ length: count }, (_, i) => {
      const dir = i % 2 ? 1 : -1;
      return {
        body: physics.addKinematicBox({ x: 0, y: -50, z: 0, hx: 1.05, hy: 0.8, hz: 2.4 }),
        s: ((i + 0.6) / count) * track.length, dir, speed: 11 + (i % 3) * 2, position: new Vector3(0, -50, 0), yaw: 0,
      };
    });
    this.enabled = false;
  }
  step(dt) {
    for (const c of this.cars) {
      if (this.enabled) {
        c.s = this.track.wrap(c.s + c.dir * c.speed * dt);
        this.track.pointAt(c.s, c.dir * -this.track.half * 0.55, p);
        p.y += 1.05;
        c.yaw = this.track.yawAt(c.s) + (c.dir < 0 ? Math.PI : 0);
      } else p.set(0, -50, 0);
      c.position.copy(p);
      c.body.setNextKinematicTranslation(p);
      c.body.setNextKinematicRotation(q.setFromAxisAngle(UP, c.yaw));
    }
  }
}
