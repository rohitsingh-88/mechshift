import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MechanicalJoint } from '../transformation/MechanicalJoint.js';
import { AXLE_FRONT, AXLE_REAR, WHEEL_Y, cabinShell, endCap, panel, sectionAt } from './bodyShell.js';

const HALF_PI = Math.PI / 2;
/** Resting brightness of the accent strips and tail lights; ModelAnimator raises both. */
export const GLOW = 1.3, TAIL = 0.9;
/** Body-space pose from a position and Euler angles. */
const pose = (x, y, z, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(1, 1, 1));

/**
 * In vehicle form the robot lies face down along the car: head to the nose, feet to the
 * tail, roof on its back. This maps a robot-space pose to that lying position.
 */
const LIE = new Matrix4().makeRotationX(HALF_PI);
const lying = (m, dx = 0, dy = 0, dz = 0) =>
  new Matrix4().makeTranslation(dx, dy, dz).multiply(LIE).multiply(m);

/** Fresnel rim so dark panels still read against dark roads. */
function addRim(material, color) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: new Color(color) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 4.0);
        totalEmissiveRadiance += rimColor * rim * 0.08;`);
  };
  return material;
}

function makeMaterials({ paint, accent, glow }) {
  return {
    paint: addRim(new MeshPhysicalMaterial({ color: paint, metalness: 0.55, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.22, side: DoubleSide }), glow),
    accent: new MeshStandardMaterial({ color: accent, metalness: 0.6, roughness: 0.45, side: DoubleSide }),
    glass: new MeshPhysicalMaterial({ color: 0x0a0d12, metalness: 0.2, roughness: 0.22, envMapIntensity: 0.45, side: DoubleSide }),
    frame: addRim(new MeshStandardMaterial({ color: 0x3a3f47, metalness: 0.9, roughness: 0.38 }), glow),
    steel: new MeshStandardMaterial({ color: 0x9aa2ac, metalness: 1, roughness: 0.28 }),
    rubber: new MeshStandardMaterial({ color: 0x141416, roughness: 0.9 }),
    glow: new MeshStandardMaterial({ color: 0x05070a, emissive: glow, emissiveIntensity: GLOW }),
    lamp: new MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2dc, emissiveIntensity: 1.5 }),
    tail: new MeshStandardMaterial({ color: 0x220303, emissive: 0xff1c10, emissiveIntensity: TAIL }),
  };
}

const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new BoxGeometry(w, h, d).applyMatrix4(pose(x, y, z, rx, ry, rz));
/** Box with its top narrower than its base: reads as machined armour rather than a crate. */
function wedge(w, h, d, x, y, z, taper = 0.7, rx = 0, ry = 0, rz = 0) {
  const g = new BoxGeometry(w, h, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * taper); p.setZ(i, p.getZ(i) * taper); }
  g.computeVertexNormals();
  return g.applyMatrix4(pose(x, y, z, rx, ry, rz));
}
const rod = (r, l, x, y, z, axis = 'y', seg = 12) => {
  const g = new CylinderGeometry(r, r, l, seg);
  if (axis === 'x') g.rotateZ(HALF_PI);
  if (axis === 'z') g.rotateX(HALF_PI);
  return g.translate(x, y, z);
};

/** Builds a complete articulated machine for a character. Any character shape works. */
export class VehicleModel extends Group {
  constructor(spec) {
    super();
    this.spec = spec;
    this.materials = makeMaterials(spec.colors);
    this.joints = {};
    this.progress = 0;
    this.#buildSkeleton();
    this.#buildCarPanels();
    this.#buildRobotFrame();
    this.#mergeByMaterial();
    this.setProgress(0);
  }

  #joint(name, stage, parent, car, bot) {
    return (this.joints[name] = new MechanicalJoint(name, stage, parent ? this.joints[parent] : this, car, bot));
  }

  #buildSkeleton() {
    const { shape } = this.spec, w = shape.width;
    const J = (...a) => this.#joint(...a);
    const hips = pose(0, 0, 0);
    J('pelvis', 'chassis', null, lying(hips), hips);
    const torso = pose(0, 0.22, 0);
    J('torso', 'chassis', 'pelvis', lying(torso), torso);
    const head = pose(0, 1.72, 0.02);
    // The head waits inside the chest and slides up last
    J('head', 'head', 'torso', lying(pose(0, 1.0, 0.0)), head);
    J('cabin', 'cabin', 'torso', pose(0, 0, 0), pose(0, 0.42, 0.12, -HALF_PI));
    // The hood hinges at the windscreen and folds down over the chest
    const hy = shape.hood;
    J('hood', 'hood', 'torso', pose(0, hy, 0.92), pose(0, 1.5, 0.44, HALF_PI - 0.12));

    for (const [side, k] of [['L', 1], ['R', -1]]) {
      J(`fender${side}`, 'fenders', 'torso', pose(k * 0.8 * w, WHEEL_Y, AXLE_FRONT), pose(k * 1.22 * w, 1.33, 0.02, 0.1, k * 0.1, k * -0.16));
      J(`wheelF${side}`, 'fenders', `fender${side}`, pose(k * 0.86, WHEEL_Y, AXLE_FRONT), pose(k * 1.36 * w, 1.28, 0.02, 0.1, k * 0.1, k * -0.16));

      const shoulder = pose(k * 1.02, 1.22, 0), elbow = pose(k * 1.12, 0.45, 0), wrist = pose(k * 1.14, -0.36, 0.02);
      J(`shoulder${side}`, 'arms', 'torso', lying(shoulder, k * -0.42, -0.08, -0.42), shoulder);
      J(`elbow${side}`, 'arms', `shoulder${side}`, lying(elbow, k * -0.52, -0.08, -0.2), elbow);
      J(`hand${side}`, 'hands', `elbow${side}`, lying(pose(k * 1.14, 0.02, 0.02), k * -0.54, -0.08, -0.2), wrist);
      J(`door${side}`, 'doors', `elbow${side}`, pose(k * 0.9 * w, 0, 0.2), pose(k * 1.42, 0.1, 0.02, -HALF_PI, 0, 0));

      const hip = pose(k * 0.46, -0.16, 0), knee = pose(k * 0.52, -1.12, 0.03), ankle = pose(k * 0.55, -2.06, 0);
      J(`hip${side}`, 'legs', 'pelvis', lying(pose(k * 0.46, -0.3, 0)), hip);
      J(`knee${side}`, 'legs', `hip${side}`, lying(pose(k * 0.48, -1.0, 0.03)), knee);
      J(`foot${side}`, 'feet', `knee${side}`, lying(pose(k * 0.48, -1.86, 0.02, -HALF_PI)), ankle);
      J(`thighPlate${side}`, 'legs', `hip${side}`, pose(k * 0.5 * w, 0, -0.68), pose(k * 0.56, -0.62, -0.02, -HALF_PI));
      J(`calf${side}`, 'legs', `knee${side}`, pose(k * 0.5 * w, 0, -1.6), pose(k * 0.6, -1.5, 0.02, -HALF_PI));
      J(`wheelR${side}`, 'legs', `calf${side}`, pose(k * 0.86, WHEEL_Y, AXLE_REAR), pose(k * 0.6 + k * (0.92 - 0.5 * w), -1.28, 0.39, -HALF_PI));
    }
  }

  #car(joint, material, ...geometries) {
    for (const g of geometries) this.joints[joint].addCarPart(new Mesh(g, this.materials[material]));
  }
  #bot(joint, material, ...geometries) {
    for (const g of geometries) this.joints[joint].addBotPart(new Mesh(g, this.materials[material]));
  }

  // --- vehicle skin, authored as it looks on the road -------------------------

  #buildCarPanels() {
    const { shape } = this.spec, w = shape.width;
    const HOOD = [0.86, 2.28], DOOR = [-0.42, 0.86], THIGH = [-0.92, -0.42], TAIL = [-2.28, -0.92];
    const top = (z) => sectionAt(shape, z)[7][1];
    const slope = (z) => Math.atan2(top(z - 0.2) - top(z + 0.2), 0.4);

    this.#car('hood', 'paint', panel(shape, ...HOOD, 5, 8, 0));
    this.#car('hood', 'accent', endCap(shape, true, -0.62, 0.62), 
      ...[1, -1].map((k) => box(0.16, 0.03, 0.42, k * w * 0.3, top(1.28) + 0.012, 1.28, slope(1.28), k * -0.22)));
    const badge = new TorusGeometry(0.11, 0.018, 6, 6).rotateX(-HALF_PI + slope(1.75)).translate(0, top(1.75) + 0.02, 1.75);
    this.#car('hood', 'glow', badge);
    this.#car('hood', 'glow', box(0.72, 0.035, 0.03, 0, shape.nose - 0.02, 2.3));
    this.#car('hood', 'steel', box(0.8, 0.05, 0.05, 0, -0.2, 2.29));

    this.#car('cabin', 'glass', cabinShell(shape, -1.5, 0.98));
    this.#car('cabin', 'paint', cabinShell(shape, -0.72, 0.2, 2, 4, 0.012));
    this.#car('cabin', 'accent', cabinShell(shape, -1.5, -0.95, 1, 4, 0.01));

    for (const [side, k] of [['L', 1], ['R', -1]]) {
      const s = (z, i) => sectionAt(shape, z)[i];
      this.#car(`fender${side}`, 'paint', panel(shape, ...HOOD, 0, 5, k));
      this.#car(`fender${side}`, 'accent', endCap(shape, true, k * 0.62, k), box(0.3, 0.05, 0.3, k * 0.66 * w, -0.25, 2.1));
      const lampX = s(2.2, 4)[0] * 0.86, lampY = shape.nose + 0.02;
      this.#car(`fender${side}`, 'lamp', box(0.3, 0.05, 0.06, k * lampX, lampY, 2.275, 0, k * 0.2, k * 0.12), box(0.05, 0.1, 0.05, k * (lampX + 0.1), lampY - 0.07, 2.25));

      this.#car(`door${side}`, 'paint', panel(shape, ...DOOR, 1, 5, k));
      this.#car(`door${side}`, 'accent', panel(shape, ...DOOR, 0, 1, k), wedge(0.2, 0.1, 0.13, k * (w * 0.95), shape.hood + 0.1, 0.66, 0.8, 0, k * 0.2), box(0.16, 0.03, 0.05, k * (w * 0.84), shape.hood + 0.05, 0.66, 0, 0, k * 0.3));
      this.#car(`door${side}`, 'glow', box(0.02, 0.025, 0.86, k * (w * 0.965), -0.22, 0.22));

      this.#car(`thighPlate${side}`, 'paint', panel(shape, ...THIGH, 0, 8, k));
      this.#car(`calf${side}`, 'paint', panel(shape, ...TAIL, 0, 8, k));
      this.#car(`calf${side}`, 'accent', endCap(shape, false, k > 0 ? 0 : -1, k > 0 ? 1 : 0), box(0.5 * w, 0.05, 0.34, k * 0.36 * w, -0.2, -2.18, -0.25));
      this.#car(`calf${side}`, 'tail', box(0.62 * w, 0.045, 0.03, k * 0.4 * w, shape.tail - 0.14, -2.29), box(0.05, 0.14, 0.03, k * 0.72 * w, shape.tail - 0.2, -2.29));
      this.#car(`calf${side}`, 'steel', rod(0.06, 0.14, k * 0.34, -0.12, -2.3, 'z'));
      if (shape.spoiler === 'wing') {
        this.#car(`calf${side}`, 'accent', box(0.86 * w, 0.035, 0.32, k * 0.43 * w, shape.tail + 0.32, -2.08, -0.12), box(0.04, 0.34, 0.16, k * 0.52 * w, shape.tail + 0.13, -2.0, -0.2));
        this.#car(`calf${side}`, 'paint', box(0.03, 0.2, 0.4, k * 0.87 * w, shape.tail + 0.3, -2.08));
      } else if (shape.spoiler === 'lip') this.#car(`calf${side}`, 'accent', box(0.72 * w, 0.04, 0.2, k * 0.37 * w, shape.tail + 0.03, -2.16, 0.22));
      for (const [at, joint] of [[AXLE_FRONT, `fender${side}`], [AXLE_REAR, `calf${side}`]]) {
        const arch = new TorusGeometry(0.475, 0.03, 6, 20, Math.PI).rotateY(HALF_PI).translate(k * (w * (at > 0 ? 0.985 : 1.01)), WHEEL_Y, at);
        this.#car(joint, 'accent', arch);
      }
      for (const [joint, z] of [[`wheelF${side}`, AXLE_FRONT], [`wheelR${side}`, AXLE_REAR]]) this.#buildWheel(joint, k, z);
    }
  }

  /** The rotating parts sit in their own group so spin never fights the transformation. */
  #buildWheel(joint, k, z) {
    const spinner = new Group();
    const parts = {
      rubber: [new TorusGeometry(0.29, 0.1, 12, 28).rotateY(HALF_PI).scale(1.35, 1, 1), rod(0.33, 0.2, 0, 0, 0, 'x', 24)],
      steel: [new TorusGeometry(0.255, 0.022, 8, 28).rotateY(HALF_PI).translate(k * 0.115, 0, 0), rod(0.055, 0.25, 0, 0, 0, 'x')],
      glow: [new TorusGeometry(0.2, 0.008, 6, 28).rotateY(HALF_PI).translate(k * 0.118, 0, 0)],
    };
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      parts.steel.push(box(0.035, 0.24, 0.055, 0, 0.13, 0).applyMatrix4(new Matrix4().makeRotationX(a)).translate(k * 0.112, 0, 0));
    }
    for (const [m, list] of Object.entries(parts)) spinner.add(new Mesh(mergeGeometries(list.map((g) => plain(g))), this.materials[m]));
    this.joints[joint].add(spinner);
    this.joints[joint].spinner = spinner;
  }

  // --- robot frame, authored standing up --------------------------------------

  #buildRobotFrame() {
    const { shape } = this.spec;
    // Hips and spine
    this.#bot('pelvis', 'frame', wedge(0.72, 0.3, 0.42, 0, -0.08, 0, 0.8), rod(0.13, 1.06, 0, -0.16, 0, 'x'), box(0.24, 0.3, 0.34, 0, -0.28, 0.02));
    this.#bot('pelvis', 'steel', rod(0.045, 0.42, 0.16, 0.14, 0.06), rod(0.045, 0.42, -0.16, 0.14, 0.06), rod(0.09, 0.36, 0, 0.14, -0.08));
    this.#bot('pelvis', 'accent', wedge(0.34, 0.34, 0.14, 0, -0.16, 0.24, 1.5));
    this.#bot('torso', 'frame', box(0.98, 0.72, 0.4, 0, 0.98, 0.02), wedge(0.7, 0.4, 0.36, 0, 0.42, 0.02, 1.25), rod(0.14, 1.9, 0, 1.22, 0, 'x'), rod(0.12, 0.22, 0, 1.44, 0));
    this.#bot('torso', 'steel', rod(0.05, 0.5, 0.3, 0.52, 0.2), rod(0.05, 0.5, -0.3, 0.52, 0.2), box(0.5, 0.06, 0.46, 0, 1.36, 0.02));
    this.#bot('torso', 'glow', rod(0.1, 0.05, 0, 0.42, 0.25, 'z', 18));
    this.#buildHead(shape);

    for (const [side, k] of [['L', 1], ['R', -1]]) {
      this.#bot(`fender${side}`, 'frame', wedge(0.42, 0.36, 0.74, k * 1.08, 1.42, 0.02, 0.8));
      this.#bot(`shoulder${side}`, 'frame', new SphereGeometry(0.19, 16, 12).translate(k * 1.02, 1.22, 0), wedge(0.3, 0.62, 0.32, k * 1.06, 0.84, 0, 1.2));
      this.#bot(`shoulder${side}`, 'steel', rod(0.04, 0.5, k * 1.0, 0.82, 0.18), rod(0.04, 0.5, k * 1.1, 0.82, -0.18));
      this.#bot(`elbow${side}`, 'steel', rod(0.13, 0.36, k * 1.12, 0.45, 0, 'x', 16));
      this.#bot(`elbow${side}`, 'frame', wedge(0.32, 0.66, 0.34, k * 1.13, 0.05, 0, 1.18), box(0.1, 0.5, 0.1, k * 1.13, 0.06, 0.2));
      this.#bot(`elbow${side}`, 'glow', box(0.03, 0.3, 0.03, k * 1.13, 0.02, 0.29));
      this.#bot(`elbow${side}`, 'paint', wedge(0.38, 0.46, 0.14, k * 1.13, 0.02, 0.2, 1.15));
      this.#bot(`shoulder${side}`, 'accent', wedge(0.34, 0.34, 0.38, k * 1.06, 0.92, 0, 1.15));
      const hx = k * 1.14;
      this.#bot(`hand${side}`, 'frame', box(0.2, 0.2, 0.26, hx, -0.44, 0.02));
      this.#bot(`hand${side}`, 'steel', ...[-0.09, 0, 0.09].map((z) => box(0.07, 0.2, 0.07, hx + k * 0.05, -0.6, 0.02 + z, 0, 0, k * -0.25)), box(0.07, 0.15, 0.07, hx - k * 0.1, -0.52, 0.1, 0, 0, k * 0.4));

      this.#bot(`hip${side}`, 'steel', rod(0.17, 0.34, k * 0.46, -0.16, 0, 'x', 18), rod(0.045, 0.6, k * 0.5, -0.66, 0.2));
      this.#bot(`hip${side}`, 'frame', wedge(0.4, 0.8, 0.42, k * 0.49, -0.62, 0, 1.12));
      this.#bot(`knee${side}`, 'steel', rod(0.17, 0.46, k * 0.52, -1.12, 0.03, 'x', 18));
      this.#bot(`knee${side}`, 'accent', wedge(0.36, 0.34, 0.16, k * 0.52, -1.1, 0.27, 0.6));
      this.#bot(`knee${side}`, 'frame', wedge(0.42, 0.86, 0.4, k * 0.54, -1.58, 0.05, 0.85), rod(0.05, 0.6, k * 0.54, -1.6, 0.28));
      // Limb armour. In vehicle form these faces are the underbody.
      this.#bot(`hip${side}`, 'paint', wedge(0.4, 0.5, 0.1, k * 0.5, -0.56, 0.25, 1.15));
      this.#bot(`knee${side}`, 'paint', wedge(0.46, 0.72, 0.14, k * 0.55, -1.62, 0.3, 0.78));
      this.#bot(`knee${side}`, 'glow', box(0.04, 0.4, 0.03, k * 0.55, -1.62, 0.375));
      this.#bot(`foot${side}`, 'frame', wedge(0.44, 0.2, 0.92, k * 0.56, -2.19, 0.16, 0.72), rod(0.12, 0.42, k * 0.55, -2.06, 0, 'x'));
      this.#bot(`foot${side}`, 'accent', wedge(0.46, 0.14, 0.34, k * 0.56, -2.21, 0.52, 0.7));
      this.#bot(`foot${side}`, 'glow', box(0.3, 0.03, 0.04, k * 0.56, -2.13, 0.6));
    }
  }

  #buildHead({ visor, crest }) {
    const y = 1.84;
    this.#bot('head', 'frame', wedge(0.36, 0.4, 0.4, 0, y, 0.02, 0.82), rod(0.1, 0.26, 0, y - 0.26, 0), box(0.26, 0.13, 0.08, 0, y - 0.14, 0.23, 0.15));
    this.#bot('head', 'paint', wedge(0.42, 0.18, 0.44, 0, y + 0.2, -0.01, 0.7), box(0.06, 0.32, 0.3, 0.215, y - 0.02, -0.01), box(0.06, 0.32, 0.3, -0.215, y - 0.02, -0.01));
    if (visor === 'band') this.#bot('head', 'glow', box(0.31, 0.065, 0.05, 0, y + 0.04, 0.215));
    else if (visor === 'slot') this.#bot('head', 'glow', box(0.24, 0.035, 0.05, 0, y + 0.05, 0.215), box(0.03, 0.14, 0.05, 0, y - 0.03, 0.215));
    else this.#bot('head', 'glow', box(0.13, 0.06, 0.05, 0.085, y + 0.045, 0.21, 0, 0, 0.25), box(0.13, 0.06, 0.05, -0.085, y + 0.045, 0.21, 0, 0, -0.25));
    if (crest === 'fin') this.#bot('head', 'accent', box(0.045, 0.2, 0.4, 0, y + 0.31, -0.06, -0.3));
    else if (crest === 'horns') this.#bot('head', 'accent', ...[1, -1].map((k) => wedge(0.07, 0.36, 0.1, k * 0.22, y + 0.3, -0.05, 0.25, -0.35, 0, k * -0.35)));
    else if (crest === 'plate') this.#bot('head', 'accent', wedge(0.46, 0.12, 0.3, 0, y + 0.3, 0.04, 0.8), box(0.5, 0.2, 0.08, 0, y - 0.14, 0.2));
    else this.#bot('head', 'steel', rod(0.018, 0.46, 0.2, y + 0.32, -0.08), rod(0.018, 0.3, 0.24, y + 0.24, -0.08));
  }

  /** One mesh per joint and material keeps a whole machine to a few dozen draw calls. */
  #mergeByMaterial() {
    for (const j of Object.values(this.joints)) {
      const groups = new Map();
      for (const c of [...j.children]) {
        if (!c.isMesh) continue;
        j.remove(c);
        if (!groups.has(c.material)) groups.set(c.material, []);
        groups.get(c.material).push(plain(c.geometry));
      }
      for (const [m, list] of groups) j.add(new Mesh(mergeGeometries(list), m));
    }
    // Only the bulky parts cast shadows: trim and lights would double their draw calls for nothing
    const { paint, frame, glass, rubber } = this.materials;
    this.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = true;
      o.castShadow = [paint, frame, glass, rubber].includes(o.material);
    });
  }

  /**
   * Swap prototype parts for modelled ones. Each child of `root` named after a joint
   * (for example "hood" or "calfL") replaces that joint's meshes. Author it in vehicle pose.
   */
  replaceParts(root) {
    root.updateMatrixWorld(true);
    const used = [];
    for (const node of [...root.children]) {
      const joint = this.joints[node.name];
      if (!joint) continue;
      for (const c of [...joint.children]) if (c.isMesh) { joint.remove(c); c.geometry.dispose(); }
      const m = new Matrix4().copy(joint.carWorld).invert().multiply(node.matrixWorld);
      m.decompose(node.position, node.quaternion, node.scale);
      node.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      joint.add(node);
      used.push(node.name);
      this.replaced = true;
    }
    return used;
  }

  /**
   * On the road only the wheels move, so the body can be drawn as one mesh per material instead of
   * dozens. Models with replaced parts keep their own meshes.
   */
  setBaked(on) {
    if (on === this.baked || this.replaced) return;
    if (!this.body) {
      this.body = this.add(new Group()).children.at(-1);
      this.skin = [];
      const groups = new Map();
      for (const j of Object.values(this.joints)) for (const c of j.children) {
        if (!c.isMesh) continue;
        this.skin.push(c);
        if (!groups.has(c.material)) groups.set(c.material, []);
        groups.get(c.material).push(c.geometry.clone().applyMatrix4(j.carWorld));
      }
      for (const [m, list] of groups) {
        const mesh = new Mesh(mergeGeometries(list), m);
        mesh.receiveShadow = true;
        mesh.castShadow = this.skin.some((c) => c.material === m && c.castShadow);
        this.body.add(mesh);
      }
    }
    this.baked = this.body.visible = on;
    for (const c of this.skin) c.visible = !on;
  }

  setProgress(p) {
    this.progress = p;
    for (const k in this.joints) this.joints[k].pose(p);
  }

  dispose() {
    this.traverse((o) => o.geometry?.dispose());
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

/** Strip a geometry to unindexed position and normal so any mix can be merged. */
function plain(g) {
  const src = g.index ? g.toNonIndexed() : g;
  const out = new BufferGeometry();
  out.setAttribute('position', src.attributes.position);
  out.setAttribute('normal', src.attributes.normal);
  return out;
}
