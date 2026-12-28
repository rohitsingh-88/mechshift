import { PerspectiveCamera, PMREMGenerator, Vector3 } from 'three';

const DOWN = new Vector3(0, -1, 0), here = new Vector3();

/**
 * Pictures of the surroundings taken along the road, so paint and glass mirror the street they are on.
 * One is taken per frame once the world has been drawn, when every material is ready to use.
 */
export class Probes {
  constructor(gl, kit, track, count) {
    Object.assign(this, { gl, kit, wait: 3, list: [] });
    this.spots = Array.from({ length: count }, (_, i) => { const at = track.pointAt(((i + 0.5) / count) * track.length, 0, new Vector3()); at.y += 2.2; return at; });
    this.generator = new PMREMGenerator(gl);
    this.eye = new PerspectiveCamera(90);
  }
  take() {
    if (!this.spots.length || --this.wait > 0) return;
    const { gl, kit, eye } = this, at = this.spots.shift(), { shadowMap } = gl;
    // Looking straight down makes every field of objects show what stands on all sides
    eye.position.copy(at);
    eye.lookAt(here.copy(at).add(DOWN));
    eye.updateMatrixWorld();
    kit.follow(at);
    kit.update(0, 0, eye);
    shadowMap.autoUpdate = false; // one shadow picture per spot, not one per side
    shadowMap.needsUpdate = true;
    this.list.push({ at, target: this.generator.fromScene(kit.scene, 0, 0.5, 900, { size: 128, position: at }) });
    shadowMap.autoUpdate = true;
    if (!this.spots.length) this.generator.dispose();
  }
  /** Give a machine the picture taken nearest to it. */
  light(model) {
    let best = null, bd = Infinity;
    for (const o of this.list) { const d = o.at.distanceToSquared(model.position); if (d < bd) { bd = d; best = o; } }
    if (!best || model.probe === best) return;
    model.probe = best;
    for (const k of ['paint', 'accent', 'glass', 'steel']) model.materials[k].envMap = best.target.texture;
  }
  dispose() {
    for (const o of this.list) o.target.dispose();
    if (this.spots.length) this.generator.dispose();
  }
}
