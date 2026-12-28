import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from 'three';

const MAX = 1400;

/** Ribbon of dark quads laid down where tyres slide; the oldest marks are overwritten. */
export class SkidMarks {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 12);
    this.next = 0;
    const index = new Uint16Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => i * 4 + k), i * 6);
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(this.geometry, new MeshBasicMaterial({ color: 0x08080a, transparent: true, opacity: 0.42, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.last = new Map(); // wheel -> { x, y, z }
  }
  add(wheel, on) {
    const h = wheel.hit, prev = this.last.get(wheel);
    if (!on) return void this.last.delete(wheel);
    if (!prev) return void this.last.set(wheel, { x: h.x, y: h.y, z: h.z });
    const dx = h.x - prev.x, dz = h.z - prev.z, l = Math.hypot(dx, dz);
    if (l < 0.35) return;
    if (l < 4) {
      const nx = (-dz / l) * 0.13, nz = (dx / l) * 0.13;
      this.pos.set([prev.x + nx, prev.y + 0.02, prev.z + nz, prev.x - nx, prev.y + 0.02, prev.z - nz, h.x + nx, h.y + 0.02, h.z + nz, h.x - nx, h.y + 0.02, h.z - nz], this.next * 12);
      this.next = (this.next + 1) % MAX;
      this.geometry.attributes.position.needsUpdate = true;
    }
    Object.assign(prev, { x: h.x, y: h.y, z: h.z });
  }
  dispose() {
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}
