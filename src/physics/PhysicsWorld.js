import RAPIER from '@dimforge/rapier3d-compat';
import { FIXED_DT, GRAVITY } from '../utils/Constants.js';

let ready;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Thin wrapper over a Rapier world: static geometry, surface lookup, rays and contact events. */
export class PhysicsWorld {
  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = FIXED_DT;
    this.queue = new RAPIER.EventQueue(true);
    this.surfaces = new Map(); // collider handle -> surface name or (x, z) => name
    this.owners = new Map(); // collider handle -> game object
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  #static(desc, surface, friction = 0.6) {
    const c = this.world.createCollider(desc.setFriction(friction));
    this.surfaces.set(c.handle, surface);
    return c;
  }
  addMesh(positions, indices, surface) {
    return this.#static(
      RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES), surface);
  }
  addBox(b) {
    const desc = RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z);
    if (b.q) desc.setRotation(b.q);
    // Low friction lets cars scrape along walls instead of sticking to them.
    desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
    return this.#static(desc, b.surface ?? 'concrete', b.friction ?? 0.08);
  }
  addCylinder(c) {
    return this.#static(
      RAPIER.ColliderDesc.cylinder(c.h / 2, c.r).setTranslation(c.x, c.y + c.h / 2, c.z), 'rock', 0.2);
  }
  addHull(points, surface) {
    return this.#static(RAPIER.ColliderDesc.convexHull(points), surface);
  }
  /** A loose object the player can knock around. */
  addDynamicBox(b, owner) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(b.x, b.y, b.z).setAngularDamping(0.6).setLinearDamping(0.1)
        .setRotation({ x: 0, y: Math.sin((b.yaw ?? 0) / 2), z: 0, w: Math.cos((b.yaw ?? 0) / 2) }));
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setMass(b.mass).setFriction(0.6), body);
    this.surfaces.set(col.handle, 'metal');
    if (owner) {
      this.owners.set(col.handle, owner);
      owner.body = body;
    }
    return body;
  }
  addKinematicBox(b) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(b.x, b.y, b.z));
    const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setFriction(0.1), body);
    this.surfaces.set(col.handle, 'metal');
    return body;
  }
  removeBody(body) {
    for (let i = 0; i < body.numColliders(); i++) {
      this.surfaces.delete(body.collider(i).handle);
      this.owners.delete(body.collider(i).handle);
    }
    this.world.removeRigidBody(body);
  }
  removeCollider(c) {
    this.surfaces.delete(c.handle);
    this.owners.delete(c.handle);
    this.world.removeCollider(c, true);
  }

  /** Nearest hit along a ray: { distance, normal, surface, collider } or null. */
  raycast(ox, oy, oz, dx, dy, dz, max, excludeBody, fixedOnly = false) {
    const { origin, dir } = this.ray;
    origin.x = ox; origin.y = oy; origin.z = oz;
    dir.x = dx; dir.y = dy; dir.z = dz;
    const hit = this.world.castRayAndGetNormal(this.ray, max, true, fixedOnly ? RAPIER.QueryFilterFlags.ONLY_FIXED : undefined, undefined, undefined, excludeBody);
    if (!hit) return null;
    const s = this.surfaces.get(hit.collider.handle);
    const surface = typeof s === 'function'
      ? s(ox + dx * hit.timeOfImpact, oz + dz * hit.timeOfImpact, oy + dy * hit.timeOfImpact) : s ?? 'metal';
    return { distance: hit.timeOfImpact, normal: hit.normal, surface, collider: hit.collider };
  }

  step() {
    this.world.step(this.queue);
  }
  get bodyCount() {
    let n = 0;
    this.world.forEachRigidBody(() => n++);
    return n;
  }
  dispose() {
    this.queue.free();
    this.world.free();
  }
}
export { RAPIER };
