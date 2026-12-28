/**
 * Turns Rapier contact forces into damage and impact events.
 * Suspension carries the car, so any strong chassis contact is a real hit.
 */
export class CollisionSystem {
  constructor(game) {
    this.game = game;
    this.broken = [];
  }
  /** Smash a loose object for good. The view turns it into flying pieces. */
  shatter(loose, core) {
    if (loose.broken) return;
    loose.broken = true;
    this.game.events.emit('shattered', { loose, core, position: { ...loose.body.translation() } });
    this.broken.push(loose);
  }
  update() {
    const { physics, events } = this.game;
    physics.queue.drainContactForceEvents((e) => {
      const force = e.totalForceMagnitude();
      const a = physics.owners.get(e.collider1());
      const b = physics.owners.get(e.collider2());
      const dir = e.maxForceDirection();
      const core = a?.isShiftcore ? a : b, loose = core === a ? b : a;
      // `core.velocity` is still the speed from before this step
      if (core?.isShiftcore && loose?.breakAt && !loose.broken && core.velocity.length() > loose.breakAt) this.shatter(loose, core);
      for (const core of [a, b]) {
        if (!core?.isShiftcore || core.impactCooldown > 0 || core.mode !== 'vehicle') continue;
        const strength = force / (core.spec.mass * 60); // roughly the speed lost, in m/s
        // Vertical hits are landings; the controllers report those themselves.
        if (strength < 1.2 || Math.abs(dir.y) > 0.8 * Math.hypot(dir.x, dir.y, dir.z)) continue;
        core.impactCooldown = 0.25;
        core.takeDamage(Math.min(30, (strength - 1) * 2.2));
        events.emit('impact', { core, strength, position: core.position });
      }
    });
    physics.queue.drainCollisionEvents(() => {});
    // Bodies may only go once the event queue is empty
    for (const o of this.broken) physics.removeBody(o.body);
    this.broken.length = 0;
  }
}
