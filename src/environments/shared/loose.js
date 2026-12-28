import { BoxGeometry, CylinderGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boulder } from './nature.js';
import { built } from './roadwork.js';

const box = (w, h, d, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r0, r1, h, y = 0, n = 14) => new CylinderGeometry(r0, r1, h, n).translate(0, y, 0);
const lit = (color, k = 0.7) => new MeshStandardMaterial({ color: 0x0a0605, emissive: color, emissiveIntensity: k });

/** What each loose object looks like: [geometry, material] pairs centred on its body. */
const LOOKS = {
  crate: () => [
    [mergeGeometries([box(1.32, 1.32, 1.32), ...[-0.35, 0, 0.35].flatMap((y) => [box(1.35, 0.05, 1.35, 0, y, 0)])]), built({ color: 0xb8713a, metalness: 0.2, roughness: 0.7 }, 0, 0.5, { grime: 0.8 })],
    [mergeGeometries([-1, 1].flatMap((x) => [...[-1, 1].flatMap((z) => [box(0.12, 1.4, 0.12, x * 0.64, 0, z * 0.64)]), ...[-1, 1].flatMap((y) => [box(0.12, 0.12, 1.4, x * 0.64, y * 0.64, 0), box(1.4, 0.12, 0.12, 0, y * 0.64, x * 0.64)])])), built({ color: 0x3a3f46, metalness: 0.5, roughness: 0.6 }, 0, 0.5)],
  ],
  cone: () => [
    [mergeGeometries([tube(0.035, 0.19, 0.66, 0.02), box(0.4, 0.05, 0.4, 0, -0.33, 0)]), new MeshStandardMaterial({ color: 0xe2521a, roughness: 0.75 })],
    [mergeGeometries([tube(0.088, 0.122, 0.13, 0.08), tube(0.135, 0.16, 0.08, -0.1)]), new MeshStandardMaterial({ color: 0xe6e8ea, roughness: 0.4 })],
  ],
  barrel: () => [
    [mergeGeometries([tube(0.3, 0.3, 0.9, 0, 18), ...[-0.42, -0.14, 0.14, 0.42].map((y) => tube(0.325, 0.325, 0.045, y, 18))]), built({ color: 0x2f6f8f, metalness: 0.35, roughness: 0.6 }, 0, 0.6, { grime: 1 })],
    [tube(0.306, 0.306, 0.16, 0, 18), new MeshStandardMaterial({ color: 0xe6b422, roughness: 0.6 })],
  ],
  barrier: () => [
    [mergeGeometries([box(1.96, 0.32, 0.56, 0, -0.36, 0), box(1.9, 0.44, 0.36, 0, 0.0, 0), box(1.86, 0.3, 0.24, 0, 0.36, 0)]), built({ color: 0xc9ccd0, roughness: 0.8 }, 0, 0.4, { grime: 0.7 })],
    [mergeGeometries([-0.66, 0, 0.66].map((x) => box(0.3, 0.3, 0.262, x, 0.36, 0))), new MeshStandardMaterial({ color: 0xd8481a, roughness: 0.7 })],
    [mergeGeometries([-0.8, 0.8].map((x) => box(0.12, 0.09, 0.12, x, 0.55, 0))), lit(0xff8a2a, 1.4)],
  ],
  sign: () => [
    [mergeGeometries([box(1.5, 0.95, 0.06, 0, 0.5, 0), box(0.07, 1.9, 0.07, -0.55, -0.05, -0.05), box(0.07, 1.9, 0.07, 0.55, -0.05, -0.05), box(0.12, 0.06, 0.8, -0.55, -0.97, 0), box(0.12, 0.06, 0.8, 0.55, -0.97, 0)]), new MeshStandardMaterial({ color: 0x24282e, roughness: 0.7, metalness: 0.4 })],
    [mergeGeometries([-0.4, 0, 0.4].flatMap((x) => [1, -1].map((k) => new BoxGeometry(0.12, 0.5, 0.075).rotateZ(k * 0.7).translate(x, 0.5 + k * 0.17, 0)))), lit(0xff9a24, 1.0)],
  ],
  rock: () => [[boulder(2, 3.3).scale(0.82, 0.86, 0.86), built({ color: 0xb4a898, roughness: 0.95 }, 4, 0.35)]],
};
/** Colour of the pieces when one is smashed. */
export const DEBRIS = { crate: 0x8a4c20, cone: 0xe2521a, barrel: 0x2f6f8f, barrier: 0xb9bcc0, sign: 0x3a3f46, rock: 0x7d7468 };

const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1), none = new Vector3(0, 0, 0);

/** Draws every loose object where the physics has it, one draw call per part of each kind. */
export class LooseObjects {
  constructor(kit) {
    this.kit = kit;
    this.looks = {};
    this.sets = [];
  }
  rebuild() {
    for (const s of this.sets) for (const mesh of s.meshes) { mesh.removeFromParent(); mesh.dispose(); }
    const { crates } = this.kit.env;
    this.sets = [...new Set(crates.map((c) => c.kind))].map((kind) => {
      const list = crates.filter((c) => c.kind === kind);
      this.looks[kind] ??= LOOKS[kind]();
      const meshes = this.looks[kind].map(([geometry, material]) => {
        this.kit.atmosphere?.(material);
        const mesh = new InstancedMesh(geometry, material, list.length);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.kit.scene.add(mesh);
        return mesh;
      });
      return { list, meshes, still: new Uint8Array(list.length) };
    });
  }
  update() {
    for (const { list, meshes, still } of this.sets) {
      let changed = false;
      list.forEach((c, i) => {
        if (still[i] === 2) return;
        const resting = c.broken || c.body.isSleeping();
        still[i] = resting ? still[i] + 1 : 0; // write the resting pose once more, then leave it alone
        if (c.broken) m.compose(none, q.identity(), none);
        else m.compose(p.copy(c.body.translation()), q.copy(c.body.rotation()), one);
        for (const mesh of meshes) mesh.setMatrixAt(i, m);
        changed = true;
      });
      if (changed) for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    }
    for (const { list, still } of this.sets) list.forEach((c, i) => { if (still[i] && !c.broken && !c.body.isSleeping()) still[i] = 0; });
  }
}
