import { DIFFICULTIES, ENVIRONMENTS, FIXED_DT, MODES, RACE_TYPES } from '../utils/Constants.js';
import { CHARACTER_IDS } from '../vehicles/VehicleConfig.js';
import { MISSION_TYPES } from '../missions/MissionGenerator.js';
import { DIRECTOR_EVENTS } from './GameDirector.js';
import { describeCore, describeGame, describePhysics, describeRace, findProblems } from './AgentState.js';
import { SCENARIOS } from './ScenarioRunner.js';

const oneOf = (values, extra = {}) => ({ type: 'string', values, ...extra });
const number = (min, max, extra = {}) => ({ type: 'number', min, max, ...extra });
const flag = (extra = {}) => ({ type: 'boolean', ...extra });
const required = { required: true };
const fail = (message) => { throw new Error(message); };
const needPlayer = (game) => game.player ?? fail('no world is loaded: use free_roam or start_race first');

/**
 * The whole external surface of the game. Each entry declares its parameters, and
 * `run` only ever receives values that passed validation.
 */
export const COMMANDS = {
  get_commands: { about: 'List every command with its parameters', run: () => describeCommands() },
  get_status: { about: 'Full game snapshot', run: (g) => describeGame(g) },
  get_player: { about: 'Player position, speed, configuration, health', run: (g) => describeCore(needPlayer(g)) },
  get_environment: {
    about: 'Current world and its landmarks',
    run: (g) => g.env ? { id: g.env.id, name: g.env.name, trackLength: Math.round(g.env.track.length), landmarks: g.env.landmarks } : { id: null },
  },
  get_race: { about: 'Race state, positions and results', run: (g) => describeRace(g.race) },
  get_opponents: { about: 'Every AI machine and what it is doing', run: (g) => g.opponents.map((o) => ({ ...describeCore(o.core), ai: o.ai.info })) },
  get_missions: { about: 'Mission types that can be started', run: (g) => g.missions.available() },
  get_performance: { about: 'Frame statistics (browser only)', run: (g) => g.performanceStats?.() ?? { headless: true, bodies: g.physics?.bodyCount ?? 0 } },

  get_physics: { about: 'Wheels, suspension, slip and flight time of the player machine', run: (g) => describePhysics(needPlayer(g)) },
  get_errors: { about: 'Errors the page reported and anything that looks wrong in the simulation', run: (g) => ({ errors: g.errors, problems: findProblems(g) }) },

  free_roam: {
    about: 'Load a world for free exploration', params: { environment: oneOf(ENVIRONMENTS) },
    run: async (g, p) => { await g.startFreeRoam(p.environment); return { environment: g.env.id }; },
  },
  set_environment: {
    about: 'Switch world, keeping free roam', params: { environment: oneOf(ENVIRONMENTS, required) },
    run: async (g, p) => { await g.startFreeRoam(p.environment); return { environment: g.env.id }; },
  },
  start_race: {
    about: 'Start a race',
    params: {
      environment: oneOf(ENVIRONMENTS), type: oneOf(RACE_TYPES, { default: 'circuit' }), opponents: number(0, 4, { integer: true }),
      difficulty: oneOf(DIFFICULTIES), laps: number(1, 10, { integer: true }),
    },
    run: async (g, p) => { await g.startRace(p); return describeRace(g.race); },
  },
  restart_race: { about: 'Run the last race again', run: async (g) => { await g.restartRace() || fail('no race to restart'); return describeRace(g.race); } },
  start_mission: {
    about: 'Start a mission', params: { type: oneOf(Object.keys(MISSION_TYPES)), environment: oneOf(ENVIRONMENTS) },
    run: async (g, p) => {
      const m = await g.startMission(p.type, p.environment);
      return { type: m.type, title: m.title, objective: m.text };
    },
  },
  pause: { about: 'Pause the simulation', run: (g) => { g.setPaused(true); return { paused: g.paused }; } },
  resume: { about: 'Resume the simulation', run: (g) => { g.setPaused(false); return { paused: g.paused }; } },
  transform: {
    about: 'Change the player configuration', params: { mode: oneOf(MODES, required) },
    run: (g, p) => { const why = needPlayer(g).requestMode(p.mode); if (why) fail(why); return { mode: p.mode, duration: g.player.transformer.duration }; },
  },
  reset_player: { about: 'Put the player back on the road', run: (g) => { g.resetCore(needPlayer(g)); return describeCore(g.player); } },
  set_difficulty: {
    about: 'Set AI difficulty, or move it one step', params: { level: oneOf(DIFFICULTIES), change: oneOf(['up', 'down']) },
    run: (g, p) => {
      if (!p.level && !p.change) fail('give either level or change');
      if (p.level) g.setDifficulty(p.level);
      else g.director.shiftDifficulty(p.change === 'up' ? 1 : -1);
      return { difficulty: g.difficulty };
    },
  },
  spawn_opponent: {
    about: 'Add an AI machine to free roam', params: { character: oneOf(CHARACTER_IDS) },
    run: (g, p) => { needPlayer(g); const r = g.spawnOpponent(p.character); if (r.error) fail(r.error); return describeCore(r.core); },
  },
  clear_opponents: { about: 'Remove AI machines from free roam', run: (g) => { if (g.race.active) fail('a race is running'); g.clearOpponents(); return { opponents: 0 }; } },
  set_waypoint: {
    about: 'Mark a point on the map; with autopilot on, the player drives there', params: { x: number(-760, 760, required), z: number(-760, 760, required) },
    run: (g, p) => { needPlayer(g); g.setWaypoint({ x: p.x, z: p.z }); return g.waypoint; },
  },
  clear_waypoint: { about: 'Remove the waypoint', run: (g) => { g.setWaypoint(null); return { waypoint: null }; } },
  set_autopilot: {
    about: 'Let the game AI drive the player', params: { enabled: flag(required) },
    run: (g, p) => { needPlayer(g); g.setAutopilot(p.enabled); return { autopilot: !!g.autopilot }; },
  },
  drive: {
    about: 'Hold controls for a time, then release',
    params: {
      seconds: number(0.05, 30, { default: 1 }), throttle: number(0, 1, { default: 0 }), brake: number(0, 1, { default: 0 }), steer: number(-1, 1, { default: 0 }),
      handbrake: flag({ default: false }), nitro: flag({ default: false }), jump: flag({ default: false }), descend: flag({ default: false }),
      attack: flag({ default: false }), dodge: flag({ default: false }), heading: number(-7, 7),
    },
    run: (g, { seconds, ...input }) => { needPlayer(g); g.script = { input, until: g.time + seconds }; return { until: g.script.until }; },
  },
  trigger_event: {
    about: 'Fire a Director event', params: { event: oneOf(DIRECTOR_EVENTS, required) },
    run: (g, p) => { needPlayer(g); const why = g.director.trigger(p.event); if (why) fail(why); return { event: p.event }; },
  },
  set_race_events: {
    about: 'Allow or stop surprise events during races', params: { enabled: flag(required) },
    run: (g, p) => { g.director.raceEvents = p.enabled; return { raceEvents: p.enabled }; },
  },
  run_scenario: {
    about: 'Run an automated gameplay test and return its report', params: { name: oneOf(Object.keys(SCENARIOS), required), fast: flag({ default: true }) },
    run: (g, p) => g.scenarios.run(p.name, { fast: p.fast }),
  },
  set_manual_clock: {
    about: 'Deterministic mode: time only moves when `step` is called', params: { enabled: flag(required) },
    run: (g, p) => { g.manual = p.enabled; return { manual: g.manual }; },
  },
  step: {
    about: 'Advance the manual clock', params: { ticks: number(1, 3600, { integer: true, default: 60 }) },
    run: (g, p) => {
      if (!g.manual) fail('turn on set_manual_clock first');
      for (let i = 0; i < p.ticks; i++) g.step(FIXED_DT);
      return { time: g.time };
    },
  },
};

