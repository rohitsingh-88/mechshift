import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Euler, Group, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smoothstep } from '../utils/MathUtils.js';
import { MechanicalJoint } from '../transformation/MechanicalJoint.js';
import { AXLE_FRONT, AXLE_REAR, WHEEL_Y, cabinShell, cabinStrip, cabinTop, endCap, panel, sectionAt, skinHeight } from './bodyShell.js';
import { Machinery } from './machinery.js';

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
    paint: addRim(new MeshPhysicalMaterial({ color: paint, metalness: 0.4, roughness: 0.42, clearcoat: 0.85, clearcoatRoughness: 0.12, side: DoubleSide }), glow),
    accent: new MeshStandardMaterial({ color: accent, metalness: 0.6, roughness: 0.45, side: DoubleSide }),
    glass: new MeshPhysicalMaterial({ color: 0x07090c, metalness: 0.1, roughness: 0.14, envMapIntensity: 0.7, specularIntensity: 0.8, side: DoubleSide }),
    frame: addRim(new MeshStandardMaterial({ color: 0x3a3f47, metalness: 0.9, roughness: 0.38 }), glow),
    steel: new MeshStandardMaterial({ color: 0x9aa2ac, metalness: 1, roughness: 0.28 }),
    caliper: new MeshStandardMaterial({ color: 0xc8a018, metalness: 0.3, roughness: 0.45 }),
    rubber: new MeshStandardMaterial({ color: 0x141416, roughness: 0.9 }),
    glow: new MeshStandardMaterial({ color: 0x05070a, emissive: glow, emissiveIntensity: GLOW }),
    lamp: new MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2dc, emissiveIntensity: 1.5 }),
    tail: new MeshStandardMaterial({ color: 0x220303, emissive: 0xff1c10, emissiveIntensity: TAIL }),
  };
}

