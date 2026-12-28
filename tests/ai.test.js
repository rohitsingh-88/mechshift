import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay } from '../tools/agent-relay.mjs';
import { STATES } from '../src/ai/RacingAI.js';
import { MISSION_TYPES } from '../src/missions/MissionGenerator.js';
import { ENVIRONMENTS } from '../src/utils/Constants.js';
import { newGame, run } from './helpers.js';

let game;
beforeAll(async () => { game = await newGame(); });
const cmd = (action, parameters) => game.bridge.execute({ action, parameters });

test.each([
  [null, /must be an object/], [[], /must be an object/], [{ action: 'eval', parameters: { code: '1' } }, /unsupported action/], [{ action: 'constructor' }, /unsupported action/],
  [{ action: '__proto__' }, /unsupported action/], [{ action: 'transform' }, /missing parameter "mode"/], [{ action: 'transform', parameters: { mode: 'boat' } }, /must be one of/],
  [{ action: 'start_race', parameters: { opponents: 99 } }, /between 0 and 4/], [{ action: 'start_race', parameters: { opponents: 1.5 } }, /whole number/],
  [{ action: 'start_race', parameters: { opponents: '3' } }, /must be a number/], [{ action: 'drive', parameters: { throttle: NaN } }, /between/],
  [{ action: 'pause', parameters: { code: 'x' } }, /unknown parameter/], [{ action: 'pause', script: 'x' }, /unknown field/],
])('rejects %j', async (input, error) => {
  const r = await game.bridge.execute(input);
  expect(r.ok).toBe(false);
  expect(r.error).toMatch(error);
});

test('commands that need a world say so', async () => {
  expect((await cmd('get_player')).error).toMatch(/no world is loaded/);
});

test('outside sessions are refused until authorised', async () => {
  expect(await game.bridge.execute({ action: 'get_status' }, 'agent')).toEqual({ ok: false, error: 'external control is not authorised' });
  game.bridge.external = true;
  expect((await game.bridge.execute({ action: 'get_status', id: 7 }, 'agent'))).toMatchObject({ id: 7, ok: true });
  game.bridge.external = false;
});

test('an agent can start a race, watch it, transform and change world', async () => {
  const r = await cmd('start_race', { environment: 'titan_highway', opponents: 3, difficulty: 'normal' });
  expect(r.result.racers).toHaveLength(4);
  await cmd('set_autopilot', { enabled: true });
  await cmd('step', { ticks: 900 });
  const { result } = await cmd('get_status');
  expect(result).toMatchObject({ environment: 'titan_highway', race: { state: 'running' } });
  expect(() => JSON.stringify(result)).not.toThrow();
  const opponents = (await cmd('get_opponents')).result;
  for (const o of opponents) {
    expect(STATES).toContain(o.ai.state);
    expect(o.road.distance).toBeGreaterThan(50);
  }
  await cmd('set_environment', { environment: 'verdant_wild' });
  expect((await cmd('transform', { mode: 'robot' })).ok).toBe(true);
  await cmd('step', { ticks: 120 });
  expect((await cmd('get_player')).result.mode).toBe('robot');
});

test('drivers really use their states', async () => {
  const seen = new Set();
  for (const [environment, type] of [['nexus_city', 'circuit'], ['titan_highway', 'transform_challenge']]) {
    await cmd('start_race', { environment, type, opponents: 4, laps: 1 });
    await cmd('set_autopilot', { enabled: true });
    for (let i = 0; i < 120 * 60; i++) { game.step(1 / 60); for (const o of game.opponents) seen.add(o.ai.state); }
  }
  for (const s of ['IDLE', 'FOLLOWING_TRACK', 'ACCELERATING', 'BRAKING', 'OVERTAKING', 'AVOIDING_OBSTACLE', 'USING_NITRO', 'TRANSFORMING', 'FINISHED']) expect(seen).toContain(s);
});

test('a stuck driver recovers', async () => {
  await cmd('free_roam', { environment: 'titan_highway' });
  const { core, ai } = game.spawnOpponent('pulse');
  const s = 900, { track } = game.env, p = track.pointAt(s, track.half - 1.2);
  game.env.traffic.enabled = false;
  core.teleport(p.x, p.y, p.z, track.yawAt(s) + Math.PI / 2); // nose against the barrier
  run(game, 14);
  expect(ai.recoveries).toBeGreaterThan(0);
  expect(track.delta(s, core.road.s)).toBeGreaterThan(60);
});

