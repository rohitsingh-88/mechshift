import { Euler, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { stageAt } from './TransformationSequence.js';

const euler = new Euler();

/**
 * One hinge or slide. It knows its pose in the vehicle and in the robot, both given in
 * body space, and moves between them during its own stage of the sequence.
 * Because joints are parented, the two poses are stored relative to the parent joint.
 */
export class MechanicalJoint extends Object3D {
  constructor(name, stage, parent, carPose, botPose) {
    super();
    this.name = name;
    this.stage = stage;
    this.carWorld = carPose;
    this.botWorld = botPose;
    this.isRoot = !(parent instanceof MechanicalJoint);
    const local = (world, parentWorld) => {
      const m = parentWorld ? new Matrix4().copy(parentWorld).invert().multiply(world) : world;
      const pose = { p: new Vector3(), q: new Quaternion() };
      m.decompose(pose.p, pose.q, new Vector3());
      return pose;
    };
    this.car = local(carPose, this.isRoot ? null : parent.carWorld);
    this.bot = local(botPose, this.isRoot ? null : parent.botWorld);
    this.flex = new Quaternion(); // extra rotation from walking, steering and so on
    this.shift = new Vector3(); // extra offset: suspension travel, damage
    parent.add(this);
  }

  /** Pose for overall progress p (0 vehicle, 1 robot). */
  pose(p) {
    const t = stageAt(this.stage, p);
    this.position.lerpVectors(this.car.p, this.bot.p, t).add(this.shift);
    this.quaternion.slerpQuaternions(this.car.q, this.bot.q, t).multiply(this.flex);
  }
  flexEuler(x, y, z) {
    this.flex.setFromEuler(euler.set(x, y, z));
  }

  /** Attach a mesh authored in body space as it looks in the vehicle. */
  addCarPart(mesh) {
    return this.#attach(mesh, this.carWorld);
  }
  /** Attach a mesh authored in body space as it looks in the robot. */
  addBotPart(mesh) {
    return this.#attach(mesh, this.botWorld);
  }
  #attach(mesh, world) {
    mesh.updateMatrix();
    mesh.geometry.applyMatrix4(new Matrix4().copy(world).invert().multiply(mesh.matrix));
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    this.add(mesh);
    return mesh;
  }
}
