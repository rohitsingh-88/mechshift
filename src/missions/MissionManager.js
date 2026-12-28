import { generateMission, MISSION_TYPES } from './MissionGenerator.js';

/** Runs one free-roam mission at a time. */
export class MissionManager {
  constructor(game) {
    this.game = game;
    this.current = null;
  }
  available() {
    return Object.entries(MISSION_TYPES).map(([type, title]) => ({ type, title }));
  }
  start(type) {
    this.clear();
    const m = generateMission(type, this.game.env, this.game.rng);
    m.targets.forEach((t, i) => Object.assign(t, { id: i, done: false, held: 0 }));
    m.timeLeft = m.time;
    this.current = m;
    this.game.events.emit('missionStart', m);
    return m;
  }
  clear() {
    if (this.current) this.game.events.emit('missionCleared', this.current);
    this.current = null;
  }
  get remaining() {
    return this.current ? this.current.targets.filter((t) => !t.done).length : 0;
  }
  /** The target the player should head for: next in order, or the nearest one left. */
  get focus() {
    const m = this.current;
    if (!m) return null;
    const left = m.targets.filter((t) => !t.done);
    if (m.ordered) return left[0] ?? null;
    const p = this.game.player.position;
    return left.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] ?? null;
  }

  step(dt) {
    const m = this.current;
    if (!m) return;
    m.timeLeft -= dt;
    const { player } = this.game, p = player.position;
    for (const t of m.targets) {
      if (t.done || !t.radius || (m.ordered && t !== this.focus)) continue;
      const inside = Math.hypot(t.x - p.x, (t.y - p.y) * (t.kind === 'ring' ? 1 : 0.4), t.z - p.z) < t.radius;
      if (!inside || (t.mode && player.mode !== t.mode)) { t.held = 0; continue; }
      t.held += dt;
      if (t.held >= (t.hold ?? 0)) this.#complete(t);
    }
    if (this.current && m.timeLeft <= 0) this.#end(false);
  }

  /** Melee hit at a point. Returns true if it struck a mission target. */
  strike(core, x, z, reach) {
    if (!core.isPlayer || !this.current) return false;
    for (const t of this.current.targets) {
      if (t.done || t.kind !== 'pylon' || Math.hypot(t.x - x, t.z - z) > reach) continue;
      t.health -= core.spec.power;
      this.game.events.emit('pylonHit', t);
      if (t.health <= 0) this.#complete(t);
      return true;
    }
    return false;
  }

  #complete(t) {
    t.done = true;
    this.game.events.emit('targetDone', t);
    if (this.remaining === 0) this.#end(true);
  }
  #end(success) {
    const m = this.current;
    this.game.events.emit('missionEnd', { mission: m, success, credits: success ? m.reward : 0 });
    this.clear();
  }
}
