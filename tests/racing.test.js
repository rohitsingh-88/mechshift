import { expect, test } from 'vitest';
import { newGame, run, scenario } from './helpers.js';

test('scenario: environment tour', () => scenario('environment_tour'));

test('nobody moves during the countdown and laps are counted', async () => {
  const game = await newGame();
  await game.startRace({ environment: 'nexus_city', type: 'circuit', laps: 2 });
  const from = game.cores.map((c) => c.position.clone());
  run(game, 3);
  expect(game.race.state).toBe('countdown');
  game.cores.forEach((c, i) => expect(c.position.distanceTo(from[i])).toBeLessThan(0.3));
  const laps = [];
  game.events.on('lap', ({ racer, lap }) => racer.core.isPlayer && laps.push(lap));
  game.setAutopilot(true);
  run(game, 180);
  expect(laps).toEqual([2]);
  expect(game.race.results.completed).toBe(true);
});

test('a time trial runs alone and pays credits', async () => {
  const game = await newGame();
  const before = game.save.data.credits;
  await game.startRace({ environment: 'nexus_city', type: 'time_trial', opponents: 3 });
  expect(game.opponents).toHaveLength(0);
  game.setAutopilot(true);
  run(game, 110);
  expect(game.race.results.time).toBeGreaterThan(30);
  expect(game.save.data.credits).toBe(before + 250);
});

test('a shift gate refuses the wrong form', async () => {
  const game = await newGame();
  await game.startRace({ environment: 'titan_highway', type: 'transform_challenge', opponents: 0 });
  run(game, 4);
  const r = game.race.racers[0], i = game.race.gates.findIndex((g) => g.mode === 'robot'), gate = game.race.gates[i], { track } = game.env;
  let refused = 0;
  game.events.on('gateRefused', () => refused++);
  r.passed = i;
  const p = track.pointAt(gate.s - 12), yaw = track.yawAt(gate.s - 12);
  const approach = () => { game.player.teleport(p.x, p.y, p.z, yaw); game.script = { input: { throttle: 1 }, until: game.time + 3 }; };
  approach();
  run(game, 2);
  expect(refused).toBe(1);
  expect(r.passed).toBe(i);
  game.script = null;
  game.player.teleport(p.x, p.y, p.z, yaw);
  run(game, 0.5);
  expect(game.player.requestMode('robot')).toBeNull();
  run(game, 2);
  approach();
  run(game, 3);
  expect(r.passed).toBe(i + 1);
});

test('worlds can be swapped repeatedly without keeping the old one', async () => {
  const game = await newGame();
  for (const env of ['nexus_city', 'verdant_wild', 'titan_highway', 'nexus_city']) {
    const old = game.physics;
    await game.startFreeRoam(env);
    expect(game.env.id).toBe(env);
    expect(game.physics).not.toBe(old);
    run(game, 0.5);
    expect(game.player.grounded).toBe(true);
  }
});
