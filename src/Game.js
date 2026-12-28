import { EventBus } from './core/EventBus.js';
import { SaveManager } from './core/SaveManager.js';
import { initPhysics } from './physics/PhysicsWorld.js';
import { CollisionSystem } from './physics/CollisionSystem.js';
import { EnvironmentManager } from './environments/EnvironmentManager.js';
import { Shiftcore, emptyInput } from './vehicles/Shiftcore.js';
import { CHARACTER_IDS, makeSpec } from './vehicles/VehicleConfig.js';
import { RacingAI } from './ai/RacingAI.js';
import { GameDirector } from './ai/GameDirector.js';
import { AgentBridge } from './ai/AgentBridge.js';
import { ScenarioRunner } from './ai/ScenarioRunner.js';
import { RACE_INFO, RaceManager } from './racing/RaceManager.js';
import { MissionManager } from './missions/MissionManager.js';
import { MISSION_TYPES } from './missions/MissionGenerator.js';
import { LOOSE } from './environments/Environment.js';
import { makeRng } from './utils/MathUtils.js';

const MAX_OPPONENTS = 4, MAX_DROPPED = 36;

/**
 * The whole simulation, with no rendering in it. The browser view listens to its
 * events; tests run it in Node.
 */
export class Game {
  static async create(options) {
    await initPhysics();
    return new Game(options);
  }

  constructor({ seed = 1, storage } = {}) {
    this.events = new EventBus();
    this.save = new SaveManager(storage);
    this.phase = 'menu'; // menu | free | race
    this.paused = false;
    this.manual = false; // true: only step() moves time (tests, agents)
    this.time = 0;
    this.difficulty = 'normal';
    this.player = null;
    this.opponents = []; // { core, ai }
    this.env = null;
    this.physics = null;
    this.autopilot = null;
    this.waypoint = null;
    this.script = null; // { input, until }: scripted controls from an agent or test
    this.readInput = null; // (input, core) => void, set by the browser input manager
    this.lastRace = null;
    this.errors = []; // page errors, newest last, for get_errors
    this.reseed(seed);
    this.environments = new EnvironmentManager(this);
    this.collisions = new CollisionSystem(this);
    this.race = new RaceManager(this);
    this.missions = new MissionManager(this);
    this.director = new GameDirector(this);
    this.scenarios = new ScenarioRunner(this);
    this.bridge = new AgentBridge(this);
    this.events.on('raceFinished', (r) => this.#reward(r));
    this.events.on('missionEnd', ({ credits }) => this.addCredits(credits));
  }

  reseed(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
  }
  get cores() {
    return this.player ? [this.player, ...this.opponents.map((o) => o.core)] : [];
  }
  /** Free roam: anywhere. During a race: only over a broken stretch of road. */
  canFly(core) {
    return !this.race.active || !!this.env.track.zoneAt(core.road.s, 'flight');
  }

  // --- sessions -------------------------------------------------------------

  async #enterWorld(envId = this.env?.id ?? 'titan_highway') {
    this.missions.clear();
    this.race.clear();
    this.clearOpponents();
    this.setAutopilot(false);
    this.setWaypoint(null);
    this.script = null;
    if (this.player) {
      this.events.emit('coreRemoved', this.player);
      this.player.dispose();
      this.player = null;
    }
    if (this.env?.id !== envId || this.env.used) await this.environments.load(envId);
    this.env.used = true; // knocked-over crates mean a fresh copy next time
    const { track } = this.env;
    const { character, upgrades } = this.save.data;
    const at = track.pointAt(6);
    this.player = new Shiftcore(this, makeSpec(character, upgrades[character]), { x: at.x, y: at.y, z: at.z, yaw: track.yawAt(6) }, true);
    this.events.emit('coreAdded', this.player);
    this.director.reset();
    this.setPaused(false);
  }

  async startFreeRoam(envId) {
    await this.#enterWorld(envId);
    this.phase = 'free';
    this.env.traffic.enabled = true;
    this.director.scenario = `Free roam, ${this.env.name}`;
    this.events.emit('phase', this.phase);
  }

  async startRace({ environment, type = 'circuit', opponents, difficulty = this.difficulty, laps } = {}) {
    const info = RACE_INFO[type];
    environment ??= info.env ?? this.env?.id;
    await this.#enterWorld(environment);
    this.setDifficulty(difficulty);
    this.lastRace = { environment: this.env.id, type, opponents, difficulty, laps };
    const count = type === 'time_trial' ? 0 : opponents ?? info.opponents;
    for (let i = 0; i < count; i++) this.#addOpponent();
    this.phase = 'race';
    this.env.traffic.enabled = false;
    this.race.start({ type, laps, difficulty, opponents: this.opponents.map((o) => o.core) });
    this.director.scenario = `${info.name}, ${this.env.name}`;
    this.director.note(`${info.name} in ${this.env.name}: ${count} rivals, ${difficulty}`);
    this.events.emit('phase', this.phase);
  }
  async restartRace() {
    if (!this.lastRace) return false;
    await this.startRace(this.lastRace);
    return true;
  }

