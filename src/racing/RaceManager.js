import { clamp } from '../utils/MathUtils.js';

export const RACE_INFO = {
  circuit: { name: 'Circuit', laps: 2, opponents: 3, text: 'Laps against rival machines.' },
  sprint: { name: 'Point to point', laps: 1, distance: 0.88, opponents: 3, text: 'One run, start to finish.' },
  offroad: { name: 'Off-road', laps: 2, opponents: 3, text: 'Loose ground, mud and water.', env: 'verdant_wild' },
  time_trial: { name: 'Time trial', laps: 1, opponents: 0, text: 'Just you and the clock.' },
  transform_challenge: { name: 'Shift challenge', laps: 1, opponents: 2, text: 'Every gate asks for a configuration.', shift: true },
};
const PRIZE = [600, 350, 200, 100];
const COUNTDOWN = 3.6;

/** Grid, countdown, gates, laps, positions and results. */
export class RaceManager {
  constructor(game) {
    this.game = game;
    this.clear();
  }
  clear() {
    this.state = 'idle'; // idle | countdown | running | finished
    this.racers = [];
    this.gates = [];
    this.time = 0;
    this.type = null;
    this.results = null;
  }
  get active() {
    return this.state === 'countdown' || this.state === 'running';
  }
  racerOf(core) {
    return this.racers.find((r) => r.core === core);
  }

  /** Lines up the player and the given opponents and starts the countdown. */
  start({ type, laps, opponents, difficulty }) {
    const { track } = this.game.env;
    const info = RACE_INFO[type];
    this.clear();
    this.type = type;
    this.difficulty = difficulty;
    this.laps = laps ?? info.laps;
    this.length = info.distance ? track.length * info.distance : track.length;
    this.perLap = Math.round(this.length / 130);
    const spacing = this.length / this.perLap;
    for (let i = 1; i <= this.perLap; i++) {
      // Shift gates alternate in blocks so each change is worth making
      const mode = info.shift ? (i % 4 === 3 ? 'robot' : 'vehicle') : null;
      const s = track.wrap(i * spacing), p = track.pointAt(s);
      const k = track.index(s);
      this.gates.push({ s, mode, x: p.x, y: p.y, z: p.z, tx: track.tx[k], tz: track.tz[k] });
    }
    // The player starts at the back and has to earn it
    const order = [...opponents, this.game.player];
    this.racers = order.map((core, i) => {
      const s = track.wrap(-7 - i * 7), lat = (i % 2 ? -1 : 1) * track.half * 0.42;
      const p = track.pointAt(s, lat);
      core.transformer.snap('vehicle');
      core.mode = 'vehicle';
      core.body.setGravityScale(1, true);
      core.teleport(p.x, p.y, p.z, track.yawAt(s));
      core.nitro = 60;
      core.health = 100;
      return { core, passed: 0, side: -1, progress: -i, finished: false, time: null, position: i + 1, lapStart: 0, bestLap: null, warned: 0 };
    });
    this.state = 'countdown';
    this.countdown = COUNTDOWN;
    this.game.events.emit('raceCountdown', this);
  }

  nextGate(racer) {
    return racer.finished ? null : this.gates[racer.passed % this.perLap];
  }
  /** True once a racer is well past the gate it still needs. */
  missedGate(racer) {
    const gate = this.nextGate(racer);
    if (!gate || this.state !== 'running') return false;
    const { position: p, road } = racer.core;
    if (this.game.env.branchAt(p.x, p.z, road.s)) return false;
    const past = this.game.env.track.delta(gate.s, road.s);
    return past > 25 && past < 400;
  }
  get totalGates() {
    return this.perLap * this.laps;
  }
  lapOf(racer) {
    return Math.min(this.laps, Math.floor(racer.passed / this.perLap) + 1);
  }
  /** Metres the player is ahead of this racer (negative when behind). */
  gapToPlayer(racer) {
    const p = this.racerOf(this.game.player);
    return p ? p.progress - racer.progress : 0;
  }

