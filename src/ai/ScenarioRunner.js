import { ENVIRONMENTS, FIXED_DT } from '../utils/Constants.js';

/**
 * Automated gameplay tests. Each scenario drives the game through agent commands and
 * records checks; the same code runs in Node, in the browser and over the agent API.
 */
export const SCENARIOS = {
  driving_basics: {
    about: 'Drive, steer both ways, brake, reverse, use nitro',
    async run(t) {
      await t.command('free_roam', { environment: 'titan_highway' });
      const p = t.game.player;
      t.place(890);
      t.check('car settles on its suspension', await t.until(() => p.grounded, 3), `height ${p.position.y.toFixed(2)}`);
      await t.drive({ throttle: 1 }, 3);
      t.check('accelerates', p.speed > 18, `${p.speed.toFixed(1)} m/s after 3 s`);
      const v = p.speed;
      await t.drive({ brake: 1 }, 1);
      t.check('brakes', p.speed < v - 8, `${v.toFixed(1)} to ${p.speed.toFixed(1)} m/s`);
      // The road bends left here, so go left first and stay clear of the outer barrier
      const y0 = p.yaw;
      await t.drive({ throttle: 0.4, steer: -1 }, 0.5);
      t.check('steers left', wrap(p.yaw - y0) > 0.1, `yaw change ${wrap(p.yaw - y0).toFixed(2)}`);
      const y1 = p.yaw;
      await t.drive({ throttle: 0.4, steer: 1 }, 0.9);
      t.check('steers right', wrap(p.yaw - y1) < -0.1, `yaw change ${wrap(p.yaw - y1).toFixed(2)}`);
      t.place(890);
      p.nitro = 100;
      await t.drive({ throttle: 1, nitro: true }, 2);
      t.check('nitro burns and pushes harder', p.nitro < 70 && p.speed > 22, `${p.speed.toFixed(1)} m/s, ${p.nitro.toFixed(0)}% left`);
      t.place(890);
      await t.drive({ brake: 1 }, 2);
      t.check('reverses', p.vehicle.speed < -3, `${p.vehicle.speed.toFixed(1)} m/s`);
      t.check('stays upright', p.vehicle.upright > 0.8, p.vehicle.upright.toFixed(2));
    },
  },
  ramp_jump: {
    about: 'Hit a jump ramp and land cleanly',
    async run(t) {
      await t.command('free_roam', { environment: 'titan_highway' });
      const { game } = t, p = game.player, ramp = game.env.ramps[0];
      t.place(ramp.s - 90, ramp.lat);
      let air = 0, peak = 0;
      const aim = () => {
        const err = (p.road.lat - ramp.lat) * 0.12 + wrap(p.yaw - game.env.track.yawAt(p.road.s + 8));
        return Math.max(-1, Math.min(1, err * 3));
      };
      for (let i = 0; i < 9 * 60 && !(air > 0.3 && p.grounded); i++) {
        await t.drive({ throttle: 1, steer: aim() }, FIXED_DT);
        if (p.vehicle.airTime > 0) { air = Math.max(air, p.vehicle.airTime); peak = Math.max(peak, p.position.y - p.game.env.track.py[p.road.index]); }
      }
      t.check('leaves the ground', air > 0.4, `${air.toFixed(2)} s in the air, ${peak.toFixed(1)} m up`);
      await t.drive({ throttle: 0.3 }, 1);
      t.check('lands on its wheels', p.vehicle.upright > 0.7 && p.grounded, `upright ${p.vehicle.upright.toFixed(2)}`);
    },
  },
  transformation: {
    about: 'Vehicle to robot, walk, jump, strike, and back',
    async run(t) {
      await t.command('free_roam', { environment: 'nexus_city' });
      const p = t.game.player;
      await t.drive({ throttle: 1 }, 1.5);
      t.check('transform accepted', (await t.command('transform', { mode: 'robot' })).ok);
      let last = p.transformer.progress, jump = 0;
      await t.until(() => { jump = Math.max(jump, Math.abs(p.transformer.progress - last)); last = p.transformer.progress; return !p.transformer.active; }, 4);
      t.check('becomes a robot', p.mode === 'robot' && p.transformer.progress === 1);
      t.check('moves continuously', jump < 0.06 || t.realtime, `largest step ${jump.toFixed(3)}`);
      await t.drive({}, 1);
      const x = p.position.clone(), ground = p.position.y;
      await t.drive({ throttle: 1, heading: p.yaw }, 2);
      t.check('walks forward', p.position.distanceTo(x) > 12, `${p.position.distanceTo(x).toFixed(1)} m`);
      await t.drive({ jump: true }, 0.1);
      let top = 0;
      await t.until(() => { top = Math.max(top, p.position.y - ground); return top > 1 && p.grounded; }, 4);
      t.check('jumps and lands', top > 2 && p.grounded, `${top.toFixed(1)} m high`);
      t.check('transforms back', (await t.command('transform', { mode: 'vehicle' })).ok);
      await t.until(() => !p.transformer.active, 4);
      await t.drive({ throttle: 1 }, 2);
      t.check('drives again', p.mode === 'vehicle' && p.speed > 10, `${p.speed.toFixed(1)} m/s`);
    },
  },
  flight: {
    about: 'Take off, fly forward and land',
    async run(t) {
      await t.command('free_roam', { environment: 'verdant_wild' });
      const p = t.game.player;
      await t.command('transform', { mode: 'robot' });
      await t.until(() => !p.transformer.active, 4);
      const y = p.position.y;
      t.check('takes off', (await t.command('transform', { mode: 'flight' })).ok);
      await t.drive({ jump: true }, 2);
      t.check('climbs', p.position.y > y + 12, `${(p.position.y - y).toFixed(1)} m`);
      const from = p.position.clone();
      await t.drive({ throttle: 1, heading: p.yaw }, 2);
      t.check('flies forward', p.position.distanceTo(from) > 25, `${p.position.distanceTo(from).toFixed(1)} m`);
      t.game.script = { input: { descend: true }, until: t.game.time + 20 };
      t.check('lands', await t.until(() => p.mode === 'robot', 20));
      t.game.script = null;
    },
  },
  full_race: {
    about: 'Autopilot finishes a race against three rivals',
    async run(t) {
      await t.command('start_race', { environment: 'titan_highway', type: 'circuit', laps: 1, opponents: 3, difficulty: 'normal' });
      await t.command('set_autopilot', { enabled: true });
      const { race } = t.game;
      t.check('countdown runs', await t.until(() => race.state === 'running', 6));
      t.check('race finishes', await t.until(() => race.state === 'finished', 240), `${race.time.toFixed(1)} s`);
      t.check('player crossed the line', !!race.results?.completed);
      await t.until(() => race.racers.every((r) => r.finished), 40);
      t.check('every rival finished', race.racers.every((r) => r.finished), race.racers.map((r) => `${r.core.spec.id} ${r.time?.toFixed(1) ?? 'dnf'}`).join(', '));
      const resets = t.game.opponents.map((o) => o.ai.recoveries);
      t.check('rivals drove cleanly', Math.max(...resets) < 5, `recoveries: ${resets.join(', ')}`);
    },
  },
  environment_tour: {
    about: 'Load every world, drive in it and check it unloads',
    async run(t) {
      for (const environment of ENVIRONMENTS) {
        const r = await t.command('set_environment', { environment });
        const p = t.game.player;
        await t.drive({ throttle: 1 }, 2);
        t.check(`${environment} loads and drives`, r.ok && t.game.env.id === environment && p.speed > 8 && p.grounded, `${p.speed.toFixed(1)} m/s on ${p.surface}`);
      }
    },
  },
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class ScenarioRunner {
  constructor(game) {
    this.game = game;
    this.current = null;
  }

  /** @param fast true to run the simulation as fast as it will go on a manual clock */
  async run(name, { fast = true } = {}) {
    if (this.current) throw new Error(`scenario ${this.current} is already running`);
    const { game } = this;
    const checks = [], wasManual = game.manual;
    this.current = name;
    game.manual = fast || wasManual;
    game.reseed(1);
    game.events.emit('scenarioStart', name);
    const wait = async (done, seconds) => {
      const end = game.time + seconds;
      let n = 0;
      while (game.time < end - 1e-6) {
        if (done()) return true;
        if (game.manual) {
          game.step(FIXED_DT);
          if (++n % 240 === 0) await new Promise((r) => setTimeout(r)); // let the page breathe
        } else await new Promise((r) => { const off = game.events.on('tick', () => { off(); r(); }); });
      }
      return !!done();
    };
    const t = {
      game, realtime: !game.manual,
      check: (label, pass, detail = '') => checks.push({ label, pass: !!pass, detail }),
      command: (action, parameters = {}) => game.bridge.execute({ action, parameters }),
      until: wait,
      /** Put the player at a known spot on an empty road. */
      place: (s, lat = 0) => {
        const { track, traffic } = game.env, p = track.pointAt(s, lat);
        traffic.enabled = false;
        game.player.teleport(p.x, p.y, p.z, track.yawAt(s));
      },
      drive: async (input, seconds) => {
        game.script = { input, until: game.time + seconds };
        await wait(() => false, seconds);
        game.script = null;
      },
    };
    const started = performance.now();
    try {
      await SCENARIOS[name].run(t);
    } catch (e) {
      checks.push({ label: 'scenario ran without errors', pass: false, detail: e.message });
    } finally {
      this.current = null;
      game.manual = wasManual;
      game.script = null;
      game.setAutopilot(false);
    }
    const report = { scenario: name, pass: checks.length > 0 && checks.every((c) => c.pass), checks, wallMs: Math.round(performance.now() - started) };
    game.events.emit('scenarioEnd', report);
    return report;
  }
}
export const formatReport = (r) =>
  [`${r.pass ? 'PASS' : 'FAIL'}  ${r.scenario} (${r.wallMs} ms)`, ...r.checks.map((c) => `  ${c.pass ? 'ok ' : 'BAD'} ${c.label}${c.detail ? ` - ${c.detail}` : ''}`)].join('\n');
