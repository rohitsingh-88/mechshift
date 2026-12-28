import { Quaternion, SpotLight, Vector3 } from 'three';
import { WorldKit } from '../environments/WorldKit.js';
import { VehicleModel } from '../vehicles/VehicleModel.js';
import { ModelAnimator } from '../vehicles/ModelAnimator.js';
import { WorldEffects } from '../effects/WorldEffects.js';
import { CameraManager } from '../camera/CameraManager.js';
import { Markers } from './Markers.js';
import { SHADOW_SIZE } from './Renderer.js';
import { Probes } from './Probes.js';
import { Replay } from './Replay.js';
import { Showroom } from './Showroom.js';

const pos = new Vector3(), rot = new Quaternion();

/** Everything drawn. Follows the simulation through its events and never changes it. */
export class View {
  constructor(game, renderer, assets) {
    this.game = game;
    this.renderer = renderer;
    this.assets = assets;
    this.camera = new CameraManager(game);
    this.showroom = new Showroom(renderer.gl, assets);
    this.showroom.show(game.save.data.character);
    this.actors = new Map(); // core -> { model, animator }
    this.time = 0;
    this.replay = new Replay(game);
    const { events } = game;
    events.on('raceCountdown', () => this.replay.clear());
    events.on('envUnloading', () => this.replay.clear());
    events.on('envUnloading', () => this.#dropWorld());
    events.on('envLoaded', () => this.#buildWorld());
    events.on('coreAdded', (core) => this.#addCore(core));
    events.on('coreRemoved', (core) => this.#removeCore(core));
    events.on('cratesChanged', () => this.kit.rebuildCrates());
    const snap = (core) => { if (core === game.player) this.camera.snap = true; };
    events.on('reset', snap);
    events.on('raceCountdown', () => snap(game.player));
    events.on('impact', ({ core, strength }) => core.isPlayer && this.camera.bump(strength * 0.05));
    events.on('landed', ({ core, speed }) => core.isPlayer && this.camera.bump(speed * 0.03));
    events.on('transformStage', ({ core, stage }) => core.isPlayer && stage === 'lock' && this.camera.bump(0.25));
  }

  #buildWorld() {
    const { settings } = this.game.save.data, { gl, quality } = this.renderer;
    this.kit = new WorldKit(this.game.env, gl, quality, SHADOW_SIZE[settings.shadows]);
    this.effects = new WorldEffects(this.game, this.kit.scene, quality.particles);
    this.markers = new Markers(this.game, this.kit.scene);
    gl.toneMappingExposure = this.game.env.look.exposure;
    if (this.game.env.look.headlights) {
      this.headlight = new SpotLight(0xe8f2ff, 150, 75, 0.5, 0.6, 1.5);
      this.kit.scene.add(this.headlight, this.headlight.target);
    }
    const { env } = this.game;
    this.probes = env.look.probes && quality.screen ? new Probes(gl, this.kit, env.track, env.look.probes) : null;
  }
  /** Behind the loading screen: get the new world ready to draw. */
  async prepare() {
    if (this.kit) await this.renderer.compile(this.kit.scene, this.camera.camera);
  }
  #dropWorld() {
    if (!this.kit) return;
    this.effects.dispose();
    this.markers.dispose();
    this.probes?.dispose();
    this.kit.dispose();
    this.kit = this.effects = this.markers = this.headlight = null;
  }
  /** Apply new graphics settings to the loaded world. */
  rebuild() {
    if (!this.kit) return;
    const cores = [...this.actors.keys()];
    cores.forEach((c) => this.#removeCore(c));
    const { current } = this.game.missions;
    this.#dropWorld();
    this.#buildWorld();
    cores.forEach((c) => this.#addCore(c));
    if (current) this.game.events.emit('missionStart', current);
  }
  #addCore(core) {
    const model = new VehicleModel(core.spec);
    this.assets.upgrade(model);
    this.kit.scene.add(model);
    this.actors.set(core, { model, animator: new ModelAnimator(model, core) });
    if (core.isPlayer) this.camera.snap = true;
  }
  #removeCore(core) {
    const a = this.actors.get(core);
    if (!a) return;
    a.model.removeFromParent();
    a.model.dispose();
    this.actors.delete(core);
  }

  /** @param alpha how far this frame sits between the last two physics steps */
  render(dt, alpha) {
    this.time += dt;
    const { game, renderer } = this;
    if (game.phase === 'menu' || !this.kit) {
      this.showroom.update(dt, innerWidth / innerHeight);
      renderer.gl.toneMappingExposure = 1;
      return renderer.render(this.showroom.scene, this.showroom.camera);
    }
    renderer.gl.toneMappingExposure = game.env.look.exposure;
    const moving = game.paused ? 0 : dt, cut = this.camera.snap;
    if (game.race.state === 'finished' && this.replay.ready) return this.#playBack(dt);
    if (moving && game.race.state === 'running') this.replay.record(dt);
    for (const [core, { model, animator }] of this.actors) {
      pos.lerpVectors(core.prevPosition, core.position, alpha);
      rot.slerpQuaternions(core.prevRotation, core.rotation, alpha);
      model.position.copy(pos);
      model.quaternion.copy(rot);
      this.probes?.light(model);
      if (moving) animator.update(moving, this.time);
      if (moving && core.isPlayer) this.kit.disturb?.(pos, core.speed, moving);
      if (!core.isPlayer) continue;
      if (game.race.state === 'finished') this.camera.orbit(dt, pos, this.time);
      else if (moving || this.camera.snap) this.camera.update(dt, core, pos, rot, this.time);
      model.visible = !(this.camera.mode === 'cockpit' && !core.transformer.active && game.race.state !== 'finished');
      if (this.headlight) {
        this.headlight.position.set(0, 0.6, 2.2).applyQuaternion(rot).add(pos);
        this.headlight.target.position.set(0, -2.4, 24).applyQuaternion(rot).add(pos);
      }
      this.kit.follow(pos);
    }
    const cam = this.camera.camera;
    this.probes?.take();
    if (moving) {
      this.kit.update(moving, this.time, cam);
      this.effects.update(moving, renderer.canvas.height / (2 * Math.tan((cam.fov * Math.PI) / 360)));
    }
    this.markers.update(dt, this.time);
    renderer.render(this.kit.scene, cam, { near0: this.camera.mode === 'cockpit' ? 2.5 : this.camera.distance + 3.2, dt: moving, cut });
  }
  /** The end of the race again, from beside the road, behind the results. */
  #playBack(dt) {
    const { game, renderer } = this, ghosts = this.replay.step(dt), cam = this.camera.camera;
    for (const [core, { model, animator }] of this.actors) {
      const ghost = ghosts.get(core);
      model.visible = !!ghost;
      if (!ghost) continue;
      model.position.copy(ghost.position);
      model.quaternion.copy(ghost.rotation);
      animator.core = ghost;
      animator.update(dt, this.time);
      animator.core = core;
    }
    const me = ghosts.get(game.player), cut = this.replay.film(cam, me, dt);
    this.kit.follow(me.position);
    this.kit.update(dt, this.time, cam);
    this.effects.update(dt, renderer.canvas.height / (2 * Math.tan((cam.fov * Math.PI) / 360)), [...ghosts.values()]);
    this.markers.update(dt, this.time);
    this.camera.snap = true;
    renderer.render(this.kit.scene, cam, { near0: 1e6, dt, cut });
  }
}
