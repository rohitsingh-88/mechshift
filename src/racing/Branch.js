import { CatmullRomCurve3, Vector3 } from 'three';

/**
 * A second way round part of a lap: a shortcut or side trail that leaves the road at `from` and joins
 * it again at `to` (metres along the main road). Progress on it is read as the matching distance on
 * the main road, so race gates, positions and resets work the same on either route.
 */
export class Branch {
  constructor(track, { from, to, half = 4.5, surface = 'dirt', name, via }) {
    Object.assign(this, { track, from: track.wrap(from), span: track.wrap(to - from), half, surface, name });
    const points = [track.pointAt(from - 6), track.pointAt(from + 6), ...via, track.pointAt(to - 6), track.pointAt(to + 6)];
    this.points = new CatmullRomCurve3(points, false, 'centripetal').getSpacedPoints(Math.max(8, Math.round(this.span / 3)));
    this.length = this.points.reduce((sum, p, i) => (i ? sum + p.distanceTo(this.points[i - 1]) : 0), 0);
    this.step = this.length / (this.points.length - 1);
  }
  /** @returns {{ d: number, dist: number, y: number }} distance along, distance away and height */
  nearest(x, z) {
    let best = 0, bd = Infinity;
    this.points.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    return { d: best * this.step, dist: Math.sqrt(bd), y: this.points[best].y };
  }
  pointAt(d, out = new Vector3()) {
    const u = Math.min(Math.max(d / this.step, 0), this.points.length - 1.001), i = Math.floor(u);
    return out.lerpVectors(this.points[i], this.points[i + 1], u - i);
  }
  /** Distance along the main road that matches a distance along this branch. */
  mainAt(d) {
    return this.track.wrap(this.from + (d / this.length) * this.span);
  }
  /** Is this main-road distance beside the branch? */
  covers(s) {
    return this.track.wrap(s - this.from) < this.span;
  }
}
