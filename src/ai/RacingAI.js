import { Vector3 } from 'three';
import { clamp, damp, wrapAngle } from '../utils/MathUtils.js';
import { GRAVITY } from '../utils/Constants.js';
import { SURFACES } from '../physics/TerrainPhysics.js';

export const STATES = [
  'IDLE', 'FOLLOWING_TRACK', 'ACCELERATING', 'BRAKING', 'OVERTAKING',
  'AVOIDING_OBSTACLE', 'USING_NITRO', 'TRANSFORMING', 'RECOVERING', 'FINISHED',
];

/** How each difficulty changes pace, corner speed and reaction delay. */
export const DIFFICULTY = {
  easy: { pace: 0.8, corner: 0.72, delay: 2.0 },
  normal: { pace: 0.92, corner: 0.86, delay: 1.0 },
  hard: { pace: 1.0, corner: 1.0, delay: 0.5 },
};

const target = new Vector3();
const JUMP_SPEED = 40; // plenty to clear a broken deck without sailing past the next bend

/**
 * Drives a Shiftcore through the same inputs a player has. A state machine decides
 * intent; steering is pure pursuit along the racing line.
 */
export class RacingAI {
  constructor(game, core, difficulty = 'normal') {
    this.game = game;
    this.core = core;
    this.traits = core.spec.ai;
    this.state = 'IDLE';
    this.stateTime = 0;
    this.limit = Infinity; // speed cap set by a ramp or a slower car ahead
    this.offset = 0; // sideways shift from the racing line
    this.wander = 0;
    this.stuckTime = 0;
    this.outTime = 0; // seconds spent beyond the edge of the road
    this.reverseTime = 0;
    this.recoveries = 0;
    this.clock = core.spec.ai.reaction;
    this.branch = null; // alternate route being taken
    this.considered = null; // the last one it made up its mind about
    this.vaultTo = null; // on foot until this distance, to get past a blockade
    this.waypoint = null; // optional { x, z } to drive to instead of the lap
    this.setDifficulty(difficulty);
  }

  setDifficulty(level) {
    this.difficulty = level;
    const d = DIFFICULTY[level], { spec } = this.core, { game } = this;
    const grip = SURFACES[game.env.roadSurface].grip * spec.grip;
    this.profile = game.env.track.speedProfile(
      1.55 * GRAVITY * grip * 0.74 * (this.traits.cornering * d.corner) ** 2, 8.5 * grip * d.corner, spec.topSpeed * 1.25);
    this.pace = d.pace;
    this.delay = this.traits.reaction * d.delay;
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    this.stateTime = 0;
  }

  /** Writes this tick's controls into core.input. */
  step(dt) {
    const { core, game } = this;
    this.stateTime += dt;
    const input = core.input;
    input.jump = input.attack = input.dodge = input.descend = input.handbrake = false;
    const racer = game.race.racerOf(core);

    if (racer?.finished) {
      this.setState('FINISHED');
      this.#cruise(input);
      return;
    }
    if (game.race.state === 'countdown' || core.stallTime > 0) {
      this.setState('IDLE');
      Object.assign(input, { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false });
      return;
    }
    if (core.transformer.active) {
      this.setState('TRANSFORMING');
      Object.assign(input, { throttle: 1, brake: 0, nitro: false });
      this.#steer(input, 12);
      return;
    }
    // Think at the driver's reaction rate; steer every tick.
    this.clock += dt;
    if (this.clock >= this.delay) {
      this.#think(racer, this.clock);
      this.clock = 0;
    }
    if (core.mode === 'vehicle') this.#drive(dt, input);
    else this.#run(input);
  }

  // --- decisions ------------------------------------------------------------

  #think(racer, elapsed) {
    const { core, game, traits } = this;
    const { track } = game.env;
    const v = core.vehicle.speed;

