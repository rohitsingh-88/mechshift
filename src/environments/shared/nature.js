import { IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { fbm, makeRng, smoothstep } from '../../utils/MathUtils.js';
import { leafMaterial, tuft, TUFT_SHIFT } from '../jungle/plants.js';
import { patch, wind } from './shading.js';

const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), s = new Vector3(), UP = new Vector3(0, 1, 0);
const CELL = 9;

/**
 * Grass, herbs and ferns in a square of cells that slides along with the camera.
 * @param o.grows (x, z, y, shade, roll) => boolean, o.shade (x, z) => 0..1, o.size (y) => scale, o.color tint, o.herbs share of non-grass
 */
export function groundCover(kit, o) {
  const { cover: reach, coverDensity, samples } = kit.quality;
  if (!reach) return;
  const { env } = kit, { track } = env, perCell = Math.round(coverDensity * (o.density ?? 1)), SIDE = reach * 2 + 1, n = SIDE * SIDE * perCell, edge = CELL * reach;
  const material = wind(leafMaterial(kit.sunDir, samples >= 4, o.color), kit.time, 1.01);
  patch(material, 'cover', {
    uniforms: { coverEdge: { value: edge } },
    vertexHead: 'attribute vec2 shift; uniform float coverEdge;\n',
    vertex: [['#include <uv_vertex>', '@\n vMapUv += shift;'],
      ['#include <begin_vertex>', '@\n transformed *= smoothstep(coverEdge, coverEdge * 0.72, distance(instanceMatrix[3].xyz, cameraPosition));']],
  });
  const geometry = tuft(), mesh = new InstancedMesh(geometry, material, n), shift = new InstancedBufferAttribute(new Float32Array(n * 2), 2);
  geometry.setAttribute('shift', shift);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.layers.set(1);
  kit.scene.add(mesh);
  const owner = new Array(SIDE * SIDE).fill(''), herbs = o.herbs ?? 1;
  const fill = (cx, cz, slot) => {
    const rng = makeRng((cx * 73856093) ^ (cz * 19349663));
    for (let i = 0; i < perCell; i++) {
      const at = slot * perCell + i, x = (cx + rng()) * CELL, z = (cz + rng()) * CELL, y = env.groundAt(x, z), k = rng(), size = rng.range(0.55, 1.25), yaw = rng() * 6.28, roll = rng();
      const near = track.nearXZ(x, z, 12), shade = o.shade?.(x, z) ?? 0, out = near ? near.dist - track.half : 9;
      const slope = Math.abs(env.groundAt(x + 1, z) - y) + Math.abs(env.groundAt(x, z + 1) - y);
      const ok = out > 0.9 + k * 0.8 && slope < 0.95 && !env.branches.some((b) => b.covers(near ? near.index * track.spacing : 0) && b.nearest(x, z).dist < b.half) && o.grows(x, z, y, shade, roll);
      m4.compose(v.set(x, y - 0.05, z), q.setFromAxisAngle(UP, yaw), s.setScalar(ok ? size * smoothstep(0.6, 2.4, out) * (o.size?.(y) ?? 1) : 0));
      mesh.setMatrixAt(at, m4);
      shift.setXY(at, ...TUFT_SHIFT[k < (0.18 + shade * 0.35) * herbs ? 'herb' : k < (0.3 + shade * 0.5) * herbs ? 'fern' : 'grass']);
    }
    for (const a of [mesh.instanceMatrix, shift]) { a.addUpdateRange(slot * perCell * a.itemSize, perCell * a.itemSize); a.needsUpdate = true; }
  };
  mesh.instanceMatrix.onUpload(() => mesh.instanceMatrix.clearUpdateRanges());
  shift.onUpload(() => shift.clearUpdateRanges());
  kit.updaters.push((dt, t, cam) => {
    const cx = Math.floor(cam.x / CELL), cz = Math.floor(cam.z / CELL);
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const a = cx + i, b = cz + j, slot = (((b % SIDE) + SIDE) % SIDE) * SIDE + (((a % SIDE) + SIDE) % SIDE), key = `${a},${b}`;
      if (owner[slot] !== key) { owner[slot] = key; fill(a, b, slot); }
    }
  });
}

/** Boulder with flat facets cut from a ball, then roughened. */
export function boulder(detail, seed) {
  const g = new IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    let k = 1;
    for (let f = 0; f < 9; f++) { const a = f * 2.4 + seed, h = 1 - (f / 9) * 2, r = Math.sqrt(1 - h * h), d = x * Math.cos(a) * r + y * h + z * Math.sin(a) * r; if (d > 0.72) k = Math.min(k, 0.72 / d); }
    k *= 0.9 + fbm(x * 2.2 + seed, y * 2.2 + z * 1.7, 3) * 0.22;
    p.setXYZ(i, x * k * 1.12, y * k * 0.82, z * k);
  }
  g.computeVertexNormals();
  return g;
}
