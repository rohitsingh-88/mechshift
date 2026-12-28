import { clamp } from '../utils/MathUtils.js';
import { DIFFICULTIES } from '../utils/Constants.js';

export const DIRECTOR_EVENTS = ['nitro_surge', 'cargo_spill', 'rival', 'rockfall', 'sandstorm', 'steam_burst'];

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const ENV_WORDS = [[/city|nexus|metro/, 'nexus_city'], [/highway|titan|mountain/, 'titan_highway'], [/jungle|verdant|wild|forest/, 'verdant_wild'],
  [/desert|dune|ember|sand/, 'ember_dunes'], [/industrial|iron|factory|steel|works/, 'ironworks_nine']];

/**
 * Manages what happens in the world: adaptive difficulty, roaming events and
 * plain-language instructions. Rule-based and seeded, so it needs no language model.
 */
export class GameDirector {
  constructor(game) {
    this.game = game;
    this.adaptive = true;
    this.raceEvents = true;
    this.log = [];
    this.scenario = 'Idle';
    this.streak = 0;
    this.reset();
    game.events.on('raceFinished', (r) => this.#onResult(r));
  }
  reset() {
    this.nextEvent = 35;
    this.adaptClock = 0;
    this.nextRaceEvent = 20;
    this.dropClock = 0;
  }
  note(text) {
    this.log.unshift({ time: this.game.time, text });
    this.log.length = Math.min(this.log.length, 30);
    this.game.events.emit('directorLog', this.log[0]);
  }

  step(dt) {
    const { game } = this;
    this.#watchRoad(dt);
    if (game.race.state === 'running') {
      this.#adapt(dt);
      this.#raceEvent(dt);
    } else if (game.phase === 'free' && !game.missions.current && !game.manual) {
      this.nextEvent -= dt;
      if (this.nextEvent <= 0) {
        this.nextEvent = game.rng.range(40, 70);
        this.trigger(game.rng.pick([...game.env.raceEvents, 'nitro_surge', 'cargo_spill', 'rival']));
      }
    }
  }

  /** Something happens on the road every half minute or so, but never in a run against the clock. */
  #raceEvent(dt) {
    const { game } = this;
    if (!this.raceEvents || game.race.racers.length < 2) return;
    this.nextRaceEvent -= dt;
    if (this.nextRaceEvent > 0) return;
    this.nextRaceEvent = game.rng.range(24, 40);
    const { env, player } = game, busy = ['tunnel', 'bridge', 'flight'].some((z) => env.track.zoneAt(player.road.s + 90, z));
    this.trigger(game.rng.pick([...env.raceEvents.filter((e) => e !== 'rockfall' || !busy), 'nitro_surge', ...(busy ? [] : ['cargo_spill'])]));
  }
  /** Keep track of where fallen things lie, so drivers can steer round them. */
  #watchRoad(dt) {
    this.dropClock -= dt;
    if (this.dropClock > 0) return;
    this.dropClock = 0.3;
    const { env } = this.game;
    env.dropped = env.dropped.filter((o) => !o.loose.broken);
    for (const o of env.dropped) { const p = o.loose.body.translation(); Object.assign(o, env.track.nearest(p.x, p.y, p.z)); }
  }

  /** Keeps the field within reach: leaders ease off slightly, stragglers push harder. */
  #adapt(dt) {
    this.adaptClock -= dt;
    if (this.adaptClock > 0) return;
    this.adaptClock = 1;
    const { race } = this.game;
    const ease = { easy: 0.12, normal: 0.08, hard: 0.03 }[race.difficulty];
    for (const r of race.racers) {
      if (r.core.isPlayer) continue;
      const gap = race.gapToPlayer(r);
      r.core.powerScale = this.adaptive ? 1 + clamp(gap / 160, -ease, 0.1) : 1;
    }
  }

  #onResult(r) {
    if (r.rows.length < 2) return;
    this.streak = r.position === 1 ? Math.max(1, this.streak + 1) : r.position === r.rows.length ? Math.min(-1, this.streak - 1) : 0;
    const step = this.streak >= 2 ? 1 : this.streak <= -2 ? -1 : 0;
    if (!this.adaptive || !step) return;
    this.streak = 0;
    this.shiftDifficulty(step);
  }
  shiftDifficulty(step) {
    const next = DIFFICULTIES[clamp(DIFFICULTIES.indexOf(this.game.difficulty) + step, 0, 2)];
    if (next !== this.game.difficulty) {
      this.game.setDifficulty(next);
      this.note(`Difficulty is now ${next}`);
    }
    return next;
  }

  /** Returns why an event cannot happen here, or null once it has started. */
  trigger(event) {
    const { game } = this;
    if (event === 'nitro_surge') {
      for (const c of game.cores) c.addNitro(60);
      this.note('Nitro surge: every machine recharged');
    } else if (event === 'cargo_spill') {
      game.dropCrates(6);
      this.note('Cargo spill on the road ahead');
    } else if (event === 'rockfall') {
      game.dropRocks(7);
      this.note('Rockfall ahead: watch the road');
    } else if (event !== 'rival') {
      if (!game.env.startEvent(event)) return `${event} does not happen in ${game.env.name}`;
      this.note(event === 'sandstorm' ? 'Sandstorm rolling in' : 'Steam vents blowing beside the road');
    } else {
      const r = game.spawnOpponent();
      this.note(r.error ? 'No room for another rival' : `${r.core.spec.name} has joined the road`);
    }
    game.events.emit('directorEvent', event);
    return null;
  }

  /** Turns a sentence into agent commands. Returns [] when nothing was understood. */
  interpret(text) {
    const t = ` ${text.toLowerCase().replace(/[^\w\s]/g, ' ')} `;
    const has = (re) => re.test(t);
    const commands = [];
    const add = (action, parameters = {}) => commands.push({ action, parameters });
    const env = ENV_WORDS.find(([re]) => re.test(t))?.[1];
    const numbered = t.match(/\b(\d+|a|an|one|two|three|four)\s+(?:\w+\s+){0,2}(?:opponent|competitor|rival|racer|robot|machine|enem)/);
    const count = numbered ? clamp(NUMBERS[numbered[1]] ?? parseInt(numbered[1], 10), 0, 4) : undefined;
    const level = has(/\b(hard|difficult|tough|brutal)\b/) ? 'hard' : has(/\b(easy|gentle|relaxed|beginner)\b/) ? 'easy' : has(/\b(normal|medium)\b/) ? 'normal' : undefined;

    if (has(/\bunpause|resume|continue\b/)) add('resume');
    else if (has(/\bpause\b/)) add('pause');
    else if (has(/\brestart\b/)) add('restart_race');
    else if (has(/\b(increase|raise|more|harder|challenging)\b/) && !has(/\b(start|create|begin)\b/)) add('set_difficulty', { change: 'up' });
    else if (has(/\b(decrease|lower|less|easier)\b/) && !has(/\b(start|create|begin)\b/)) add('set_difficulty', { change: 'down' });
    else if (has(/\b(transform|switch|shift|change|turn)\b/) && has(/\b(robot|vehicle|car|flight|fly)\b/) && !has(/\brace\b/))
      add('transform', { mode: has(/robot/) ? 'robot' : has(/flight|fly/) ? 'flight' : 'vehicle' });
    else if (has(/\bspawn|add\b/) && has(/opponent|competitor|rival|racer|robot|machine/)) {
      for (let i = 0; i < (count ?? 1); i++) add('spawn_opponent');
    } else if (has(/mission|explor(e|ation) (mission|quest)|quest/) && !has(/free/)) {
      const type = has(/collect|core/) ? 'collect' : has(/smash|break|pylon|sentinel|fight/) ? 'smash' : has(/deliver|courier/) ? 'courier'
        : has(/relay|explor|find/) ? 'activate' : has(/fly|sky|survey/) ? 'survey' : undefined;
      add('start_mission', { ...(env && { environment: env }), ...(type && { type }) });
    } else if (has(/\b(race|time trial|circuit|sprint|challenge)\b/)) {
      const type = has(/time trial/) ? 'time_trial' : has(/transform|shift/) ? 'transform_challenge' : has(/off ?road/) ? 'offroad'
        : has(/sprint|point to point/) ? 'sprint' : env === 'verdant_wild' ? 'offroad' : 'circuit';
      add('start_race', { type, ...(env && { environment: env }), ...(count !== undefined && { opponents: count }), ...(level && { difficulty: level }) });
    } else if (has(/free|roam|explor/)) add('free_roam', env ? { environment: env } : {});
    else if (env) add('set_environment', { environment: env });
    else if (level) add('set_difficulty', { level });
    else if (has(/auto ?pilot|self ?driv/)) add('set_autopilot', { enabled: !has(/\b(off|stop|disable)\b/) });
    else if (has(/reset|recover/)) add('reset_player');
    else if (has(/rock ?fall|rocks|landslide/)) add('trigger_event', { event: 'rockfall' });
    else if (has(/storm/)) add('trigger_event', { event: 'sandstorm' });
    else if (has(/steam/)) add('trigger_event', { event: 'steam_burst' });
    else if (has(/nitro|surge/)) add('trigger_event', { event: 'nitro_surge' });
    else if (has(/crate|cargo|debris|obstacle/)) add('trigger_event', { event: 'cargo_spill' });
    else if (has(/\btest\b/)) add('run_scenario', { name: 'driving_basics' });
    return commands;
  }
}
