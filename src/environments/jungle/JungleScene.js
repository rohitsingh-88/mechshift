import { CylinderGeometry, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { fbm } from '../../utils/MathUtils.js';
import { boulder, groundCover } from '../shared/nature.js';
import { LodField } from '../shared/LodField.js';
import { airUniforms } from '../shared/shading.js';
import { GroundMap, groundMaterial, groundUniforms, mossy, terrainGeometry } from './ground.js';
import { drifting, sunShafts, wildlife } from './life.js';
import { plantMaterials, plantModel } from './plants.js';
import { river } from './water.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), s = new Vector3(), UP = new Vector3(0, 1, 0);

function logGeometry() {
  const g = new CylinderGeometry(0.42, 0.55, 1, 12, 14).rotateX(Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.86 + fbm(p.getX(i) * 4 + 3, p.getY(i) * 4 + p.getZ(i) * 9, 3) * 0.3; p.setXY(i, p.getX(i) * k, p.getY(i) * k); }
  g.computeVertexNormals();
  return g;
}

/** Builds everything drawn in the jungle on top of the shared world kit. */
export function buildJungle(kit) {
  const { env, scene, quality, sunDir } = kit, { look } = env;
  const map = new GroundMap(env), uniforms = groundUniforms(map), soft = quality.samples >= 4;
  const air = airUniforms({ color: look.fog.color, sun: 0xd9b46a, sunDir, density: 0.0026, mist: 0.0045, height: 9, clear: 14 });

  const soil = kit.add(terrainGeometry(env), groundMaterial(uniforms, false));
  kit.roadSurface(groundMaterial(uniforms, true)).renderOrder = 4;
  soil.renderOrder = 5; // after the plants, which hide much of it

  const mats = plantMaterials(kit.time, sunDir, soft), far = quality.trees * 0.3 + 12;
  for (const kind of new Set(env.trees.map((t) => t.kind))) {
    const items = env.trees.filter((t) => t.kind === kind), reach = [kind === 'fern' || kind === 'bush' ? 26 : 34 + far * 0.25, kind === 'fern' || kind === 'bush' ? 45 + far : 95 + far, 500];
    const levels = plantModel(kind).map((g, i) => g && {
      to: reach[i],
      parts: [
        g.wood && { geometry: g.wood, material: mats.wood, depth: mats.woodDepth, cast: i < 2 },
        { geometry: g.leaves, material: mats.leaf, depth: mats.depth, cast: i < 2 },
      ].filter(Boolean),
    }).filter(Boolean);
    const field = new LodField(scene, items, levels, kind === 'fern' || kind === 'bush' ? 1 : 0);
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
  kit.owned.push(mats.depth, mats.woodDepth, map.texture, uniforms.groundTex.value);

  const stone = mossy(new MeshStandardMaterial({ color: 0xb6b4a6, roughness: 0.95 }), uniforms, 'rock');
  for (const k of [0, 1, 2]) {
    const some = env.rocks.filter((_, i) => i % 3 === k).map((r) => ({ ...r, y: r.y + r.scale * 0.1 }));
    const field = new LodField(scene, some, [[40, 3], [130, 2], [500, 1]].map(([to, d]) => ({ to, parts: [{ geometry: boulder(d, k * 1.9), material: stone, cast: d > 1 }] })));
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
  const log = mossy(new MeshStandardMaterial({ color: 0x8a6b4c, roughness: 0.95 }), uniforms, 'log', 1.6);
  kit.instanced(logGeometry(), log, env.logs, (l) => m4.compose(v.copy(l), q.copy(l.q), s.set(l.r * 2, l.r * 2, l.length)));

  groundCover(kit, {
    shade: (x, z) => map.at(map.canopy, x, z),
    grows: (x, z, y, shade, roll) => y > 0.12 && fbm(x * 0.06, z * 0.06, 2) + (y < 1.6 ? 0.25 : 0) - shade * 0.18 > 0.3 + roll * 0.3,
    size: (y) => (y < 1.2 ? 1.5 : 1),
  });
  const FALL = 405;
  kit.waterfall({ x: env.riverAt(FALL), z: FALL, height: 34, width: 24 });
  river(kit, { path: '46.0 * sin(vAt.z / 95.0)', slope: '46.0 / 95.0 * cos(vAt.z / 95.0)', uniforms, air, time: kit.time, reflect: quality.reflect, fallZ: FALL - 3 });
  sunShafts(kit, map, look.sun.color, quality.particles);
  drifting(kit, Math.round(420 * quality.particles));
  wildlife(kit, quality.particles);
  return () => {
    const ruin = scene.getObjectByName('ruin-stone');
    if (ruin) { ruin.material.normalMap = null; ruin.material.color.set(0xb0b4a2); mossy(ruin.material, uniforms, 'ruin', 1.5); }
    kit.air = air;
  };
}
