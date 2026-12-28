import { Quaternion, Vector3 } from 'three';
import { RAPIER } from '../physics/PhysicsWorld.js';
import { VehiclePhysics } from '../physics/VehiclePhysics.js';
import { Transformer } from '../transformation/Transformer.js';
import { rideHeight, stageAt } from '../transformation/TransformationSequence.js';
import { StandController } from '../transformation/StandController.js';
import { RobotController } from '../transformation/RobotController.js';
import { FlightController } from '../transformation/FlightController.js';
import { CAR_HEIGHT, BOT_HEIGHT } from '../utils/Constants.js';
import { clamp } from '../utils/MathUtils.js';

export const emptyInput = () => ({
  throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, heading: 0,
  jump: false, descend: false, walk: false, dodge: false, attack: false,
});

const q = new Quaternion(), v = new Vector3();

/** One machine: a rigid body plus the controllers for each configuration it can take. */
export class Shiftcore {
  isShiftcore = true;

  constructor(game, spec, { x, y, z, yaw = 0 }, isPlayer = false) {
    this.game = game;
    this.spec = spec;
    this.isPlayer = isPlayer;
    const { physics } = game;
    const m = spec.mass;
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setAdditionalMassProperties(m, { x: 0, y: -0.22, z: 0 }, { x: m * 1.75, y: m * 1.9, z: m * 0.7 }, { x: 0, y: 0, z: 0, w: 1 })
        .setSoftCcdPrediction(1.2).setCanSleep(false));
    const make = (desc) => {
      const c = physics.world.createCollider(
        desc.setDensity(0).setFriction(0.15).setRestitution(0.15)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * 60), this.body);
      physics.owners.set(c.handle, this);
      physics.surfaces.set(c.handle, 'metal');
      return c;
    };
    this.carCollider = make(RAPIER.ColliderDesc.roundCuboid(0.86, 0.2, 2.08, 0.12).setTranslation(0, 0.04, 0));
    this.cabinCollider = make(RAPIER.ColliderDesc.roundCuboid(0.5, 0.12, 0.8, 0.1).setTranslation(0, 0.48, -0.35));
    this.botCollider = make(RAPIER.ColliderDesc.capsule(0.9, 0.85).setTranslation(0, 0.35, 0));

    this.vehicle = new VehiclePhysics(physics, this.body, spec);
    this.stand = new StandController(physics, this.body);
    this.robot = new RobotController(this.stand, spec);
    this.flight = new FlightController(this.stand, spec);
    this.transformer = new Transformer();
    this.input = emptyInput();
    this.position = new Vector3();
    this.velocity = new Vector3();
    this.rotation = new Quaternion();
    this.prevPosition = new Vector3();
    this.prevRotation = new Quaternion();
    this.mode = 'vehicle';
    this.health = 100;
    this.nitro = 60;
    this.nitroActive = false;
    this.boostTime = 0;
    this.stallTime = 0;
    this.impactCooldown = 0;
    this.powerScale = 1; // adaptive difficulty hook
    this.road = null;
    this.teleport(x, y, z, yaw);
  }

  get speed() {
    return this.velocity.length();
  }
  get yaw() {
    return this.mode === 'vehicle' && !this.transformer.active
      ? Math.atan2(2 * (this.rotation.x * this.rotation.z + this.rotation.w * this.rotation.y),
        1 - 2 * (this.rotation.x ** 2 + this.rotation.y ** 2))
      : this.stand.yaw;
  }
  get grounded() {
    if (this.transformer.active || this.mode === 'robot') return this.stand.grounded;
    return this.mode === 'vehicle' && this.vehicle.grounded > 1;
  }
  get surface() {
    return this.mode === 'vehicle' ? this.vehicle.surface : this.stand.surface;
  }

  /** Place on the ground at (x, y, z), where y is ground height. */
  teleport(x, y, z, yaw) {
    const h = this.transformer.progress > 0.5 ? BOT_HEIGHT : CAR_HEIGHT;
    this.body.setTranslation({ x, y: y + h + 0.05, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.stand.yaw = yaw;
    this.vehicle.reset();
    this.robot.reset();
    this.stallTime = 0;
    this.boostTime = 0;
    this.road = this.game.env.track.nearest(x, y, z);
    this.#applyMode();
    this.#sync();
    this.prevPosition.copy(this.position);
    this.prevRotation.copy(this.rotation);
  }

  #applyMode() {
    const standing = this.mode !== 'vehicle' || this.transformer.active;
    this.body.lockRotations(standing, true);
    const tall = this.transformer.progress > 0.45;
    this.carCollider.setEnabled(!tall);
    this.cabinCollider.setEnabled(!tall);
    this.botCollider.setEnabled(tall);
  }

  /** Ask for another configuration. Returns null on success or the reason it was refused. */
  requestMode(mode) {
    if (this.transformer.active) return 'already transforming';
    if (mode === this.mode) return `already in ${mode} mode`;
    if (this.stallTime > 0) return 'systems are rebooting';
    if (mode === 'flight') {
      if (!this.game.canFly(this)) return 'flight is disabled during races, except over broken road';
      if (this.mode !== 'robot') return 'flight starts from robot mode';
      this.mode = 'flight';
      this.flight.start();
      this.game.events.emit('takeoff', this);
      return null;
    }
    if (this.mode === 'vehicle') {
      const p = this.position;
      if (this.vehicle.upright < 0.4) return 'the vehicle is overturned';
      if (this.game.physics.raycast(p.x, p.y + 0.8, p.z, 0, 1, 0, 3.6, this.body)) return 'not enough headroom';
      this.stand.yaw = this.yaw;
    } else if (this.mode === 'flight') {
      if (mode === 'vehicle' && this.flight.altitude > 6) return 'too high to transform: land first';
      this.flight.stop();
      if (mode === 'robot') {
        this.mode = 'robot';
        return null;
      }
    }
    this.fromMode = this.mode;
    this.mode = mode;
    this.transformer.request(mode);
    this.#applyMode();
    this.game.events.emit('transformStart', { core: this, mode });
    return null;
  }

  step(dt) {
    const { events } = this.game;
    this.prevPosition.copy(this.position);
    this.prevRotation.copy(this.rotation);
    this.impactCooldown -= dt;
    const input = this.input;
    if (this.stallTime > 0) {
      this.stallTime -= dt;
      input.throttle = input.steer = 0;
      input.nitro = false;
      if (this.stallTime <= 0) {
        this.health = 45;
        events.emit('rebooted', this);
      }
    }
    this.nitroActive = input.nitro && this.nitro > 0 && this.mode === 'vehicle' && input.throttle > 0 && !this.transformer.active;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - this.spec.nitroUse * dt);
    else this.addNitro((this.mode === 'vehicle' && this.vehicle.drifting ? 15 : 2) * dt);

    if (this.transformer.active) this.#stepTransform(dt);
    else if (this.mode === 'vehicle') {
      const landed = this.vehicle.step(dt, input, this.nitroActive);
      if (this.powerScale !== 1 && input.throttle > 0 && this.vehicle.grounded)
        this.#push((this.powerScale - 1) * this.spec.accel * 1.6 * dt);
      if (this.boostTime > 0) {
        this.boostTime -= dt;
        if (this.vehicle.speed < this.spec.topSpeed * 1.35) this.#push(24 * dt);
      }
      if (landed > 2) {
        events.emit('landed', { core: this, speed: landed });
        if (landed > 13) this.takeDamage((landed - 13) * 2);
      }
    } else if (this.mode === 'robot') {
      const e = this.robot.step(dt, input);
      if (e.landed > 2) events.emit('landed', { core: this, speed: e.landed });
      if (e.jumped) events.emit('jumped', this);
      if (e.dodged) events.emit('dodged', this);
      if (e.step) events.emit('footstep', this);
      if (e.strike) this.#strike();
    } else if (this.flight.step(dt, input)) this.requestMode('robot');
  }

  #push(dv) {
    v.set(0, 0, 1).applyQuaternion(this.rotation).multiplyScalar(this.spec.mass * dv);
    this.body.applyImpulse(v, true);
  }

  /** Shove from outside, as a change of speed (m/s) along a direction. */
  push(x, y, z, dv) {
    const k = this.spec.mass * dv;
    this.body.applyImpulse(v.set(x * k, y * k, z * k), true);
  }

  #stepTransform(dt) {
    const { events } = this.game;
    for (const stage of this.transformer.step(dt)) events.emit('transformStage', { core: this, stage });
    const p = this.transformer.progress;
    const toCar = this.mode === 'vehicle';
    // Momentum carries through the change, eased towards what the new form can handle.
    const lv = this.body.linvel(), speed = Math.hypot(lv.x, lv.z);
    const cap = toCar ? 24 : this.spec.run * 1.1;
    const want = this.input.throttle > 0 ? Math.max(toCar ? 14 : 8, Math.min(speed, cap)) : Math.min(speed, cap) * 0.6;
    this.stand.step(dt, {
      height: rideHeight(p), vx: Math.sin(this.stand.yaw) * want, vz: Math.cos(this.stand.yaw) * want,
      accel: 20, lean: 1 - stageAt('chassis', p), blend: 0.2,
    });
    this.#applyMode();
    if (!this.transformer.active) {
      this.vehicle.reset();
      this.robot.reset();
      events.emit('transformEnd', { core: this, mode: this.mode });
    }
  }

  /** Punch: damage breakable targets and shove anything loose in front. */
  #strike() {
    const { game } = this;
    const dx = Math.sin(this.stand.yaw), dz = Math.cos(this.stand.yaw), p = this.position;
    let hitAny = game.missions.strike(this, p.x + dx * 2, p.z + dz * 2, 4);
    const hit = game.physics.raycast(p.x, p.y - 0.9, p.z, dx, 0, dz, 4.2, this.body);
    const other = hit?.collider.parent();
    if (other?.isDynamic()) {
      const k = 9000 * this.spec.power;
      other.applyImpulse({ x: dx * k, y: k * 0.35, z: dz * k }, true);
      hitAny = true;
      const owner = game.physics.owners.get(hit.collider.handle);
      owner?.takeDamage?.(12 * this.spec.power);
      if (owner?.breakAt) game.collisions.shatter(owner, this);
    }
    game.events.emit('strike', { core: this, hit: hitAny || !!hit });
  }

  takeDamage(amount) {
    if (this.stallTime > 0) return;
    this.health = Math.max(0, this.health - amount / this.spec.armor);
    if (this.health === 0) {
      this.stallTime = 2.5;
      this.game.events.emit('disabled', this);
    }
  }
  addNitro(n) {
    this.nitro = clamp(this.nitro + n, 0, 100);
  }

  /** Read results back from the physics step. */
  afterPhysics() {
    this.#sync();
    this.road = this.game.env.track.nearest(this.position.x, this.position.y, this.position.z, this.road.index);
  }
  #sync() {
    this.position.copy(this.body.translation());
    this.velocity.copy(this.body.linvel());
    this.rotation.copy(q.copy(this.body.rotation()));
  }
  dispose() {
    this.game.physics.removeBody(this.body);
  }
}