  async startMission(type, envId) {
    if (this.phase !== 'free' || (envId && envId !== this.env.id)) await this.startFreeRoam(envId);
    const m = this.missions.start(type ?? this.rng.pick(Object.keys(MISSION_TYPES)));
    this.director.scenario = `Mission: ${m.title}`;
    this.director.note(`Mission: ${m.title}`);
    return m;
  }

  toMenu() {
    this.phase = 'menu';
    this.setPaused(true);
    this.events.emit('phase', this.phase);
  }
  setPaused(on) {
    if (this.paused === on) return;
    this.paused = on;
    this.events.emit('paused', on);
  }

  // --- actors ---------------------------------------------------------------

  #addOpponent(id) {
    const taken = new Set(this.cores.map((c) => c.spec.id));
    id ??= CHARACTER_IDS.filter((c) => c !== 'axiom' && !taken.has(c))[0] ?? 'axiom';
    const { track } = this.env;
    // Join the road well ahead of the player, clear of everyone else
    let s = this.player.road.s + 30;
    while (this.cores.some((c) => Math.abs(track.delta(c.road.s, s)) < 9)) s += 10;
    const p = track.pointAt(s);
    const core = new Shiftcore(this, makeSpec(id), { x: p.x, y: p.y, z: p.z, yaw: track.yawAt(s) });
    const o = { core, ai: new RacingAI(this, core, this.difficulty) };
    this.opponents.push(o);
    this.events.emit('coreAdded', core);
    return o;
  }
  spawnOpponent(id) {
    if (this.race.active) return { error: 'cannot add machines during a race' };
    if (this.opponents.length >= MAX_OPPONENTS) return { error: `at most ${MAX_OPPONENTS} opponents` };
    if (id && this.cores.some((c) => c.spec.id === id)) return { error: `${id} is already here` };
    return this.#addOpponent(id);
  }
  clearOpponents() {
    for (const { core } of this.opponents) {
      this.events.emit('coreRemoved', core);
      core.dispose();
    }
    this.opponents = [];
  }
  setDifficulty(level) {
    this.difficulty = level;
    for (const o of this.opponents) o.ai.setDifficulty(level);
  }
  setAutopilot(on) {
    this.autopilot = on ? new RacingAI(this, this.player, 'hard') : null;
    if (on) this.autopilot.waypoint = this.waypoint;
  }
  setWaypoint(point) {
    this.waypoint = point;
    if (this.autopilot) this.autopilot.waypoint = point;
    this.events.emit('waypoint', point);
  }

  /** Back onto the road, facing the right way. After a missed gate, that means before the gate. */
  resetCore(core, s = core.road.s) {
    const { track } = this.env, racer = this.race.racerOf(core);
    if (racer && this.race.missedGate(racer)) s = this.race.nextGate(racer).s - 14;
    // Beside a broken deck, use the half that is still there
    const hole = this.env.holes.find((h) => s > h.from - 4 && s < h.to + 4), centre = hole ? (hole.lo === 0 ? -track.half / 2 : track.half / 2) : 0;
    let lat = centre;
    // Step aside, or back, if someone is already there
    search: for (const back of [0, 7, 14]) for (const l of hole ? [centre] : [0, 3.6, -3.6]) {
      const p = track.pointAt(s - back, l);
      if (this.cores.every((c) => c === core || c.position.distanceTo(p) > 4.6)) { lat = l; s -= back; break search; }
    }
    const p = track.pointAt(s, lat);
    if (core.mode === 'flight') {
      core.flight.stop();
      core.mode = 'robot';
    }
    core.teleport(p.x, p.y, p.z, track.yawAt(s));
    this.events.emit('reset', core);
  }

  /** Things that fall onto the road during play. Only the newest stay, so long races never fill up. */
  dropLoose(list) {
    const { env } = this;
    for (const { kind, velocity, ...at } of list) {
      const loose = { ...LOOSE[kind], kind, yaw: this.rng() * 6, ...at };
      env.crates.push(loose);
      env.crateBodies.push(this.physics.addDynamicBox(loose, loose));
      if (velocity) loose.body.setLinvel(velocity, true);
      env.dropped.push({ loose, s: 0, lat: 0 });
    }
    for (const { loose } of env.dropped.splice(0, Math.max(0, env.dropped.length - MAX_DROPPED))) {
      if (loose.broken) continue;
      loose.broken = true;
      this.physics.removeBody(loose.body);
    }
    this.events.emit('cratesChanged', env);
  }
  dropCrates(count) {
    const { track } = this.env, s = this.player.road.s + 70 + this.player.speed;
    this.dropLoose(Array.from({ length: count }, (_, i) => {
      const p = track.pointAt(s + this.rng.range(-8, 8), this.rng.range(-0.8, 0.8) * track.half);
      return { kind: i % 3 ? 'crate' : 'barrel', x: p.x, y: p.y + 6 + i, z: p.z };
    }));
  }
  /** Rocks tumble in from whichever side of the road rises higher. */
  dropRocks(count) {
    const { env, rng } = this, { track } = env, s = this.player.road.s + 85 + this.player.speed * 1.2, high = (k) => { const p = track.pointAt(s, k * (track.half + 16)); return env.groundAt(p.x, p.z); };
    const side = high(1) >= high(-1) ? 1 : -1;
    this.dropLoose(Array.from({ length: count }, (_, i) => {
      const at = s + rng.range(-14, 14), p = track.pointAt(at, side * (track.half + rng.range(1, 4))), q = track.pointAt(at, 0), l = Math.hypot(q.x - p.x, q.z - p.z), v = rng.range(4, 9);
      return { kind: 'rock', x: p.x, y: Math.max(p.y, env.groundAt(p.x, p.z)) + 5 + i * 1.7, z: p.z, velocity: { x: ((q.x - p.x) / l) * v, y: -2, z: ((q.z - p.z) / l) * v } };
    }));
  }

  addCredits(n) {
    if (!n) return;
    this.save.data.credits += n;
    this.save.save();
    this.events.emit('credits', this.save.data.credits);
  }
  #reward(r) {
    this.addCredits(r.credits);
    // Automated runs should not write themselves into the record book
    if (r.completed && !this.autopilot && !this.scenarios.current) r.newBest = this.save.recordBest(`${r.environment}/${r.type}/${r.laps}`, r.time);
  }

  // --- simulation -----------------------------------------------------------

  step(dt) {
    if (!this.player || this.paused) return;
    this.time += dt;
    this.#playerInput(dt);
    this.director.step(dt);
    for (const o of this.opponents) o.ai.step(dt);
    for (const c of this.cores) {
      this.#boostPads(c);
      c.step(dt);
    }
    this.env.traffic.step(dt);
    this.env.step(dt, this.cores);
    this.env.life?.step(dt, this.cores);
    this.physics.step();
    this.collisions.update();
    for (const c of this.cores) c.afterPhysics();
    this.race.step(dt);
    this.missions.step(dt);
    for (const c of this.cores) {
      // Nothing should ever be under the ground; if it is, put it back on the road
      if (c.position.y < this.env.groundAt(c.position.x, c.position.z) - 3) this.resetCore(c);
      // Off a bridge or a cliff in a race: no way back up, so return to the road
      else if (this.race.active && c.mode !== 'flight' && c.position.y < this.env.track.py[c.road.index] - 13 && !this.env.branchAt(c.position.x, c.position.z, c.road.s)) this.resetCore(c);
      if (c.mode === 'flight' && !this.canFly(c)) c.requestMode('robot');
    }
    this.events.emit('tick', this.time);
  }

  #playerInput(dt) {
    const { player } = this;
    if (this.script) {
      Object.assign(player.input, emptyInput(), this.script.input);
      if (this.script.input.heading === undefined) player.input.heading = player.stand.yaw;
      if (this.time >= this.script.until) this.script = null;
    } else if (this.autopilot || this.race.racerOf(player)?.finished) {
      this.autopilot ??= new RacingAI(this, player, 'normal'); // roll on after the flag
      this.autopilot.step(dt);
    } else if (this.readInput) this.readInput(player.input, player);
    else Object.assign(player.input, emptyInput());
    if (this.race.state === 'countdown') Object.assign(player.input, { throttle: 0, brake: 0, handbrake: true, jump: false, attack: false, dodge: false });
  }

  #boostPads(core) {
    if (core.mode !== 'vehicle' || core.boostTime > 0 || !core.grounded) return;
    for (const b of this.env.boosts) {
      if (Math.abs(this.env.track.delta(b.s, core.road.s)) < b.length / 2 && Math.abs(core.road.lat - b.lat) < b.half) {
        core.boostTime = 0.6;
        core.addNitro(10);
        this.events.emit('boost', core);
      }
    }
  }
}
