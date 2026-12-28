import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { DEBRIS } from '../environments/shared/loose.js';
import { SURFACES } from '../physics/TerrainPhysics.js';
import { ParticlePool } from './ParticleManager.js';
import { SkidMarks } from './SkidMarks.js';

const p = new Vector3(), d = new Vector3();
const m4 = new Matrix4(), q = new Quaternion(), size = new Vector3(), PIECES = 120;
const rnd = (a) => (Math.random() - 0.5) * 2 * a;

/** Smoke, dust, sparks, nitro flames, transformation energy, splashes and skid marks. */
export class WorldEffects {
  constructor(game, scene, amount) {
    this.game = game;
    this.amount = amount;
    this.soft = new ParticlePool(scene, Math.round(900 * amount), false);
    this.glow = new ParticlePool(scene, Math.round(700 * amount), true);
    this.skids = new SkidMarks(scene);
    this.pieces = [];
    this.scrap = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.85 }), PIECES);
    this.scrap.frustumCulled = false;
    this.scrap.castShadow = true;
    this.scrap.setColorAt(0, new Color());
    this.scrap.count = 0;
    scene.add(this.scrap);
    const { events } = game;
    this.off = [
      events.on('shattered', (e) => this.#shatter(e)),
      events.on('impact', ({ core, strength }) => this.sparks(core.position, Math.min(26, 5 + strength * 2))),
      events.on('landed', ({ core, speed }) => this.ring(core, Math.min(26, speed * 2.2))),
      events.on('transformStart', ({ core }) => this.ring(core, 10)),
      events.on('transformStage', ({ core, stage }) => this.#stage(core, stage)),
      events.on('strike', ({ core, hit }) => {
        if (!hit) return;
        p.set(Math.sin(core.stand.yaw), 0.4, Math.cos(core.stand.yaw)).multiplyScalar(2.6).add(core.position);
        this.sparks(p, 16);
      }),
      events.on('takeoff', (core) => this.ring(core, 22)),
      events.on('targetDone', (t) => this.burst(t, 0x5fe3f0, 30)),
      events.on('pylonHit', (t) => this.burst({ x: t.x, y: t.y + 2, z: t.z }, 0xff9a4a, 14)),
    ];
  }
  #count(n) {
    const k = n * this.amount;
    return Math.floor(k) + (Math.random() < k % 1 ? 1 : 0);
  }
  sparks(at, n) {
    for (let i = this.#count(n); i > 0; i--)
      this.glow.spawn(at.x + rnd(0.6), at.y + rnd(0.3), at.z + rnd(0.6), rnd(7), 2 + Math.random() * 5, rnd(7), { life: 0.3 + Math.random() * 0.4, from: 0.14, to: 0.03, hex: 0xffb35c, gravity: 16, gain: 4 });
  }
  burst(at, hex, n) {
    for (let i = this.#count(n); i > 0; i--)
      this.glow.spawn(at.x, at.y + 0.5, at.z, rnd(6), rnd(5) + 2, rnd(6), { life: 0.5 + Math.random() * 0.5, from: 0.3, to: 0.05, hex, gravity: 4, gain: 2.5 });
  }
  /** Dust pushed outwards along the ground. */
  ring(core, n) {
    const dust = this.#dust(core.surface);
    const feet = core.position.y - (core.transformer.progress > 0.5 ? 2.2 : 0.65);
    for (let i = this.#count(n); i > 0; i--) {
      const a = Math.random() * 6.28;
      this.soft.spawn(core.position.x + Math.sin(a), feet, core.position.z + Math.cos(a), Math.sin(a) * 4, 0.6 + Math.random(), Math.cos(a) * 4, { life: 0.8 + Math.random() * 0.5, from: 0.5, to: 2.4, ...dust });
    }
  }
  #dust(surface) {
    const { dust } = SURFACES[surface];
    return dust === 'water' ? { hex: 0xd8eef0, alpha: 0.5, gravity: 5 } : { hex: dust ?? 0xa9abb0, alpha: dust ? 0.34 : 0.2, gravity: -0.3 };
  }
  #stage(core, stage) {
    if (stage === 'lock' || stage === 'unlock') this.sparks(core.position, 8);
    const hex = core.spec.colors.glow;
    for (let i = this.#count(7); i > 0; i--)
      this.glow.spawn(core.position.x + rnd(1.1), core.position.y + rnd(1), core.position.z + rnd(1.1), rnd(1.5) + core.velocity.x * 0.6, 1 + Math.random() * 2, rnd(1.5) + core.velocity.z * 0.6, { life: 0.4 + Math.random() * 0.3, from: 0.2, to: 0.02, hex, gain: 3 });
  }

  /** Break something into tumbling pieces that carry on the way it was hit. */
  #shatter({ loose, core, position: at }) {
    const v = core.velocity, tone = new Color(DEBRIS[loose.kind] ?? 0x888888);
    for (let i = this.#count(loose.kind === 'cone' ? 6 : 15); i > 0; i--) {
      const s = 0.12 + Math.random() * 0.4, k = 0.35 + Math.random() * 0.75;
      this.pieces.push({
        at: new Vector3(at.x + rnd(loose.hx), at.y + rnd(loose.hy), at.z + rnd(loose.hz)), v: new Vector3(v.x * k + rnd(4), 2 + Math.random() * 6, v.z * k + rnd(4)), spin: new Vector3(rnd(9), rnd(9), rnd(9)),
        q: new Quaternion().random(), size: new Vector3(s, s * (0.15 + Math.random() * 0.4), s * (0.5 + Math.random())), life: 4 + Math.random() * 2, floor: this.game.env.track.py[core.road.index], color: tone.clone().multiplyScalar(0.7 + Math.random() * 0.5),
      });
    }
    this.pieces.splice(0, Math.max(0, this.pieces.length - PIECES));
    for (let i = this.#count(10); i > 0; i--) this.soft.spawn(at.x + rnd(0.7), at.y + rnd(0.4), at.z + rnd(0.7), v.x * 0.3 + rnd(2), 1 + Math.random() * 2, v.z * 0.3 + rnd(2), { life: 0.7 + Math.random() * 0.7, from: 0.5, to: 2.6, hex: 0x9a948c, alpha: 0.35 });
    if (loose.kind !== 'cone') this.sparks(at, 8);
  }
  #tumble(dt) {
    this.pieces = this.pieces.filter((p) => (p.life -= dt) > 0);
    this.pieces.forEach((p, i) => {
      p.v.y -= 14 * dt;
      p.at.addScaledVector(p.v, dt);
      const rest = p.floor + p.size.y / 2;
      if (p.at.y < rest && p.at.y > rest - 1.5) { p.at.y = rest; p.v.set(p.v.x * 0.55, Math.abs(p.v.y) > 1.5 ? -p.v.y * 0.35 : 0, p.v.z * 0.55); p.spin.multiplyScalar(0.5); }
      const w = p.spin.length();
      if (w > 0.1) p.q.premultiply(q.setFromAxisAngle(d.copy(p.spin).divideScalar(w), w * dt));
      this.scrap.setMatrixAt(i, m4.compose(p.at, p.q, size.copy(p.size).multiplyScalar(Math.min(1, p.life))));
      this.scrap.setColorAt(i, p.color);
    });
    this.scrap.count = this.pieces.length;
    this.scrap.instanceMatrix.needsUpdate = this.scrap.instanceColor.needsUpdate = true;
  }

  /** Continuous emitters, called once per frame. `cores` may be stand-ins from a replay. */
  update(dt, height, cores = null) {
    this.#tumble(dt);
    const rate = Math.min(dt * 60, 2);
    for (const core of cores ?? this.game.cores) {
      const v = core.velocity;
      if (core.mode === 'vehicle' && !core.transformer.active) {
        for (const w of core.vehicle.wheels) {
          const s = SURFACES[w.surface], sliding = w.contact && w.slip > 0.12 && core.speed > 4;
          if (!cores) this.skids.add(w, sliding && !s.dust);
          if (!w.contact) continue;
          const loose = s.dust && core.speed > 5 && !w.front;
          if (sliding || loose) {
            const n = sliding && !s.dust ? w.slip * 0.8 : Math.min(core.speed / 34, 1) * 0.7 + w.slip * 0.4;
            for (let i = this.#count(n * rate); i > 0; i--)
              this.soft.spawn(w.hit.x + rnd(0.15), w.hit.y + 0.12, w.hit.z + rnd(0.15), v.x * 0.25 + rnd(0.8), s.dust === 'water' ? 3 + Math.random() * 3 : 0.5 + Math.random(), v.z * 0.25 + rnd(0.8), { life: 0.6 + Math.random() * 0.7, from: 0.35, to: s.dust === 'water' ? 0.8 : 2.3, ...this.#dust(w.surface) });
          }
        }
        if (core.nitroActive || core.boostTime > 0) {
          for (const k of [0.34, -0.34]) for (let i = this.#count(1.6 * rate); i > 0; i--) {
            p.set(k, -0.12, -2.4).applyQuaternion(core.rotation).add(core.position);
            d.set(rnd(0.5), rnd(0.4), -9).applyQuaternion(core.rotation).add(v);
            this.glow.spawn(p.x, p.y, p.z, d.x, d.y, d.z, { life: 0.12 + Math.random() * 0.12, from: 0.5, to: 0.08, hex: Math.random() < 0.6 ? core.spec.colors.glow : 0xffffff, gain: 2.2, alpha: 0.8 });
          }
        }
      }
      if (core.mode === 'flight') {
        for (const k of [0.5, -0.5]) for (let i = this.#count(1.2 * rate); i > 0; i--) {
          p.set(k, -2.1, -0.2).applyQuaternion(core.rotation).add(core.position);
          this.glow.spawn(p.x, p.y, p.z, v.x * 0.5 + rnd(0.6), v.y - 9, v.z * 0.5 + rnd(0.6), { life: 0.16 + Math.random() * 0.12, from: 0.55, to: 0.08, hex: core.spec.colors.glow, gain: 2, alpha: 0.8 });
        }
      }
      if (core.health < 40 && Math.random() < 0.3 * rate)
        this.soft.spawn(core.position.x + rnd(0.4), core.position.y + 0.5, core.position.z + rnd(0.4), v.x * 0.5, 1.6, v.z * 0.5, { life: 1.3, from: 0.4, to: 2.2, hex: 0x26262a, alpha: 0.5, gravity: -0.6 });
    }
    this.soft.update(dt, height);
    this.glow.update(dt, height);
  }
  dispose() {
    this.off.forEach((f) => f());
    this.soft.dispose();
    this.glow.dispose();
    this.skids.dispose();
    this.scrap.geometry.dispose();
    this.scrap.material.dispose();
    this.scrap.dispose();
  }
}