  step(dt) {
    const { events } = this.game;
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const now = Math.ceil(this.countdown);
      if (now !== before && now > 0 && now <= 3) events.emit('countdownTick', now);
      if (this.countdown <= 0) {
        this.state = 'running';
        events.emit('raceStart', this);
      }
      return;
    }
    if (this.state !== 'running' && this.state !== 'finished') return;
    this.time += dt;
    for (const r of this.racers) if (!r.finished) this.#advance(r);
    this.#rank();
    if (this.state === 'running') {
      const player = this.racerOf(this.game.player);
      if (player.finished) this.#finish();
      else if (this.time > 900) this.#finish();
    }
  }

  #advance(r) {
    const { track } = this.game.env;
    const gate = this.gates[r.passed % this.perLap];
    const p = r.core.position;
    const dx = p.x - gate.x, dz = p.z - gate.z;
    const along = dx * gate.tx + dz * gate.tz;
    const across = Math.abs(dx * gate.tz - dz * gate.tx);
    const near = across < track.half + 5 && Math.abs(p.y - gate.y) < 9 && Math.abs(along) < 30;
    // On an alternate route the gates beside it count once the matching distance is reached
    const other = this.game.env.branchAt(p.x, p.z, r.core.road.s);
    const beside = other && other.branch.covers(gate.s) && track.delta(gate.s, other.branch.mainAt(other.d)) >= 0;
    const crossed = (near && r.side < 0 && along >= 0) || (beside && !gate.mode);
    r.side = near ? (along >= 0 ? 1 : -1) : -1;
    const spacing = this.length / this.perLap;
    r.progress = (r.passed + 1) * spacing - clamp(Math.hypot(dx, dz), 0, spacing);
    if (!crossed) return;

    const { events } = this.game;
    if (gate.mode && (r.core.mode !== gate.mode || r.core.transformer.active)) {
      r.side = 1; // must back up and come through again in the right form
      if (r.core.isPlayer) events.emit('gateRefused', gate);
      else this.game.resetCore(r.core, gate.s - 14);
      return;
    }
    r.passed++;
    r.side = -1;
    r.core.addNitro(6);
    events.emit('gatePassed', { racer: r, gate });
    if (r.passed % this.perLap === 0) {
      const lap = this.time - r.lapStart;
      r.lapStart = this.time;
      r.bestLap = Math.min(r.bestLap ?? Infinity, lap);
      if (r.passed < this.totalGates) events.emit('lap', { racer: r, lap: this.lapOf(r), time: lap });
    }
    if (r.passed >= this.totalGates) {
      r.finished = true;
      r.time = this.time;
      r.place = this.racers.filter((o) => o.finished).length;
      events.emit('racerFinished', r);
    }
  }

  #rank() {
    const order = [...this.racers].sort((a, b) =>
      a.finished && b.finished ? a.time - b.time : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
    order.forEach((r, i) => { r.position = i + 1; });
    this.order = order;
  }

  #finish() {
    this.state = 'finished';
    const total = this.length * this.laps;
    const rows = this.order.map((r) => {
      // Anyone still driving gets a time projected from their average pace
      const projected = r.finished ? r.time : (this.time * total) / Math.max(r.progress, 50);
      return { name: r.core.spec.name, id: r.core.spec.id, isPlayer: r.core.isPlayer, position: r.position, time: projected, estimated: !r.finished, bestLap: r.bestLap };
    });
    const me = this.racerOf(this.game.player);
    const solo = this.racers.length === 1;
    this.results = {
      type: this.type, environment: this.game.env.id, laps: this.laps, difficulty: this.difficulty, rows,
      position: me.position, time: me.time, completed: me.finished,
      credits: !me.finished ? 0 : solo ? 250 : Math.round(PRIZE[me.position - 1] * { easy: 0.8, normal: 1, hard: 1.35 }[this.difficulty]) || 60,
    };
    this.game.events.emit('raceFinished', this.results);
  }
}