    // Configuration: match what the next gate requires, otherwise race as a vehicle.
    const gate = racer && game.race.nextGate(racer);
    let want = 'vehicle';
    if (gate?.mode && track.wrap(gate.s - core.road.s) < 26 + core.speed * 1.15) want = gate.mode;
    // Boxed in by barriers: stand up and climb over instead of reversing for a second try
    if (this.vaultTo !== null) {
      const left = track.delta(core.road.s, this.vaultTo);
      if (left < 0 || left > 90) this.vaultTo = null;
      else if (!gate?.mode) want = 'robot';
    } else if (this.stuckTime > 1 && core.mode === 'vehicle' && track.zoneAt(core.road.s, 'blockade')) this.vaultTo = track.wrap(core.road.s + 14);
    this.#chooseRoute(gate);
    if (core.mode !== want && !(want === 'vehicle' && this.waypoint?.mode === 'robot')) {
      if (core.requestMode(want) === null) return this.setState('TRANSFORMING');
    }

    // Stuck or facing the wrong way
    if (core.mode === 'vehicle' && core.speed < 2.5) this.stuckTime += elapsed;
    else this.stuckTime = Math.max(0, this.stuckTime - elapsed * 2);
    if (this.reverseTime > 0 || this.stuckTime > 1.3) {
      if (this.state !== 'RECOVERING') {
        this.setState('RECOVERING');
        this.recoveries++;
        this.reverseTime = 1.1;
      }
      if (this.stuckTime > 4 || (core.vehicle.upright < 0.3 && this.stuckTime > 1.5)) {
        game.resetCore(core);
        this.stuckTime = this.reverseTime = 0;
      }
      return;
    }
    // Landed on the wrong side of a barrier, or lost in the scenery
    this.outTime = !this.waypoint && !this.branch && Math.abs(core.road.lat) > track.half + 1.8 ? this.outTime + elapsed : 0;
    if (this.outTime > 3) {
      this.outTime = 0;
      this.recoveries++;
      return game.resetCore(core);
    }
    if (!this.branch && core.position.y < game.env.track.py[core.road.index] - 14) return game.resetCore(core);

    if (racer && game.race.missedGate(racer)) return game.resetCore(core, gate.s - 14);

    const plan = this.#planLine(elapsed);
    const goal = this.targetSpeed();
    const straight = this.#straightAhead(70 + v);
    const behind = this.game.player && racer && !core.isPlayer ? game.race.gapToPlayer(racer) : 0;
    // Aggressive drivers burn nitro early; tactical ones wait for a long straight or a chase.
    const reserve = 70 - traits.nitro * 50;
    const wantNitro = straight && v > 18 && v < goal - 6 && core.nitro > (this.state === 'USING_NITRO' ? 2 : reserve) && (traits.nitro > 0.6 || behind > 8 || core.nitro > 85);

