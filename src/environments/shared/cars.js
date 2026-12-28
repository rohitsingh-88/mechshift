import { BoxGeometry, Color, CylinderGeometry, ExtrudeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Shape, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const box = (w, h, d, x, y, z) => new BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
/** Side view (z forward, y up) pushed out to a width with rounded edges. */
const slab = (points, width, bevel) => {
  const s = new Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y)));
  return new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 3 }).translate(0, 0, bevel - width / 2).rotateY(Math.PI / 2);
};
const KINDS = {
  sedan: {
    body: [[2.2, -0.42], [2.25, -0.05], [1.95, 0.12], [0.95, 0.24], [-1.5, 0.26], [-2.15, 0.18], [-2.25, -0.1], [-2.15, -0.42]],
    glass: [[0.98, 0.2], [0.18, 0.66], [-0.95, 0.68], [-1.72, 0.24]], roof: [[0.14, 0.66], [0.1, 0.72], [-0.9, 0.74], [-0.95, 0.68]], w: 1.84, front: 2.27, back: -2.27, y: 0.0,
  },
  van: {
    body: [[2.25, -0.42], [2.3, 0.1], [2.0, 0.3], [1.35, 0.5], [1.05, 1.25], [0.7, 1.36], [-2.2, 1.36], [-2.28, 1.2], [-2.28, -0.42]],
    glass: [[1.86, 0.36], [1.17, 1.2], [0.2, 1.2], [0.2, 0.5]], roof: [[0.6, 1.36], [0.5, 1.42], [-2.1, 1.42], [-2.15, 1.36]], w: 1.9, front: 2.3, back: -2.3, y: 0.1,
  },
};
function model({ body, glass, roof, w, front, back, y }) {
  const wheel = (x, z) => new CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2).translate(x, -0.42, z).toNonIndexed();
  const lamps = (z, a, h) => [1, -1].map((k) => box(a, h, 0.05, k * (w / 2 - a / 2 - 0.12), y, z));
  return {
    paint: mergeGeometries([slab(body, w, 0.1), slab(roof, w - 0.34, 0.06)]),
    dark: mergeGeometries([slab(glass, w - 0.2, 0.05), ...[1, -1].flatMap((k) => [wheel(k * (w / 2 - 0.1), 1.4), wheel(k * (w / 2 - 0.1), -1.38)]), box(w - 0.5, 0.16, 0.06, 0, y - 0.2, front - 0.01), box(w - 0.1, 0.12, 4.2, 0, -0.5, 0)]),
    head: mergeGeometries(lamps(front, 0.42, 0.11)), tail: mergeGeometries([...lamps(back, 0.5, 0.1), box(w - 0.9, 0.03, 0.05, 0, y + 0.03, back)]),
  };
}
const PAINT = [0xc8ccd0, 0x1c2024, 0x6d7780, 0x8f1f1a, 0x1f3f6e, 0xd9d4c6, 0x35504a, 0xa87427].map((c) => new Color(c));
const m4 = new Matrix4(), q = new Quaternion(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);

/** Ordinary cars, one set of draw calls per kind. `list` items hold { position, yaw, kind, seed }. */
export class Cars {
  constructor(kit, list, { lights = true, far = true } = {}) {
    this.sets = ['sedan', 'van'].map((kind) => ({ kind, cars: list.filter((c) => (c.kind ?? 'sedan') === kind) })).filter((s) => s.cars.length).map(({ kind, cars }) => {
      const g = model(KINDS[kind]), on = lights ? 1 : 0.02;
      const meshes = [
        [g.paint, new MeshStandardMaterial({ metalness: 0.35, roughness: 0.32 })], [g.dark, new MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.18, metalness: 0.1 })],
        [g.head, new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.3, emissive: 0xe9f1ff, emissiveIntensity: 2.2 * on })], [g.tail, new MeshStandardMaterial({ color: 0x5a0d0a, roughness: 0.3, emissive: 0xff2214, emissiveIntensity: 1.6 * on })],
      ].map(([geometry, material], i) => {
        const mesh = new InstancedMesh(geometry, material, cars.length);
        mesh.castShadow = i === 0;
        mesh.receiveShadow = i < 2;
        mesh.frustumCulled = !far;
        kit.scene.add(mesh);
        return mesh;
      });
      cars.forEach((c, i) => meshes[0].setColorAt(i, PAINT[Math.floor((c.seed ?? i * 0.137) * 97) % PAINT.length]));
      return { cars, meshes };
    });
    this.update();
  }
  update() {
    for (const { cars, meshes } of this.sets) {
      cars.forEach((c, i) => { m4.compose(c.position, q.setFromAxisAngle(UP, c.yaw), one); for (const mesh of meshes) mesh.setMatrixAt(i, m4); });
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