const lerp = (a, b, t) => a + (b - a) * t;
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
    this.machinery = new Machinery(this);
    this.add(this.machinery);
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
    const top = (z, x = 0) => skinHeight(shape, x, z), slope = (z, x = 0) => Math.atan2(top(z - 0.1, x) - top(z + 0.1, x), 0.2);
    const floor = sectionAt(shape, 2.28)[0][1], brow = shape.nose - 0.02;

    // Hood with a raised centre, two vents and the nose below it
    this.#car('hood', 'paint', panel(shape, ...HOOD, 5, 8, 0), panel(shape, 0.98, 2.12, 6.55, 8, 0, 0.022));
    for (const k of [1, -1]) for (let i = 0; i < 4; i++) {
      const z = 1.42 - i * 0.075;
      this.#car('hood', 'accent', box(0.22, 0.014, 0.036, k * w * 0.27, top(z, w * 0.27) + 0.024, z, slope(z, w * 0.27) - 0.12));
    }
    this.#car('hood', 'glow', new TorusGeometry(0.085, 0.013, 6, 6).rotateX(-HALF_PI + slope(1.95)).translate(0, top(1.95) + 0.036, 1.95));
    // Grille: a dark opening filled with a honeycomb of bars, framed in metal
    const wide = 1.16 * w, high = brow - floor - 0.12, gy = floor + 0.06 + high / 2;
    this.#car('hood', 'accent', endCap(shape, true, -0.62, 0.62));
    const cells = [];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 17; i++) {
      const x = ((i + (r % 2) / 2) / 17 - 0.485) * wide, y = gy + (r / 3 - 0.5) * high * 0.82;
      cells.push(new TorusGeometry(high * 0.135, 0.0055, 4, 6).scale(1.18, 1, 1).translate(x, y, 2.292));
    }
    this.#car('hood', 'steel', ...cells, box(wide, 0.018, 0.03, 0, gy + high / 2 + 0.01, 2.29), box(wide, 0.018, 0.03, 0, gy - high / 2 - 0.01, 2.29));
    this.#car('hood', 'glow', box(0.62 * w, 0.014, 0.02, 0, brow + 0.012, 2.296));
    this.#car('hood', 'accent', box(1.3 * w, 0.025, 0.34, 0, floor - 0.035, 2.2), ...[-0.42, 0.42].map((x) => box(0.02, 0.07, 0.24, x * w, floor, 2.24)));

    // Glasshouse: tinted glass, painted roof and pillars, black window frames
    this.#car('cabin', 'glass', cabinShell(shape, -1.5, 0.98));
    this.#car('cabin', 'paint', cabinShell(shape, -0.8, 0.16, 2.1, 4, 0.014));
    this.#car('cabin', 'accent', cabinShell(shape, -1.5, -1.0, 1, 4, 0.01), ...[0, 1, 2, 3].map((i) => box(0.72 * w, 0.014, 0.05, 0, cabinTop(shape, -1.05 - i * 0.1) + 0.018, -1.05 - i * 0.1, 0.45)));
    for (const k of [1, -1]) {
      this.#car('cabin', 'paint', cabinStrip(shape, 0.12, 0.96, 1.86, 2.32, k), cabinStrip(shape, -1.5, 0.12, 1.86, 2.2, k), cabinStrip(shape, -1.5, -0.86, 0.1, 1.95, k, 0.012));
      this.#car('cabin', 'accent', cabinStrip(shape, -0.42, -0.34, 0.1, 1.95, k), cabinStrip(shape, -0.86, 0.9, 0.05, 0.22, k, 0.016));
      this.#car('cabin', 'accent', box(0.5, 0.012, 0.018, k * 0.26, cabinTop(shape, 0.86) + 0.028, 0.86, 0, k * 0.12)); // wipers
    }

    for (const [side, k] of [['L', 1], ['R', -1]]) {
      const s = (z, i) => sectionAt(shape, z)[i];
      const fender = `fender${side}`, door = `door${side}`, thigh = `thighPlate${side}`, calf = `calf${side}`;
      // Front wing: bumper corner with an air duct, and a headlight unit of three lenses under a light bar
      this.#car(fender, 'paint', panel(shape, ...HOOD, 0, 5, k));
      this.#car(fender, 'paint', endCap(shape, true, k * 0.62, k));
      this.#car(fender, 'accent', box(0.26, 0.15, 0.03, k * 0.79 * w, floor + 0.17, 2.272, 0, k * 0.1), box(0.36, 0.025, 0.32, k * 0.76 * w, floor - 0.035, 2.13, 0, k * 0.35));
      const lx = s(2.2, 4)[0] * 0.74, ly = shape.nose + 0.005;
      this.#car(fender, 'accent', box(0.42, 0.1, 0.06, k * lx, ly - 0.025, 2.275, 0, k * 0.08, k * 0.05));
      this.#car(fender, 'steel', ...[-0.13, 0, 0.13].map((x) => new TorusGeometry(0.036, 0.007, 6, 18).translate(k * lx + x, ly - 0.035, 2.318)), ...[0.13, 0.17, 0.21].map((y) => box(0.24, 0.01, 0.03, k * 0.79 * w, floor + y, 2.285, 0, k * 0.1)));
      this.#car(fender, 'lamp', ...[-0.13, 0, 0.13].map((x) => new SphereGeometry(0.03, 12, 8).scale(1, 1, 0.5).translate(k * lx + x, ly - 0.035, 2.314)), box(0.4, 0.016, 0.03, k * lx, ly + 0.026, 2.308, 0, k * 0.16, k * 0.05));
      this.#car(fender, 'accent', ...[0, 1, 2].map((i) => box(0.016, 0.028, 0.17, k * (s(0.94, 3)[0] + 0.004), 0.05 + i * 0.05, 0.955, 0.12))); // vent behind the wheel

      // Door: mirror on a stalk, flush handle, sill with a light line
      this.#car(door, 'paint', panel(shape, ...DOOR, 1, 5, k), new SphereGeometry(0.1, 14, 10).scale(1.05, 0.58, 0.72).translate(k * w * 0.98, shape.hood + 0.13, 0.68));
      this.#car(door, 'accent', panel(shape, ...DOOR, 0, 1, k), box(0.18, 0.022, 0.05, k * (w * 0.87), shape.hood + 0.07, 0.68, 0, 0, k * 0.3), box(0.05, 0.05, 1.3, k * (w * 0.94), -0.37, 0.22));
      this.#car(door, 'glass', box(0.16, 0.085, 0.01, k * w * 0.98, shape.hood + 0.13, 0.612));
      this.#car(door, 'steel', box(0.014, 0.024, 0.19, k * (s(-0.22, 3)[0] * 1.004), lerp(s(-0.22, 3)[1], s(-0.22, 4)[1], 0.45), -0.22));
      this.#car(door, 'glow', box(0.012, 0.014, 0.86, k * (w * 0.968), -0.27, 0.22));

      // Rear quarter: intake ahead of the wheel, then lights, vents, exhausts and diffuser
      this.#car(thigh, 'paint', panel(shape, ...THIGH, 0, 8, k));
      this.#car(thigh, 'accent', ...[0, 1, 2, 3].map((i) => box(0.016, 0.024, 0.2 - i * 0.03, k * (s(-0.66, 3)[0] + 0.004), 0.0 + i * 0.045, -0.66 - i * 0.015, 0.12)));
      this.#car(calf, 'paint', panel(shape, ...TAIL, 0, 8, k));
      this.#car(calf, 'accent', endCap(shape, false, k > 0 ? 0 : -1, k > 0 ? 1 : 0), box(0.86 * w, 0.03, 0.3, k * 0.43 * w, -0.27, -2.2, -0.25), ...[0.12, 0.34, 0.56, 0.76].map((x) => box(0.016, 0.13, 0.32, k * x * w, -0.22, -2.2)));
      this.#car(calf, 'accent', box(0.8 * w, 0.115, 0.04, k * 0.41 * w, shape.tail - 0.135, -2.285));
      this.#car(calf, 'tail', box(0.78 * w, 0.018, 0.03, k * 0.4 * w, shape.tail - 0.095, -2.305), ...[0.46, 0.58, 0.7].map((x) => box(0.09 * w, 0.045, 0.03, k * x * w, shape.tail - 0.15, -2.303)));
      this.#car(calf, 'steel', ...[0.3, 0.44].map((x) => new TorusGeometry(0.052, 0.012, 8, 20).translate(k * x, -0.13, -2.33)), rod(0.05, 0.16, k * 0.3, -0.13, -2.26, 'z'), rod(0.05, 0.16, k * 0.44, -0.13, -2.26, 'z'), ...[0, 1, 2].map((i) => box(0.3, 0.01, 0.02, k * 0.7 * w, 0.02 + i * 0.045, -2.3)));
      if (shape.spoiler === 'wing') {
        this.#car(calf, 'accent', box(0.86 * w, 0.035, 0.32, k * 0.43 * w, shape.tail + 0.32, -2.08, -0.12), box(0.04, 0.34, 0.16, k * 0.52 * w, shape.tail + 0.13, -2.0, -0.2));
        this.#car(calf, 'paint', box(0.03, 0.2, 0.4, k * 0.87 * w, shape.tail + 0.3, -2.08));
      } else if (shape.spoiler === 'lip') this.#car(calf, 'accent', box(0.78 * w, 0.02, 0.2, k * 0.39 * w, shape.tail + 0.035, -2.17, 0.2));
      for (const [at, joint] of [[AXLE_FRONT, fender], [AXLE_REAR, calf]]) {
        const arch = new TorusGeometry(0.472, 0.02, 6, 28, Math.PI).rotateY(HALF_PI).scale(1.4, 1, 1).translate(k * (s(at, 3)[0] * 0.992), WHEEL_Y, at);
        this.#car(joint, 'accent', arch, new CylinderGeometry(0.465, 0.465, 0.42, 20, 1, true, HALF_PI - 1.3, 2.6).rotateZ(HALF_PI).translate(k * 0.74 * w, WHEEL_Y, at));
      }
      for (const [joint, z] of [[`wheelF${side}`, AXLE_FRONT], [`wheelR${side}`, AXLE_REAR]]) this.#buildWheel(joint, k, z);
    }
  }

  /** The rotating parts sit in their own group so spin never fights the transformation. */
  #buildWheel(joint, k) {
    const spinner = new Group(), hub = new Group(), R = 0.39, lathe = (pts, seg = 40) => new LatheGeometry(pts.map(([r, x]) => new Vector2(r, x)), seg).rotateZ(k * -HALF_PI);
    // Tyre: rounded shoulders, three grooves round the tread, a rim guard on the wall
    const tyre = [[0.275, -0.12], [0.3, -0.142], [0.345, -0.146], [0.377, -0.128], [R, -0.098], [R, -0.062], [0.374, -0.06], [0.374, -0.048], [R, -0.046], [R, -0.008], [0.374, -0.006], [0.374, 0.006], [R, 0.008], [R, 0.046], [0.374, 0.048], [0.374, 0.06], [R, 0.062], [R, 0.098], [0.377, 0.128], [0.345, 0.146], [0.3, 0.142], [0.275, 0.12]];
    const parts = {
      rubber: [lathe(tyre, 48)],
      accent: [lathe([[0.27, -0.12], [0.255, -0.08], [0.25, 0.07], [0.272, 0.12]]), rod(0.045, 0.02, k * 0.128, 0, 0, 'x', 18)],
      steel: [new TorusGeometry(0.271, 0.011, 8, 48).rotateY(HALF_PI).translate(k * 0.126, 0, 0), rod(0.06, 0.05, k * 0.1, 0, 0, 'x', 20)],
      glow: [new TorusGeometry(0.05, 0.004, 6, 24).rotateY(HALF_PI).translate(k * 0.138, 0, 0)],
    };
    for (let i = 0; i < 7; i++) { // seven split spokes, dished towards the hub
      const turn = new Matrix4().makeRotationX((i / 7) * Math.PI * 2);
      for (const t of [0.13, -0.13]) parts.steel.push(wedge(0.022, 0.215, 0.026, 0, 0.158, 0, 0.75, t, 0, k * -0.09).translate(k * 0.112, 0, 0).applyMatrix4(turn));
      parts.accent.push(rod(0.009, 0.03, k * 0.124, 0.038, 0, 'x', 6).applyMatrix4(turn));
    }
    for (const [m, list] of Object.entries(parts)) spinner.add(new Mesh(mergeGeometries(list.map((g) => plain(g))), this.materials[m]));
    // Brake disc and caliper steer with the wheel but do not turn with it
    hub.add(new Mesh(mergeGeometries([rod(0.205, 0.022, k * 0.03, 0, 0, 'x', 36), rod(0.09, 0.06, k * 0.04, 0, 0, 'x', 20)].map((g) => plain(g))), this.materials.steel));
    hub.add(new Mesh(mergeGeometries([-0.5, -0.25, 0, 0.25, 0.5].map((t) => plain(box(0.075, 0.075, 0.062, k * 0.035, 0, 0.185).applyMatrix4(new Matrix4().makeRotationX(t))))), this.materials.caliper));
    this.joints[joint].add(spinner, hub);
    this.joints[joint].spinner = spinner;
  }

  // --- robot frame, authored standing up --------------------------------------

  #buildRobotFrame() {
    const { shape } = this.spec;
    const cable = (r, ...pts) => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), 14, r, 6);
    const bolts = (list, z) => list.map(([x, y]) => rod(0.02, 0.03, x, y, z, 'z', 6));
    // Hips: a split belt of plates over a cross shaft
    this.#bot('pelvis', 'frame', wedge(0.72, 0.3, 0.42, 0, -0.08, 0, 0.8), rod(0.13, 1.06, 0, -0.16, 0, 'x'), box(0.24, 0.3, 0.34, 0, -0.28, 0.02));
    this.#bot('pelvis', 'steel', rod(0.045, 0.42, 0.16, 0.14, 0.06), rod(0.045, 0.42, -0.16, 0.14, 0.06), rod(0.09, 0.36, 0, 0.14, -0.08), rod(0.155, 0.05, 0.4, -0.16, 0, 'x', 20), rod(0.155, 0.05, -0.4, -0.16, 0, 'x', 20), ...bolts([[0.1, -0.06], [-0.1, -0.06], [0, -0.24]], 0.325));
    this.#bot('pelvis', 'accent', wedge(0.34, 0.34, 0.14, 0, -0.16, 0.24, 1.5), wedge(0.2, 0.2, 0.1, 0.27, -0.06, 0.24, 0.8, 0, 0.3, 0.2), wedge(0.2, 0.2, 0.1, -0.27, -0.06, 0.24, 0.8, 0, -0.3, -0.2));
    this.#bot('pelvis', 'paint', wedge(0.2, 0.17, 0.05, 0, -0.12, 0.315, 1.35));
    // Waist: overlapping plates and cables in front of the spine
    this.#bot('torso', 'frame', box(0.98, 0.72, 0.4, 0, 0.98, 0.02), wedge(0.7, 0.4, 0.36, 0, 0.42, 0.02, 1.25), rod(0.14, 1.9, 0, 1.22, 0, 'x'), rod(0.12, 0.22, 0, 1.44, 0));
    this.#bot('torso', 'accent', ...[0, 1, 2].map((i) => wedge(0.3 + i * 0.07, 0.1, 0.08, 0, 0.22 + i * 0.105, 0.24 + i * 0.012, 1.12)));
    this.#bot('torso', 'steel', rod(0.05, 0.5, 0.3, 0.52, 0.2), rod(0.05, 0.5, -0.3, 0.52, 0.2), box(0.5, 0.06, 0.46, 0, 1.36, 0.02), ...[1, -1].map((k) => rod(0.075, 0.07, k * 0.3, 0.72, 0.2)));
    this.#bot('torso', 'rubber', ...[1, -1].flatMap((k) => [cable(0.022, [k * 0.2, 0.1, 0.16], [k * 0.36, 0.3, 0.24], [k * 0.4, 0.55, 0.16], [k * 0.36, 0.75, 0.1]), cable(0.018, [k * 0.14, 1.36, 0.16], [k * 0.26, 1.52, 0.2], [k * 0.44, 1.46, 0.1], [k * 0.5, 1.28, 0.02])]));
    this.#bot('torso', 'glow', rod(0.075, 0.05, 0, 0.6, 0.27, 'z', 18));
    this.#bot('torso', 'steel', new TorusGeometry(0.092, 0.018, 8, 24).translate(0, 0.6, 0.29));
    // Collar round the neck, and engine detail that shows behind the shoulders
    this.#bot('torso', 'accent', ...[1, -1].map((k) => wedge(0.3, 0.16, 0.26, k * 0.3, 1.44, 0.1, 0.7, 0.2, 0, k * -0.32)));
    this.#bot('torso', 'steel', ...[1, -1].flatMap((k) => [0, 1, 2].map((i) => rod(0.034, 0.2, k * (0.42 + i * 0.09), 1.5, -0.16, 'y', 10))));
    this.#buildHead(shape);

    for (const [side, k] of [['L', 1], ['R', -1]]) {
      const [fender, shoulder, elbow, hand, hip, knee, foot] = ['fender', 'shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot'].map((n) => n + side);
      this.#bot(fender, 'frame', wedge(0.42, 0.36, 0.74, k * 1.08, 1.42, 0.02, 0.8));
      this.#bot(fender, 'steel', ...[0.2, 0, -0.2].map((z) => rod(0.03, 0.46, k * 1.08, 1.24, z, 'x', 10)));
      // Upper arm
      this.#bot(shoulder, 'frame', new SphereGeometry(0.19, 20, 14).translate(k * 1.02, 1.22, 0), wedge(0.3, 0.62, 0.32, k * 1.06, 0.84, 0, 1.2));
      this.#bot(shoulder, 'steel', rod(0.04, 0.5, k * 1.0, 0.82, 0.18), rod(0.04, 0.5, k * 1.1, 0.82, -0.18), new TorusGeometry(0.17, 0.02, 8, 24).rotateX(HALF_PI).translate(k * 1.05, 0.62, 0));
      this.#bot(shoulder, 'accent', wedge(0.34, 0.34, 0.38, k * 1.06, 0.92, 0, 1.15), box(0.04, 0.24, 0.2, k * 1.255, 0.92, 0));
      this.#bot(shoulder, 'paint', wedge(0.24, 0.24, 0.05, k * 1.06, 0.94, 0.205, 1.1));
      this.#bot(shoulder, 'rubber', cable(0.02, [k * 0.94, 1.08, 0.16], [k * 0.88, 0.85, 0.24], [k * 0.96, 0.62, 0.2], [k * 1.06, 0.5, 0.14]));
      // Forearm: three plates, a grille and a wrist ring
      this.#bot(elbow, 'steel', rod(0.13, 0.36, k * 1.12, 0.45, 0, 'x', 20), rod(0.075, 0.42, k * 1.12, 0.45, 0, 'x', 6), rod(0.125, 0.05, k * 1.14, -0.31, 0.02, 'y', 20));
      this.#bot(elbow, 'frame', wedge(0.32, 0.66, 0.34, k * 1.13, 0.05, 0, 1.18), box(0.1, 0.5, 0.1, k * 1.13, 0.06, 0.2));
      this.#bot(elbow, 'glow', box(0.022, 0.24, 0.03, k * 1.13, 0.04, 0.288));
      this.#bot(elbow, 'paint', wedge(0.38, 0.3, 0.12, k * 1.13, 0.12, 0.21, 1.12), wedge(0.33, 0.16, 0.11, k * 1.13, -0.14, 0.2, 1.1));
      this.#bot(elbow, 'accent', ...[0, 1, 2].map((i) => box(0.26, 0.016, 0.03, k * 1.13, -0.245 - i * 0.03, 0.18)));
      // Hand: palm, three fingers of two bones each, and a thumb
      const hx = k * 1.14;
      this.#bot(hand, 'frame', wedge(0.13, 0.2, 0.27, hx, -0.44, 0.02, 0.9), box(0.05, 0.14, 0.22, hx + k * 0.08, -0.43, 0.02));
      for (const z of [-0.09, 0, 0.09]) {
        this.#bot(hand, 'steel', box(0.062, 0.12, 0.066, hx + k * 0.045, -0.585, 0.02 + z, 0, 0, k * -0.2), box(0.056, 0.11, 0.06, hx + k * 0.02, -0.69, 0.02 + z, 0, 0, k * -0.55));
        this.#bot(hand, 'accent', rod(0.032, 0.076, hx + k * 0.055, -0.53, 0.02 + z, 'z', 10), rod(0.028, 0.07, hx + k * 0.04, -0.645, 0.02 + z, 'z', 10));
      }
      this.#bot(hand, 'steel', box(0.06, 0.12, 0.066, hx - k * 0.07, -0.5, 0.15, -0.5), box(0.052, 0.1, 0.056, hx - k * 0.07, -0.585, 0.17, 0.1));

      // Thigh
      this.#bot(hip, 'steel', rod(0.17, 0.34, k * 0.46, -0.16, 0, 'x', 24), rod(0.09, 0.4, k * 0.46, -0.16, 0, 'x', 6), rod(0.045, 0.6, k * 0.5, -0.66, 0.2));
      this.#bot(hip, 'frame', wedge(0.4, 0.8, 0.42, k * 0.49, -0.62, 0, 1.12));
      this.#bot(hip, 'paint', wedge(0.4, 0.34, 0.1, k * 0.5, -0.48, 0.25, 1.12), wedge(0.34, 0.16, 0.09, k * 0.5, -0.76, 0.245, 1.12));
      this.#bot(hip, 'accent', box(0.16, 0.22, 0.03, k * 0.5, -0.46, 0.305), box(0.03, 0.4, 0.22, k * 0.72, -0.58, 0.02));
      this.#bot(hip, 'steel', ...bolts([[k * 0.38, -0.36], [k * 0.62, -0.36]], 0.31));
      this.#bot(hip, 'rubber', cable(0.024, [k * 0.3, -0.24, 0.18], [k * 0.24, -0.5, 0.26], [k * 0.28, -0.8, 0.26], [k * 0.36, -1.02, 0.18]));
      // Knee cap and shin: stepped armour with a light line and side vents
      this.#bot(knee, 'steel', rod(0.17, 0.46, k * 0.52, -1.12, 0.03, 'x', 24), rod(0.1, 0.5, k * 0.52, -1.12, 0.03, 'x', 6));
      this.#bot(knee, 'accent', wedge(0.36, 0.34, 0.16, k * 0.52, -1.1, 0.27, 0.6), box(0.26, 0.06, 0.16, k * 0.55, -1.98, 0.26));
      this.#bot(knee, 'paint', wedge(0.22, 0.2, 0.05, k * 0.52, -1.1, 0.365, 0.6), wedge(0.46, 0.46, 0.14, k * 0.55, -1.5, 0.3, 0.8), wedge(0.4, 0.2, 0.13, k * 0.55, -1.84, 0.29, 1.1));
      this.#bot(knee, 'frame', wedge(0.42, 0.86, 0.4, k * 0.54, -1.58, 0.05, 0.85), rod(0.05, 0.6, k * 0.54, -1.6, 0.28));
      this.#bot(knee, 'glow', box(0.026, 0.28, 0.03, k * 0.55, -1.52, 0.372));
      this.#bot(knee, 'steel', ...[0, 1, 2, 3].map((i) => box(0.03, 0.02, 0.2, k * 0.33, -1.42 - i * 0.05, 0.12)), ...bolts([[k * 0.42, -1.76], [k * 0.68, -1.76]], 0.355));
      // Foot: heel, arch and two toes
      this.#bot(foot, 'frame', wedge(0.4, 0.2, 0.66, k * 0.56, -2.19, 0.04, 0.72), rod(0.12, 0.42, k * 0.55, -2.06, 0, 'x', 18));
      this.#bot(foot, 'accent', wedge(0.21, 0.14, 0.42, k * 0.56 + 0.115, -2.21, 0.46, 0.72), wedge(0.21, 0.14, 0.42, k * 0.56 - 0.115, -2.21, 0.46, 0.72), wedge(0.3, 0.13, 0.14, k * 0.56, -2.19, -0.31, 0.7));
      this.#bot(foot, 'paint', wedge(0.34, 0.09, 0.26, k * 0.56, -2.085, 0.27, 0.7, 0.32));
      this.#bot(foot, 'steel', rod(0.05, 0.44, k * 0.56, -2.18, 0.27, 'x', 12));
      this.#bot(foot, 'glow', box(0.24, 0.018, 0.03, k * 0.56, -2.12, 0.415, 0.32));
    }
  }

  #buildHead({ visor, crest }) {
    const y = 1.84;
    // Helmet, brow, cheek guards and a slatted mouth plate
    this.#bot('head', 'frame', wedge(0.34, 0.4, 0.38, 0, y, 0.0, 0.84), rod(0.1, 0.26, 0, y - 0.26, 0), box(0.2, 0.05, 0.08, 0, y - 0.2, 0.17, 0.2));
    this.#bot('head', 'paint', wedge(0.42, 0.18, 0.44, 0, y + 0.2, -0.01, 0.7), wedge(0.34, 0.055, 0.1, 0, y + 0.105, 0.21, 0.8, 0.3), ...[1, -1].flatMap((k) => [box(0.055, 0.3, 0.26, k * 0.205, y - 0.01, -0.02), wedge(0.05, 0.2, 0.15, k * 0.185, y - 0.1, 0.15, 0.6, -0.25, 0, k * 0.12)]));
    this.#bot('head', 'steel', wedge(0.22, 0.17, 0.09, 0, y - 0.115, 0.195, 0.85, 0.08), ...[1, -1].flatMap((k) => [rod(0.075, 0.05, k * 0.245, y + 0.02, 0, 'x', 18), rod(0.02, 0.12, k * 0.12, y - 0.3, 0.05)]));
    this.#bot('head', 'accent', ...[0, 1, 2].map((i) => box(0.15, 0.014, 0.02, 0, y - 0.155 + i * 0.038, 0.24)), box(0.31, 0.085, 0.03, 0, y + 0.04, 0.185), box(0.05, 0.09, 0.04, 0, y + 0.02, 0.215));
    const eye = (x, w, h, tilt) => box(w, h, 0.03, x, y + 0.045, 0.21, 0, 0, tilt);
    if (visor === 'slot') this.#bot('head', 'glow', box(0.26, 0.026, 0.05, 0, y + 0.05, 0.205));
    else for (const k of [1, -1]) this.#bot('head', 'glow', eye(k * 0.087, 0.105, visor === 'band' ? 0.036 : 0.048, k * (visor === 'band' ? 0.12 : 0.28)));
    if (crest === 'fin') this.#bot('head', 'accent', box(0.045, 0.2, 0.4, 0, y + 0.31, -0.06, -0.3), box(0.02, 0.1, 0.3, 0.12, y + 0.29, -0.06, -0.3), box(0.02, 0.1, 0.3, -0.12, y + 0.29, -0.06, -0.3));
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
    this.setProgress(this.progress);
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
    // On the road the body squats low over its wheels; replaced parts stay at the height they were made for
    const low = this.replaced ? 0 : 0.075 * (1 - smoothstep(0, 0.1, p));
    this.joints.pelvis.position.y -= low;
    for (const n of ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) this.joints[n].position.y += low;
    if (this.body) this.body.position.y = -low;
    this.machinery.update(p);
  }

  dispose() {
    this.traverse((o) => o.geometry?.dispose());
    Object.values(this.materials).forEach((m) => m.dispose());
    this.machinery.dispose();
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
