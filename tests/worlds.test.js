import { beforeAll, describe, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { signalAt } from '../src/environments/city/CityLife.js';
import { ENVIRONMENTS } from '../src/utils/Constants.js';
import { newGame, place, run } from './helpers.js';

let game;
beforeAll(async () => { game = await newGame(); });
const cmd = (action, parameters) => game.bridge.execute({ action, parameters });
const drive = (seconds, input) => { game.script = { input, until: game.time + seconds }; run(game, seconds); };

describe.each(ENVIRONMENTS)('%s', (id) => {
  beforeAll(() => game.startFreeRoam(id));

  test('the whole lap is solid road, except where the deck is broken', () => {
    const { track, holes } = game.env, missing = [];
    for (let s = 0; s < track.length; s += 6) for (const lat of [-track.half + 1, 0.5, track.half - 1]) {
      if (holes.some((h) => s > h.from - 3 && s < h.to + 3)) continue;
      const p = track.pointAt(s, lat), hit = game.physics.raycast(p.x, p.y + 2.8, p.z, 0, -1, 0, 5, undefined, true);
      if (!hit || Math.abs(hit.distance - 2.8) > 2.2) missing.push(`${Math.round(s)}/${lat.toFixed(1)}`);
    }
    expect(missing).toEqual([]);
  });
  test('nothing solid stands on the road by accident', () => {
    const { track, boxes, cylinders } = game.env, bad = [];
    for (const o of [...boxes, ...cylinders]) {
      const n = track.nearest(o.x, o.y, o.z), r = o.r ?? Math.min(o.hx, o.hz), low = o.r ? o.y : o.y - o.hy;
      if (Math.abs(n.lat) + r < track.half - 0.5 && low < track.py[n.index] + 4 && low + (o.h ?? o.hy * 2) > track.py[n.index] + 0.5) bad.push(o.kind ?? 'cylinder');
    }
    expect(bad).toEqual([]);
  });
  test('its own events start, and the agent hears about the ones that cannot', async () => {
    for (const event of game.env.raceEvents) expect((await cmd('trigger_event', { event })).ok, event).toBe(true);
    for (const event of ['sandstorm', 'steam_burst']) if (!game.env.raceEvents.includes(event)) expect((await cmd('trigger_event', { event })).error).toMatch(/does not happen/);
    run(game, 3);
    expect((await cmd('get_errors')).result).toEqual({ errors: [], problems: [] });
  });
});

test('the road leans into its bends', async () => {
  await game.startFreeRoam('titan_highway');
  const { track } = game.env, a = new Vector3(), b = new Vector3();
  let i = 0;
  for (let k = 0; k < track.count; k++) if (Math.abs(track.curvature[k]) > Math.abs(track.curvature[i])) i = k;
  const s = i * track.spacing, inside = Math.sign(track.curvature[i]) * 6;
  const right = track.pointAt(s, 6, a).y - track.pointAt(s, -6, b).y;
  expect(Math.abs(right)).toBeGreaterThan(0.3);
  // One side is lower, and it is the side the bend turns towards
  const p = track.pointAt(s), ahead = track.pointAt(s + 12), back = track.pointAt(s - 12), mid = ahead.add(back).multiplyScalar(0.5);
  const low = track.pointAt(s, right < 0 ? 6 : -6);
  expect(Math.sign((mid.x - p.x) * (low.x - p.x) + (mid.z - p.z) * (low.z - p.z))).toBe(1);
  expect(inside).not.toBe(0);
});

test.each(['titan_highway', 'ironworks_nine'])('%s: the broken deck can be jumped, driven round and fallen through', async (id) => {
  await game.startFreeRoam(id);
  const { env, player } = game, { track } = env, h = env.holes[0], side = h.lo === 0 ? 1 : -1;
  const cross = (lat, speed) => {
    place(game, h.from - 20, lat);
    const yaw = track.yawAt(h.from - 20);
    player.body.setLinvel({ x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed }, true);
    let low = Infinity, air = 0;
    game.script = { input: { throttle: 0.6 }, until: game.time + 4 };
    for (let i = 0; i < 240 && track.delta(h.to, player.road.s) < 6; i++) {
      game.step(1 / 60);
      low = Math.min(low, player.position.y - track.py[player.road.index]);
      air = Math.max(air, player.vehicle.airTime);
    }
    game.script = null;
    return { low, air };
  };
  const jump = cross((side * track.half) / 2, 40);
  expect(jump.low).toBeGreaterThan(-0.5);
  expect(jump.air).toBeGreaterThan(0.3);
  expect(cross((-side * track.half) / 2, 30).low).toBeGreaterThan(0);
  // A reset beside the hole lands on the half that is still there
  game.resetCore(player, (h.from + h.to) / 2);
  run(game, 1.5);
  expect(player.position.y).toBeGreaterThan(track.py[player.road.index]);
  expect(player.grounded).toBe(true);
});

test('a machine set down on another is not launched', async () => {
  await game.startFreeRoam('nexus_city');
  const { core, ai } = game.spawnOpponent('titan');
  ai.step = () => {};
  Object.assign(core.input, { throttle: 0, brake: 0, steer: 0, nitro: false });
  place(game, 300);
  const p = game.env.track.pointAt(300);
  core.teleport(p.x, p.y + 0.4, p.z, game.env.track.yawAt(300));
  let top = 0;
  for (let i = 0; i < 180; i++) { game.step(1 / 60); top = Math.max(top, core.position.y - p.y, game.player.position.y - p.y); }
  expect(top).toBeLessThan(4);
});

test('alternate routes leave the road and come back to it', async () => {
  for (const id of ENVIRONMENTS) {
    await game.startFreeRoam(id);
    const { branches, track } = game.env;
    for (const b of branches) {
      expect(track.nearest(...b.pointAt(0).toArray()).lat).toBeCloseTo(0, 0);
      expect(track.nearest(...b.pointAt(b.length).toArray()).lat).toBeCloseTo(0, 0);
      for (let d = 0; d < b.length; d += 6) {
        const p = b.pointAt(d), hit = game.physics.raycast(p.x, p.y + 2, p.z, 0, -1, 0, 5, undefined, true);
        expect(hit, `${id} ${b.name} at ${d}`).not.toBeNull();
      }
    }
  }
});

test('barriers shatter at speed and hold at walking pace', async () => {
  await game.startFreeRoam('nexus_city');
  const seen = [];
  game.events.on('shattered', (e) => seen.push(e.loose.kind));
  const hit = (speed) => {
    const { track } = game.env, s = 330;
    place(game, s);
    const p = track.pointAt(s + 12), yaw = track.yawAt(s);
    game.dropLoose([{ kind: 'barrier', x: p.x, y: p.y + 0.55, z: p.z }]);
    game.player.body.setLinvel({ x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed }, true);
    run(game, 1.6);
  };
  hit(7);
  expect(seen).toEqual([]);
  hit(32);
  expect(seen).toContain('barrier');
});

test('dropped objects never pile up without limit', async () => {
  await game.startFreeRoam('titan_highway');
  for (let i = 0; i < 12; i++) { game.dropRocks(7); run(game, 0.2); }
  expect(game.env.dropped.length).toBeLessThanOrEqual(36);
  expect(game.env.crates.length).toBe(game.env.crateBodies.length);
});

test('sandstorms blow over; steam pushes only machines close to a vent', async () => {
  await game.startFreeRoam('ember_dunes');
  game.env.startEvent('sandstorm');
  run(game, 1);
  expect(game.env.storm).toBe(1);
  run(game, 20);
  expect(game.env.storm).toBe(0);
  await game.startFreeRoam('ironworks_nine');
  const { env, player } = game, v = env.steam[0], n = env.track.nearest(v.x, 0, v.z);
  const pushed = (lat) => { place(game, n.s, lat); run(game, 0.5); env.startEvent('steam_burst'); const from = player.position.clone(); run(game, 1); env.steamBurst = 0; return from.distanceTo(player.position); };
  expect(pushed(Math.sign(n.lat) * (env.track.half - 1.4))).toBeGreaterThan(pushed(-Math.sign(n.lat) * (env.track.half - 1.4)));
});

test('city signals never let crossing traffic go together, and cars respect them and each other', async () => {
  for (let t = 0; t < 60; t += 0.25) for (const c of [-3, 0, 2]) expect(signalAt(t, c, 1, true) !== 'red' && signalAt(t, c, 1, false) !== 'red').toBe(false);
  await game.startFreeRoam('nexus_city');
  const { life } = game.env, moved = life.people.map((p) => p.position.clone());
  for (let i = 0; i < 40 * 60; i++) {
    game.step(1 / 60);
    if (i % 30) continue;
    for (const loop of life.loops) loop.cars.forEach((c, k) => {
      const ahead = loop.cars[(k + 1) % loop.cars.length];
      expect((ahead.s - c.s + loop.pts.length) % loop.pts.length).toBeGreaterThan(4.6);
    });
  }
  expect(life.people.filter((p, i) => p.position.distanceTo(moved[i]) > 1).length).toBeGreaterThan(life.people.length * 0.8);
});

test('people step away from a machine coming at them', async () => {
  await game.startFreeRoam('nexus_city');
  run(game, 0.5);
  const p = game.env.life.people[0], { player } = game;
  player.teleport(p.position.x + 10, 0, p.position.z, -Math.PI / 2);
  player.body.setLinvel({ x: -14, y: 0, z: 0 }, true);
  run(game, 0.35);
  expect(p.dodge).toBeGreaterThan(0.4);
});

test('an agent can read the physics and switch surprise events off', async () => {
  await game.startFreeRoam('ember_dunes');
  place(game, 200);
  drive(2, { throttle: 1 });
  const { result } = await cmd('get_physics');
  expect(result.wheels).toHaveLength(4);
  expect(result.wheels.every((w) => w.contact)).toBe(true);
  expect((await cmd('set_race_events', { enabled: 'yes' })).ok).toBe(false);
  await cmd('set_race_events', { enabled: false });
  await cmd('start_race', { environment: 'titan_highway', opponents: 2 });
  await cmd('set_autopilot', { enabled: true });
  let events = 0;
  const off = game.events.on('directorEvent', () => events++);
  run(game, 70);
  expect(events).toBe(0);
  await cmd('set_race_events', { enabled: true });
  run(game, 45);
  expect(events).toBeGreaterThan(0);
  off?.();
});