test('harder opponents are faster', async () => {
  const progress = {};
  for (const difficulty of ['easy', 'hard']) {
    await cmd('start_race', { environment: 'titan_highway', opponents: 1, difficulty });
    game.director.adaptive = false;
    run(game, 45);
    progress[difficulty] = game.race.racers[0].progress;
  }
  game.director.adaptive = true;
  expect(progress.hard).toBeGreaterThan(progress.easy * 1.1);
});

test.each([
  ['Start a highway race with three opponents.', 'start_race', { environment: 'titan_highway', opponents: 3 }],
  ['Create a jungle exploration mission.', 'start_mission', { environment: 'verdant_wild', type: 'activate' }],
  ['Increase AI difficulty.', 'set_difficulty', { change: 'up' }], ['Make the race more challenging.', 'set_difficulty', { change: 'up' }],
  ['Spawn two robotic competitors.', 'spawn_opponent', {}], ['Switch the environment to Nexus City.', 'set_environment', { environment: 'nexus_city' }],
  ['Start a time trial.', 'start_race', { type: 'time_trial' }], ['Enable free exploration.', 'free_roam', {}],
  ['Start a difficult jungle race.', 'start_race', { environment: 'verdant_wild', type: 'offroad', difficulty: 'hard' }], ['Switch to robot mode.', 'transform', { mode: 'robot' }],
])('the Director understands: %s', (text, action, parameters) => {
  const c = game.director.interpret(text);
  expect(c[0]).toMatchObject({ action, parameters });
  expect(c).toHaveLength(text.includes('two') ? 2 : 1);
});
test('the Director admits what it does not understand', async () => {
  expect((await game.bridge.say('bake a cake')).ok).toBe(false);
});

test.each(Object.keys(MISSION_TYPES))('mission %s can be completed in every world', async (type) => {
  for (const environment of ENVIRONMENTS) {
    await cmd('start_mission', { type, environment });
    game.env.traffic.enabled = false;
    let ended = null;
    const off = game.events.on('missionEnd', (e) => { ended = e; });
    const { player } = game;
    if (type !== 'collect' && type !== 'courier') { await cmd('transform', { mode: 'robot' }); run(game, 1.6); }
    if (type === 'survey') { await cmd('transform', { mode: 'flight' }); run(game, 0.1); }
    for (let n = 0; n < 12 && !ended; n++) {
      const t = game.missions.focus;
      if (type === 'survey') player.body.setTranslation({ x: t.x, y: t.y, z: t.z }, true);
      else if (type === 'smash') player.teleport(t.x, game.env.groundAt(t.x, t.z - 2.4), t.z - 2.4, 0);
      else player.teleport(t.x, t.y - (t.kind === 'core' ? 1.3 : 0), t.z, 0);
      game.script = { input: { attack: type === 'smash' }, until: game.time + 3 };
      run(game, type === 'smash' || type === 'activate' ? 3 : 0.2);
    }
    off();
    expect(ended?.success, environment).toBe(true);
  }
});

let relay;
afterAll(() => relay?.close());
test('the relay needs the token, blocks other sites and carries commands', async () => {
  relay = createRelay({ token: 'secret-token', port: 0 });
  await new Promise((r) => relay.on('listening', r));
  const url = `ws://127.0.0.1:${relay.address().port}`;
  const connect = (hello, options) => new Promise((resolve) => {
    const ws = new WebSocket(url, options);
    ws.on('open', () => ws.send(JSON.stringify(hello)));
    ws.on('message', () => resolve(ws));
    ws.on('close', (code) => resolve(code));
    ws.on('error', () => resolve('blocked'));
  });
  expect(await connect({ role: 'agent', token: 'wrong' })).toBe(4001);
  expect(await connect({ role: 'agent', token: 'secret-token' }, { origin: 'https://example.com' })).toBe('blocked');
  const page = await connect({ role: 'game', token: 'secret-token' }, { origin: 'http://127.0.0.1:5190' });
  page.on('message', (raw) => { const m = JSON.parse(raw); page.send(JSON.stringify({ type: 'response', ref: m.ref, response: { ok: true, echo: m.command.action } })); });
  const agent = await connect({ role: 'agent', token: 'secret-token' });
  const reply = new Promise((r) => agent.on('message', (raw) => r(JSON.parse(raw))));
  agent.send(JSON.stringify({ action: 'get_status' }));
  expect(await reply).toEqual({ ok: true, echo: 'get_status' });
});
