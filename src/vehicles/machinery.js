import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new Vector3(0, 1, 0), a = new Vector3(), b = new Vector3(), d = new Vector3();

/**
 * Hydraulic rams that stretch between two joints, and gears at the big hinges. The joints drive them, so they
 * work whenever the machine changes, walks or fights. Hidden inside the closed car.
 */
export class Machinery extends Group {
  constructor(model) {
    super();
    this.model = model;
    this.rams = [];
    this.gears = [];
    const barrel = new MeshStandardMaterial({ color: 0x24272d, metalness: 0.9, roughness: 0.36 });
    const chrome = new MeshStandardMaterial({ color: 0xe4e9ee, metalness: 1, roughness: 0.16 });
    const brass = new MeshStandardMaterial({ color: 0xb98a3a, metalness: 0.95, roughness: 0.34 });
    this.materials = [barrel, chrome, brass];
    const ram = (from, pa, to, pb, r) => {
      const ring = new TorusGeometry(r * 1.05, r * 0.24, 6, 14).rotateX(Math.PI / 2);
      const tube = new Mesh(new CylinderGeometry(r, r, 1, 14), barrel), rod = new Mesh(new CylinderGeometry(r * 0.55, r * 0.55, 1, 12), chrome), cap = new Mesh(ring, chrome);
      tube.castShadow = true;
      this.add(tube, rod, cap);
      this.rams.push({ from: model.joints[from], pa: new Vector3(...pa), to: model.joints[to], pb: new Vector3(...pb), tube, rod, cap });
    };
    const gear = (joint, r, x, y, z, speed) => {
      const teeth = Array.from({ length: 16 }, (_, i) => new BoxGeometry(0.06, r * 0.26, r * 0.17).translate(0, r * 0.93, 0).rotateX((i / 16) * Math.PI * 2));
      const spokes = Array.from({ length: 5 }, (_, i) => new BoxGeometry(0.04, r * 0.6, r * 0.2).translate(0, r * 0.45, 0).rotateX((i / 5) * Math.PI * 2));
      const wheel = new Mesh(mergeGeometries([new TorusGeometry(r * 0.76, r * 0.12, 8, 30).rotateY(Math.PI / 2), new CylinderGeometry(r * 0.26, r * 0.26, 0.11, 14).rotateZ(Math.PI / 2), ...spokes, ...teeth]), brass);
      const mount = new Group();
      mount.position.set(x, y, z);
      mount.add(wheel);
      model.joints[joint].add(mount);
      this.gears.push({ wheel, speed });
    };
    for (const k of [1, -1]) {
      const S = k > 0 ? 'L' : 'R';
      ram('pelvis', [k * 0.3, 0.1, 0.3], `knee${S}`, [k * 0.02, 0.1, 0.24], 0.07);
      ram(`hip${S}`, [k * 0.22, -0.25, -0.22], `foot${S}`, [k * 0.05, 0.05, -0.2], 0.055);
      ram(`knee${S}`, [k * -0.2, -0.1, 0.12], `foot${S}`, [k * -0.14, 0.04, 0.22], 0.04);
      ram('torso', [k * 0.42, 0.75, 0.28], `elbow${S}`, [k * -0.02, 0.05, 0.22], 0.05);
      ram(`shoulder${S}`, [k * 0.1, -0.12, -0.2], `hand${S}`, [k * 0.03, 0.05, -0.12], 0.04);
      gear(`shoulder${S}`, 0.25, k * -0.2, 0, 0.12, 9);
      gear(`knee${S}`, 0.22, k * 0.27, 0, 0, -11);
      gear(`hip${S}`, 0.23, k * 0.24, 0, 0.05, 8);
    }
    this.on = true;
  }
  /** @param p progress of the transformation */
  update(p) {
    const show = (this.visible = this.on && p > 0.1);
    for (const { wheel, speed } of this.gears) {
      wheel.visible = show;
      wheel.rotation.x = p * speed;
    }
    if (!show) return;
    const { model } = this;
    model.updateMatrixWorld(true);
    for (const { from, pa, to, pb, tube, rod, cap } of this.rams) {
      model.worldToLocal(from.localToWorld(a.copy(pa)));
      model.worldToLocal(to.localToWorld(b.copy(pb)));
      const len = Math.max(0.05, d.subVectors(b, a).length()), body = Math.min(len, 0.5);
      d.divideScalar(len);
      for (const [m, size] of [[tube, body], [rod, len]]) {
        m.position.copy(a).addScaledVector(d, size / 2);
        m.scale.set(1, size, 1);
        m.quaternion.setFromUnitVectors(UP, d);
      }
      cap.position.copy(a).addScaledVector(d, body);
      cap.quaternion.copy(tube.quaternion);
    }
  }
  dispose() {
    this.materials.forEach((m) => m.dispose());
  }
}