    if (plan === 'obstacle') this.setState('AVOIDING_OBSTACLE');
    else if (wantNitro) this.setState('USING_NITRO');
    else if (v > goal + 1.5) this.setState('BRAKING');
    else if (plan === 'overtake') this.setState('OVERTAKING');
    else if (v < goal - 6) this.setState('ACCELERATING');
    else this.setState('FOLLOWING_TRACK');
  }

  /** Bold drivers gamble on shortcuts more often. The choice is made once, just before the turning. */
  #chooseRoute(gate) {
    const { core, game } = this, { track, branches } = game.env, { x, z } = core.position;
    if (this.branch) {
      const { d, dist } = this.branch.nearest(x, z);
      if (d > this.branch.length - 14 || dist > 25) this.branch = null;
      return;
    }
    for (const b of branches) {
      const ahead = track.delta(core.road.s, b.from);
      if (this.considered === b) { if (ahead < -30 || ahead > 120) this.considered = null; continue; }
      if (ahead < 5 || ahead > 60 || !game.race.active || gate?.mode) continue;
      this.considered = b;
      if (game.rng() < this.traits.risk * 0.7) this.branch = b;
    }
  }

  /** Chooses how far off the racing line to run. Returns why, if anything is in the way. */
  #planLine(elapsed) {
    const { core, game, traits } = this;
    const { track } = game.env;
    const s = core.road.s, v = Math.max(core.speed, 8);
    const line = track.line[track.index(s + v * 0.8)];
    let want = 0, reason = null;
    this.limit = Infinity;
    if (traits.erratic) {
      this.wander = clamp(this.wander + (game.rng() - 0.5) * elapsed * 9, -2.2, 2.2);
      want = this.wander;
    }
    const edge = track.half - 1.6;
    // Other machines
    for (const other of game.cores) {
      if (other === core) continue;
      const gap = track.delta(s, other.road.s);
      if (gap < 1 || gap > 10 + v * 0.7 || Math.abs(other.road.lat - core.road.lat) > 3.2) continue;
      if (core.speed < other.speed - 1) continue;
      // Right behind it: keep a car's length until there is room to pull out
      if (gap < 6 + v * 0.4 && Math.abs(other.road.lat - core.road.lat) < 2.1) this.limit = Math.min(this.limit, Math.max(6, other.speed + (gap - 7) * 0.8));
      const room = other.road.lat > 0 ? other.road.lat - 3.1 : other.road.lat + 3.1;
      want = clamp(room, -edge, edge) - line;
      reason = 'overtake';
    }
    for (const c of game.env.traffic.enabled ? game.env.traffic.cars : []) {
      const gap = track.delta(s, c.s);
      if (gap > 0 && gap < 14 + v * 1.4) {
        want = Math.sign(c.dir) * track.half * 0.45 - line;
        reason = 'obstacle';
      }
    }
    // Fixed things on the road: line up with ramps when bold, otherwise go round.
    for (const o of track.obstacles) {
      const gap = track.delta(s, o.s);
      if (gap < -o.length || gap > 18 + v * 1.5) continue;
      if (o.kind === 'gap' && traits.risk > 0.6 && v > 30) continue; // fast enough to jump it
      const lat = track.line[track.index(o.s)] + want;
      const clear = o.half + 1.7;
      if (Math.abs(lat - o.lat) > clear) continue;
      if (o.kind === 'ramp' && traits.risk > 0.6 && core.mode === 'vehicle') {
        want = o.lat - track.line[track.index(o.s)];
        this.limit = Math.min(this.limit, JUMP_SPEED);
      }
      else {
        const inward = o.lat > 0 ? o.lat - clear : o.lat + clear;
        want = inward - track.line[track.index(o.s)];
        reason = 'obstacle';
      }
    }
    // Rocks and crates that fell during the race
    for (const o of game.env.dropped) {
      const gap = track.delta(s, o.s), lat = line + want;
      if (gap < 0 || gap > 14 + v * 1.4 || Math.abs(lat - o.lat) > 2.3) continue;
      want = clamp(o.lat > lat ? o.lat - 2.5 : o.lat + 2.5, -edge, edge) - line;
      reason = 'obstacle';
    }
    this.offset = damp(this.offset, want, reason ? 5 : 1.6, elapsed);
    return reason;
  }

  #straightAhead(distance) {
    const { track } = this.game.env;
    for (let d = 0; d < distance; d += 10) if (Math.abs(track.curvature[track.index(this.core.road.s + d)]) > 0.006) return false;
    return true;
  }

  /** Speed the profile allows here, adjusted for skill, grip and adaptive difficulty. */
  targetSpeed() {
    const { core, game } = this;
    const here = SURFACES[core.surface].grip / SURFACES[game.env.roadSurface].grip;
    if (this.branch) return 31 * Math.sqrt(SURFACES[this.branch.surface].grip / 0.7) * Math.min(1, this.pace);
    const wide = Math.min(1, Math.sqrt(here));
    const goal = this.profile[game.env.track.index(core.road.s + core.speed * 0.12)] * wide * Math.min(1, this.pace + (core.powerScale - 1));
    return Math.min(goal, this.limit);
  }

  // --- control --------------------------------------------------------------

  #aim(ahead) {
    const { core, game } = this;
    if (this.waypoint) return target.set(this.waypoint.x, 0, this.waypoint.z);
    const { track } = game.env;
    if (this.branch) {
      const d = this.branch.nearest(core.position.x, core.position.z).d + ahead;
      if (d < this.branch.length) return this.branch.pointAt(d, target);
      return track.pointAt(this.branch.from + this.branch.span + d - this.branch.length, 0, target);
    }
    const s = core.road.s + ahead;
    const lat = clamp(track.line[track.index(s)] + this.offset, -track.half + 1.4, track.half - 1.4);
    return track.pointAt(s, lat, target);
  }

  #steer(input, ahead) {
    const { core } = this;
    this.#aim(ahead);
    const dx = target.x - core.position.x, dz = target.z - core.position.z;
    const heading = Math.atan2(dx, dz);
    input.heading = heading;
    const err = wrapAngle(heading - core.yaw);
    // Pure pursuit: wheel angle that arcs through the target point
    const angle = Math.atan2(2 * 2.8 * Math.sin(err), Math.max(6, Math.hypot(dx, dz)));
    const max = Math.min(0.58, Math.atan((2.8 * 22) / Math.max(core.speed ** 2, 1)) + 0.03);
    input.steer = clamp(-angle / max - core.vehicle.slipAngle * 0.4, -1, 1);
    if (Math.abs(err) > 1.6) input.steer = -Math.sign(err);
    return err;
  }

  #drive(dt, input) {
    const { core } = this;
    const v = core.vehicle.speed;
    const err = this.#steer(input, 7 + core.speed * 0.42);
    if (this.state === 'RECOVERING' && this.reverseTime > 0) {
      this.reverseTime -= dt;
      input.throttle = 0;
      input.brake = 1;
      input.steer = -input.steer;
      input.nitro = false;
      if (this.reverseTime <= 0) this.stuckTime = Math.max(0.6, this.stuckTime - 0.4);
      return;
    }
    let goal = this.targetSpeed();
    if (this.waypoint) {
      const d = Math.hypot(this.waypoint.x - core.position.x, this.waypoint.z - core.position.z);
      goal = Math.min(goal, 8 + d * 0.45, 30);
      if (d < 6) goal = 0;
    }
    if (Math.abs(err) > 0.7) goal = Math.min(goal, 9);
    const diff = goal - v;
    input.throttle = diff > 0 ? clamp(diff * 0.4 + 0.15, 0, 1) : 0;
    input.brake = diff < -1 ? clamp(-diff * 0.22, 0, 1) : 0;
    input.nitro = this.state === 'USING_NITRO' && diff > 3;
  }

  #run(input) {
    this.#aim(9);
    const { position } = this.core;
    const dx = target.x - position.x, dz = target.z - position.z;
    input.heading = Math.atan2(dx, dz);
    input.throttle = this.waypoint && Math.hypot(dx, dz) < 2 ? 0 : 1;
    input.brake = input.steer = 0;
    input.nitro = this.pace > 0.85;
    input.jump = this.vaultTo !== null && this.core.speed > 2;
  }

  /** After the flag: roll on gently, out of the way. */
  #cruise(input) {
    this.waypoint = null;
    if (this.core.mode !== 'vehicle') return void Object.assign(input, { throttle: 0, brake: 0, nitro: false });
    this.#steer(input, 14);
    const v = this.core.vehicle.speed;
    input.throttle = v < 16 ? 0.4 : 0;
    input.brake = v > 20 ? 0.4 : 0;
    input.nitro = false;
  }

  get info() {
    return { state: this.state, targetSpeed: +this.targetSpeed().toFixed(1), offset: +this.offset.toFixed(2), recoveries: this.recoveries };
  }
}
