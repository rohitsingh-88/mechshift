/** Rolling frame statistics and the optional on-screen readout. */
export class PerformanceMonitor {
  constructor(game, renderer, assets) {
    Object.assign(this, { game, renderer, assets });
    this.times = new Float32Array(90);
    this.n = 0;
    this.el = document.createElement('pre');
    this.el.className = 'perf';
    this.el.hidden = true;
    document.body.append(this.el);
    this.clock = 0;
  }
  get visible() {
    return !this.el.hidden;
  }
  set visible(on) {
    this.el.hidden = !on;
  }
  stats() {
    const count = Math.min(this.n, this.times.length);
    const list = [...this.times.slice(0, count)].sort((a, b) => a - b), { info } = this.renderer.gl;
    const mean = list.reduce((a, b) => a + b, 0) / (count || 1);
    return {
      fps: Math.round(1000 / (mean || 16)), frameMs: +mean.toFixed(1), worstMs: +(list[Math.floor(count * 0.98)] ?? 0).toFixed(1),
      drawCalls: info.render.calls, triangles: info.render.triangles, bodies: this.game.physics?.bodyCount ?? 0,
      geometries: info.memory.geometries, textures: info.memory.textures, models: this.assets.loaded,
    };
  }
  frame(dt) {
    this.times[this.n++ % this.times.length] = dt * 1000;
    this.clock += dt;
    if (this.el.hidden || this.clock < 0.25) return;
    this.clock = 0;
    const s = this.stats();
    this.el.textContent = `FPS        ${s.fps}\nFrame      ${s.frameMs} ms  (slow ${s.worstMs})\nDraw calls ${s.drawCalls}\nTriangles  ${(s.triangles / 1000).toFixed(0)}k\nBodies     ${s.bodies}\nGeometry   ${s.geometries}   Textures ${s.textures}`;
  }
}
