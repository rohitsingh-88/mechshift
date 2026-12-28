import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial } from 'three';

const color = new Color();

/** A fixed pool of soft round particles in one draw call. The oldest is reused when full. */
export class ParticlePool {
  constructor(scene, max, additive) {
    this.max = max;
    this.next = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.data = new Float32Array(max * 6); // age, life, size0, size1, gravity, alpha
    const g = (this.geometry = new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('tint', new BufferAttribute(this.col, 4));
    g.setAttribute('size', new BufferAttribute(this.size, 1));
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending,
      uniforms: { h: { value: 500 } },
      vertexShader: 'attribute vec4 tint; attribute float size; varying vec4 c; uniform float h; void main(){ c = tint; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(size * h / max(-p.z, 0.5), 240.0); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec4 c; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = c.a * smoothstep(1.0, 0.1, d); if (a < 0.004) discard; gl_FragColor = vec4(c.rgb, a); }',
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, { life, from, to, hex, alpha = 1, gravity = 0, gain = 1 }) {
    const i = this.next;
    this.next = (i + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    color.set(hex);
    this.col.set([color.r * gain, color.g * gain, color.b * gain, alpha], i * 4);
    this.data.set([0, life, from, to, gravity, alpha], i * 6);
  }
  update(dt, height) {
    const { data: d, pos, vel, col, size } = this;
    this.points.material.uniforms.h.value = height;
    for (let i = 0; i < this.max; i++) {
      const k = i * 6;
      if (d[k + 1] === 0) continue;
      d[k] += dt;
      const t = d[k] / d[k + 1];
      if (t >= 1) {
        d[k + 1] = size[i] = col[i * 4 + 3] = 0;
        continue;
      }
      vel[i * 3 + 1] -= d[k + 4] * dt;
      for (let a = 0; a < 3; a++) pos[i * 3 + a] += vel[i * 3 + a] * dt;
      size[i] = d[k + 2] + (d[k + 3] - d[k + 2]) * t;
      col[i * 4 + 3] = d[k + 5] * (1 - t) * Math.min(1, t * 12);
    }
    for (const a of ['position', 'tint', 'size']) this.geometry.attributes[a].needsUpdate = true;
  }
  dispose() {
    this.geometry.dispose();
    this.points.material.dispose();
  }
}
