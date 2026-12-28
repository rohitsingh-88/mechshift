import { expect, test } from 'vitest';
import { newGame, place, run, scenario } from './helpers.js';

test('scenario: driving basics', () => scenario('driving_basics'));
test('scenario: ramp jump', () => scenario('ramp_jump'));

test('a parked car settles and stays still', async () => {
  const game = await newGame();
  await game.startFreeRoam('nexus_city');
  place(game, 6);
  run(game, 2);
  const at = game.player.position.clone();
  run(game, 3);
  expect(game.player.position.distanceTo(at)).toBeLessThan(0.1);
  expect(game.player.vehicle.grounded).toBe(4);
  for (const w of game.player.vehicle.wheels) expect(w.compression).toBeGreaterThan(0.03);
});

test('full throttle while rolling slowly backwards never corrupts the body', async () => {
  const game = await newGame();
  await game.startFreeRoam('titan_highway');
  place(game, 890);
  game.script = { input: { brake: 1 }, until: game.time + 0.4 };
  run(game, 0.4);
  expect(game.player.vehicle.speed).toBeLessThan(0);
  game.script = { input: { throttle: 1 }, until: game.time + 2 };
  run(game, 2);
  expect(game.player.body.isEnabled()).toBe(true);
  expect(game.player.vehicle.speed).toBeGreaterThan(10);
});

test('dirt gives less grip than asphalt: slower launch and longer stop', async () => {
  const measure = async (env) => {
    const game = await newGame();
    await game.startFreeRoam(env);
    place(game, env === 'verdant_wild' ? 40 : 890);
    game.env.boosts.length = 0;
    game.script = { input: { throttle: 1 }, until: Infinity };
    run(game, 1.5);
    const launch = game.player.speed;
    game.script = { input: { brake: 1 }, until: Infinity };
    let t = 0;
    while (game.player.vehicle.speed > 1 && t < 6) { run(game, 1 / 60); t += 1 / 60; }
    return { launch, decel: launch / t };
  };
  const road = await measure('titan_highway'), dirt = await measure('verdant_wild');
  expect(dirt.launch).toBeLessThan(road.launch * 0.95);
  expect(dirt.decel).toBeLessThan(road.decel * 0.9);
});

test('walls stop the car, cost health and never let it through', async () => {
  const game = await newGame();
  await game.startFreeRoam('titan_highway');
  place(game, 890);
  const { player } = game, yaw = game.env.track.yawAt(890) + 0.9;
  const p = player.position.clone();
  player.teleport(p.x, p.y - 0.75, p.z, yaw);
  player.body.setLinvel({ x: Math.sin(yaw) * 40, y: 0, z: Math.cos(yaw) * 40 }, true);
  let widest = 0;
  for (let i = 0; i < 120; i++) { run(game, 1 / 60); widest = Math.max(widest, Math.abs(player.road.lat)); }
  expect(player.health).toBeLessThan(95);
  expect(widest).toBeLessThan(game.env.track.half + 1.5);
});

test('a machine below the ground is returned to the road', async () => {
  const game = await newGame();
  await game.startFreeRoam('verdant_wild');
  game.player.body.setTranslation({ x: 120, y: -30, z: 60 }, true);
  run(game, 1);
  expect(Math.abs(game.player.road.lat)).toBeLessThan(game.env.track.half);
  expect(game.player.grounded).toBe(true);
});

test('the same seed and inputs give exactly the same run', async () => {
  const play = async () => {
    const game = await newGame();
    await game.startRace({ environment: 'verdant_wild', type: 'offroad' });
    game.setAutopilot(true);
    run(game, 20);
    return game.cores.map((c) => c.position.toArray());
  };
  expect(await play()).toEqual(await play());
});

test('a crate dropped on the roof stays outside the cabin', async () => {
  const game = await newGame();
  await game.startFreeRoam('nexus_city');
  place(game, 890);
  run(game, 1);
  const p = game.player.position;
  const crate = game.physics.addDynamicBox({ x: p.x, y: p.y + 2.5, z: p.z, hx: 0.7, hy: 0.7, hz: 0.7, mass: 60 });
  let lowest = Infinity;
  for (let i = 0; i < 60; i++) {
    run(game, 1 / 60);
    const c = crate.translation();
    if (Math.hypot(c.x - p.x, c.z - p.z) < 0.6) lowest = Math.min(lowest, c.y - p.y);
  }
  expect(lowest).toBeGreaterThan(1.2); // half a crate above a 0.7 m roof, less a little give
  expect(lowest).toBeLessThan(2);
});

test('cars that rub together in the jungle do not stay on their sides', async () => {
  const game = await newGame();
  await game.startRace({ environment: 'verdant_wild', type: 'offroad', difficulty: 'easy', opponents: 3 });
  game.setAutopilot(true);
  let tipped = 0; // car-seconds
  for (let i = 0; i < 40 * 60; i++) {
    run(game, 1 / 60);
    for (const c of game.cores) if (c.mode === 'vehicle' && !c.transformer.active && c.vehicle.upright < 0.5) tipped += 1 / 60;
  }
  expect(tipped).toBeLessThan(1);
});
