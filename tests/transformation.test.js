import { Group, Mesh, BoxGeometry, MeshBasicMaterial, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { VehicleModel } from '../src/vehicles/VehicleModel.js';
import { CHARACTER_IDS, makeSpec } from '../src/vehicles/VehicleConfig.js';
import { rideHeight, STAGES } from '../src/transformation/TransformationSequence.js';
import { Transformer } from '../src/transformation/Transformer.js';
import { newGame, run, scenario } from './helpers.js';

test('scenario: transformation', () => scenario('transformation'));
test('scenario: flight', () => scenario('flight'));

const pose = (model, p) => {
  model.setProgress(p);
  model.position.y = rideHeight(p);
  model.updateMatrixWorld(true);
  return Object.fromEntries(Object.entries(model.joints).map(([k, j]) => [k, j.getWorldPosition(new Vector3())]));
};

test.each(CHARACTER_IDS)('%s: every joint moves smoothly from vehicle to robot', (id) => {
  const model = new VehicleModel(makeSpec(id));
  let last = pose(model, 0);
  for (let p = 0.01; p <= 1.0001; p += 0.01) {
    const now = pose(model, Math.min(p, 1));
    for (const k in now) expect(now[k].distanceTo(last[k]), `${k} at ${p.toFixed(2)}`).toBeLessThan(0.28);
    last = now;
  }
});

test('proportions are right at both ends, and nothing sinks into the ground on the way', () => {
  const model = new VehicleModel(makeSpec('axiom'));
  const bounds = (p) => {
    pose(model, p);
    let lo = Infinity, hi = -Infinity;
    const v = new Vector3();
    model.traverseVisible((o) => {
      if (!o.isMesh) return;
      const a = o.geometry.attributes.position;
      for (let i = 0; i < a.count; i += 3) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
    });
    return { lo, hi };
  };
  expect(bounds(0).hi).toBeLessThan(1.7);
  expect(bounds(1).hi).toBeGreaterThan(4);
  for (let p = 0; p <= 1; p += 0.05) expect(bounds(p).lo, `at ${p.toFixed(2)}`).toBeGreaterThan(-0.15);
});

test('the sequence plays backwards through the same stages', () => {
  const t = new Transformer(1), seen = [[], []];
  t.request('robot');
  while (t.active) seen[0].push(...t.step(1 / 60));
  t.request('vehicle');
  while (t.active) seen[1].push(...t.step(1 / 60));
  for (const list of seen) expect([...list].sort()).toEqual(Object.keys(STAGES).sort());
  expect(seen[0].indexOf('head')).toBeGreaterThan(seen[0].indexOf('hood'));
  expect(seen[1].indexOf('head')).toBeLessThan(seen[1].indexOf('hood'));
});

test('modelled parts can replace a joint without moving it', () => {
  const model = new VehicleModel(makeSpec('axiom')), root = new Group();
  const part = new Mesh(new BoxGeometry(1, 0.1, 1), new MeshBasicMaterial());
  part.name = 'hood';
  part.position.set(0, 0.4, 1.5);
  root.add(part);
  expect(model.replaceParts(root)).toEqual(['hood']);
  model.updateMatrixWorld(true);
  expect(part.getWorldPosition(new Vector3()).distanceTo(new Vector3(0, 0.4, 1.5))).toBeLessThan(1e-3);
});

test('refuses to stand up under a low roof and refuses flight while racing', async () => {
  const game = await newGame();
  await game.startFreeRoam('nexus_city');
  const { player } = game;
  run(game, 0.5);
  game.physics.addBox({ x: player.position.x, y: player.position.y + 3, z: player.position.z, hx: 4, hy: 0.2, hz: 4 });
  run(game, 0.1);
  expect(player.requestMode('robot')).toBe('not enough headroom');
  await game.startRace({ environment: 'nexus_city', type: 'time_trial' });
  run(game, 4);
  expect(game.player.requestMode('flight')).toMatch(/disabled during races/);
});
