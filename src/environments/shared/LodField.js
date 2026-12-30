import { Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';

const m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3(), look = new Vector3();


/**
 * Many copies of one object, drawn with less detail the further away they are. Each level is one
 * draw call per part however many copies there are. Lists are rebuilt as the camera moves or
 * turns, leaving out copies behind it (except close ones, whose shadows may still show).
 */
export class LodField {
  /**
   * @param items { x, y, z, yaw, scale, tilt }, with size [x, y, z] in place of scale and a Color where wanted
   * @param levels nearest first: { to: metres, parts: [{ geometry, material, depth, cast }] }
   * @param keep metres within which copies are drawn even behind the camera
   */
  constructor(scene, items, levels, layer = 0, keep = 38) {
    this.keep = keep;
    this.sorted = items.length < 400;
    this.order = items.map((_, i) => i);
    this.items = items;
    this.matrices = new Float32Array(items.length * 16);
    items.forEach((t, i) => m.compose(p.set(t.x, t.y, t.z), q.setFromEuler(e.set(t.tilt ?? 0, t.yaw ?? 0, 0, 'YXZ')), t.size ? s.set(...t.size) : s.setScalar(t.scale ?? 1)).toArray(this.matrices, i * 16));
    this.levels = levels.map(({ to, parts }) => ({
      to2: to * to,
      meshes: parts.map(({ geometry, material, depth, cast = true, receive = true, tint }) => {
        const mesh = new InstancedMesh(geometry, material, items.length);
        mesh.frustumCulled = false;
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        if (items[0]?.color && tint !== false) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(items.length * 3), 3);
        if (depth) mesh.customDepthMaterial = depth;
        mesh.layers.set(layer);
        scene.add(mesh);
        return mesh;
      }),
    }));
    this.at = new Vector3(Infinity, 0, 0);
    this.facing = new Vector3();
  }
  update(camera, step = 5) {
    const cam = camera.position;
    camera.getWorldDirection(look);
    if (this.at.distanceToSquared(cam) < step * step && this.facing.dot(look) > 0.985) return;
    this.at.copy(cam);
    this.facing.copy(look);
    // Half the view's width plus room for the turn allowed before the next rebuild
    const flat = Math.hypot(look.x, look.z), wide = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.24;
    const cos = flat > 0.75 ? Math.cos(Math.min(wide, 3)) : -1;
    const counts = this.levels.map(() => 0);
    // Nearest first, so walls hide what is behind them before it is shaded
    if (this.sorted) this.order.sort((a, b) => (this.items[a].x - cam.x) ** 2 + (this.items[a].z - cam.z) ** 2 - (this.items[b].x - cam.x) ** 2 - (this.items[b].z - cam.z) ** 2);
    for (const i of this.order) {
      const t = this.items[i], d = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2;
      const k = this.levels.findIndex((l) => d < l.to2);
      if (k < 0 || (d > this.keep * this.keep && (t.x - cam.x) * look.x + (t.z - cam.z) * look.z < cos * flat * Math.sqrt(d))) continue;
      const o = counts[k]++ * 16;
      const row = this.matrices.subarray(i * 16, i * 16 + 16);
      for (const mesh of this.levels[k].meshes) {
        mesh.instanceMatrix.array.set(row, o);
        if (t.color && mesh.instanceColor) t.color.toArray(mesh.instanceColor.array, (o / 16) * 3);
      }
    }
    this.levels.forEach((l, k) => {
      for (const mesh of l.meshes) {
        mesh.count = counts[k];
        mesh.visible = counts[k] > 0;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, counts[k] * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    });
  }
}