export const describeCommands = () => Object.fromEntries(
  Object.entries(COMMANDS).map(([name, c]) => [name, { about: c.about, parameters: c.params ?? {} }]));

/** @returns {{ error: string } | { command: object, params: object }} */
export function validateCommand(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'command must be an object' };
  const extra = Object.keys(input).find((k) => !['action', 'parameters', 'id'].includes(k));
  if (extra) return { error: `unknown field "${extra}"` };
  if (typeof input.action !== 'string' || !Object.hasOwn(COMMANDS, input.action)) return { error: `unsupported action "${String(input.action).slice(0, 40)}"` };
  const command = COMMANDS[input.action], schema = command.params ?? {};
  const given = input.parameters ?? {};
  if (typeof given !== 'object' || Array.isArray(given)) return { error: 'parameters must be an object' };
  const params = {};
  for (const key of Object.keys(given)) if (!Object.hasOwn(schema, key)) return { error: `unknown parameter "${key}"` };
  for (const [key, rule] of Object.entries(schema)) {
    const v = given[key] ?? rule.default;
    if (v === undefined) {
      if (rule.required) return { error: `missing parameter "${key}"` };
      continue;
    }
    if (typeof v !== rule.type) return { error: `"${key}" must be a ${rule.type}` };
    if (rule.values && !rule.values.includes(v)) return { error: `"${key}" must be one of: ${rule.values.join(', ')}` };
    if (rule.type === 'number' && !(v >= rule.min && v <= rule.max)) return { error: `"${key}" must be between ${rule.min} and ${rule.max}` };
    if (rule.integer && !Number.isInteger(v)) return { error: `"${key}" must be a whole number` };
    params[key] = v;
  }
  return { command, params };
}
