import { STAGES } from './TransformationSequence.js';

/** Simulation-side transformation state: 0 is vehicle, 1 is robot. */
export class Transformer {
  constructor(duration = 1.35) {
    this.duration = duration;
    this.progress = 0;
    this.target = 0;
  }
  get active() {
    return this.progress !== this.target;
  }
  request(mode) {
    this.target = mode === 'vehicle' ? 0 : 1;
  }
  snap(mode) {
    this.request(mode);
    this.progress = this.target;
  }
  /** Advances and returns the names of stages that started moving during this step. */
  step(dt) {
    const before = this.progress, dir = Math.sign(this.target - before);
    if (!dir) return [];
    let next = before + (dir * dt) / this.duration;
    if ((this.target - next) * dir <= 0) next = this.target;
    this.progress = next;
    return Object.keys(STAGES).filter((k) => {
      const edge = STAGES[k][dir > 0 ? 0 : 1];
      return dir > 0 ? before <= edge && next > edge : before >= edge && next < edge;
    });
  }
}
