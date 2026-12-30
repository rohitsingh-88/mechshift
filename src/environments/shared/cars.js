import { BoxGeometry, Color, CylinderGeometry, ExtrudeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Shape, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LodField } from './LodField.js';
import { AXLE_FRONT, AXLE_REAR, simpleBody } from '../../vehicles/bodyShell.js';

const box = (w, h, d, x, y, z) => new BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
/** Side view (z forward, y up) pushed out to a width with rounded edges. */
const slab = (points, width, bevel) => {
  const s = new Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y)));
  return new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 3 }).translate(0, 0, bevel - width / 2).rotateY(Math.PI / 2);
};
const KINDS = {
  sedan: { shape: { width: 0.93, nose: 0.06, hood: 0.27, roof: 0.79, tail: 0.33 }, w: 1.76, front: 2.29, back: -2.29, y: 0.02 },
  van: {
    body: [[2.25, -0.42], [2.3, 0.1], [2.0, 0.3], [1.35, 0.5], [1.05, 1.25], [0.7, 1.36], [-2.2, 1.36], [-2.28, 1.2], [-2.28, -0.42]],
    glass: [[1.86, 0.36], [1.17, 1.2], [0.2, 1.2], [0.2, 0.5]], roof: [[0.6, 1.36], [0.5, 1.42], [-2.1, 1.42], [-2.15, 1.36]], w: 1.9, front: 2.3, back: -2.3, y: 0.1,
  },
};
/** Merges parts after dropping the texture coordinates that only some of them have. */
const join = (parts) => mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
function model({ body, glass, roof, shape, w, front, back, y }, light) {
  const disc = (r, d, x, z, n) => new CylinderGeometry(r, r, d, n).rotateZ(Math.PI / 2).translate(x, -0.41, z);
  const wheels = (make) => [1, -1].flatMap((k) => [AXLE_FRONT, AXLE_REAR].flatMap((z) => make(k, k * (w / 2 - 0.1), z)));
  const lamps = (z, a, h) => [1, -1].map((k) => box(a, h, 0.05, k * (w / 2 - a / 2 - 0.12), y, z));
  const shell = shape ? simpleBody(shape, light) : { body: [slab(body, w, 0.1)], glass: slab(glass, w - 0.2, 0.05), roof: [slab(roof, w - 0.34, 0.06)], caps: [] };
  return {
    paint: join([...shell.body, ...shell.roof, ...shell.caps, ...[1, -1].map((k) => box(0.17, 0.11, 0.1, k * (w / 2 + 0.05), y + 0.38, 0.72))]),
    dark: join([shell.glass, ...wheels((k, x, z) => [disc(0.34, 0.22, x, z, 20)]), box(w - 0.5, 0.17, 0.06, 0, y - 0.17, front), box(w - 0.3, 0.1, 0.06, 0, y - 0.24, back), box(w - 0.22, 0.12, 4.1, 0, -0.42, 0)]),
    steel: join([...wheels((k, x, z) => [disc(0.225, 0.02, x + k * 0.105, z, 20), ...[0, 1, 2, 3, 4].map((i) => box(0.02, 0.2, 0.045, 0, 0.12, 0).rotateX(i * 1.2566).translate(x + k * 0.12, -0.41, z))]), box(0.44, 0.12, 0.02, 0, y - 0.13, back - 0.03)]),
    head: join(lamps(front, 0.42, 0.11)), tail: join([...lamps(back, 0.5, 0.1), box(w - 0.9, 0.03, 0.05, 0, y + 0.03, back)]),
  };
}
const PAINT = [0xc8ccd0, 0x1c2024, 0x6d7780, 0x8f1f1a, 0x1f3f6e, 0xd9d4c6, 0x35504a, 0xa87427].map((c) => new Color(c));
const paintOf = (c, i = 0) => PAINT[Math.floor((c.seed ?? i * 0.137) * 97) % PAINT.length];
const bodyPaint = () => new MeshStandardMaterial({ metalness: 0.3, roughness: 0.34 }), darkTrim = () => new MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.18, metalness: 0.1 }), wheelSteel = () => new MeshStandardMaterial({ color: 0x8d9298, metalness: 0.8, roughness: 0.4 });
const lamp = (color, emissive, emissiveIntensity) => new MeshStandardMaterial({ color, roughness: 0.3, emissive, emissiveIntensity });
const headLamp = (on) => lamp(0x9aa0a6, 0xe9f1ff, 2.2 * on), tailLamp = (on) => lamp(0x5a0d0a, 0xff2214, 1.6 * on);
const m4 = new Matrix4(), q = new Quaternion(), UP = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1);

/** Ordinary cars, one set of draw calls per kind. `list` items hold { position, yaw, kind, seed }. */
export class Cars {
  constructor(kit, list, { far = true, light = false } = {}) {
    this.sets = ['sedan', 'van'].map((kind) => ({ kind, cars: list.filter((c) => (c.kind ?? 'sedan') === kind) })).filter((s) => s.cars.length).map(({ kind, cars }) => {
      const g = model(KINDS[kind], light);
      const meshes = [
        [g.paint, bodyPaint()], [g.dark, darkTrim()], [g.head, headLamp(1)], [g.tail, tailLamp(1)], [g.steel, wheelSteel()],
      ].map(([geometry, material], i) => {
        const mesh = new InstancedMesh(geometry, material, cars.length);
        mesh.castShadow = i === 0;
        mesh.receiveShadow = i < 2;
        mesh.frustumCulled = !far;
        kit.scene.add(mesh);
        return mesh;
      });
      cars.forEach((c, i) => meshes[0].setColorAt(i, paintOf(c, i)));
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

/** Cars standing at the kerb with their lamps off: only those in view are drawn, and rims and lamps only up close. */
export function parkedCars(kit, list) {
  for (const kind of ['sedan', 'van']) {
    const g = model(KINDS[kind], true), shell = [{ geometry: g.paint, material: bodyPaint() }, { geometry: g.dark, material: darkTrim(), cast: false, tint: false }];
    const small = [[g.head, headLamp(0.02)], [g.tail, tailLamp(0.02)], [g.steel, wheelSteel()]].map(([geometry, material]) => ({ geometry, material, cast: false, tint: false }));
    const field = new LodField(kit.scene, list.filter((c) => c.kind === kind).map((c) => ({ ...c.position, yaw: c.yaw, color: paintOf(c) })), [{ to: 75, parts: [...shell, ...small] }, { to: 420, parts: shell }]);
    kit.updaters.push((dt, t, at, camera) => field.update(camera));
  }
}
