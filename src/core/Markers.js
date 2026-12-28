import { AdditiveBlending, BoxGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, TorusGeometry } from 'three';

const CYAN = 0x3fd3e6, ORANGE = 0xff7a1f;
const solid = (hex, k = 1.4) => new MeshStandardMaterial({ color: 0x08090b, emissive: hex, emissiveIntensity: k });
const haze = (hex, opacity) => new MeshBasicMaterial({ color: hex, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
const beam = (hex, r, h) => new Mesh(new CylinderGeometry(r, r, h, 20, 1, true).translate(0, h / 2, 0), haze(hex, 0.13));

/** In-world guidance: race gates, mission targets and the waypoint. */
export class Markers {
  constructor(game, scene) {
    this.game = game;
    this.root = new Group();
    scene.add(this.root);
    const { half } = game.env.track;
    this.gates = [CYAN, CYAN].map((_, i) => this.#gate(half, i));
    this.targets = new Group();
    this.waypoint = beam(ORANGE, 2.2, 90);
    this.waypoint.visible = false;
    this.root.add(...this.gates, this.targets, this.waypoint);
    this.off = [
      game.events.on('missionStart', (m) => this.#mission(m)),
      game.events.on('missionCleared', () => this.#clear()),
      game.events.on('targetDone', (t) => { const o = this.targets.children.find((c) => c.userData.id === t.id); if (o) o.visible = false; }),
    ];
  }
  #gate(half, i) {
    const g = new Group(), post = new BoxGeometry(0.3, 4.6, 0.3).translate(0, 2.3, 0), mat = solid(CYAN, i ? 0.6 : 1.4);
    for (const k of [1, -1]) {
      const m = new Mesh(post, mat);
      m.position.x = k * (half + 0.2);
      g.add(m);
    }
    const veil = new Mesh(new BoxGeometry(half * 2, 1, 0.02).translate(0, 4.2, 0), haze(CYAN, i ? 0.05 : 0.16));
    g.add(veil);
    g.userData = { mat, veil: veil.material };
    g.visible = false;
    return g;
  }
  #mission(m) {
    this.#clear();
    for (const t of m.targets) {
      const g = new Group();
      g.userData = { id: t.id, kind: t.kind };
      if (t.kind === 'core') g.add(new Mesh(new IcosahedronGeometry(0.62, 0), solid(CYAN)), new Mesh(new TorusGeometry(1.05, 0.05, 6, 28), solid(ORANGE)), beam(CYAN, 0.5, 26));
      else if (t.kind === 'pylon') g.add(new Mesh(new CylinderGeometry(0.35, 0.8, 4.4, 6).translate(0, 2.2, 0), new MeshStandardMaterial({ color: 0x343a44, metalness: 0.8, roughness: 0.4 })), new Mesh(new IcosahedronGeometry(0.6, 1).translate(0, 4.8, 0), solid(ORANGE)), beam(ORANGE, 0.7, 40));
      else if (t.kind === 'ring') g.add(new Mesh(new TorusGeometry(t.radius, 0.3, 8, 48), solid(CYAN)));
      else g.add(new Mesh(new TorusGeometry(t.radius, 0.15, 6, 48).rotateX(Math.PI / 2).translate(0, 0.4, 0), solid(ORANGE)), beam(ORANGE, t.radius, 34));
      g.position.set(t.x, t.y, t.z);
      this.targets.add(g);
    }
  }
  #clear() {
    this.targets.children.forEach((g) => g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }));
    this.targets.clear();
  }

  update(dt, time) {
    const { race, player, waypoint, missions } = this.game;
    const r = race.racerOf(player);
    this.gates.forEach((g, i) => {
      const n = r && !r.finished ? r.passed + i : Infinity;
      g.visible = n < race.totalGates;
      if (!g.visible) return;
      const gate = race.gates[n % race.perLap];
      g.position.set(gate.x, gate.y, gate.z);
      g.rotation.y = Math.atan2(gate.tx, gate.tz);
      const hex = gate.mode === 'robot' ? ORANGE : CYAN;
      g.userData.mat.emissive.set(hex);
      g.userData.veil.color.set(hex);
    });
    const focus = missions.focus;
    for (const g of this.targets.children) {
      if (g.userData.kind === 'core') { g.children[0].rotation.y = time * 2; g.children[1].rotation.set(time * 1.4, time, 0); }
      if (g.userData.kind === 'ring') {
        g.lookAt(player.position);
        g.children[0].material.emissiveIntensity = focus?.id === g.userData.id ? 1.6 : 0.4;
      }
    }
    this.waypoint.visible = !!waypoint;
    if (waypoint) this.waypoint.position.set(waypoint.x, this.game.env.groundAt(waypoint.x, waypoint.z) - 2, waypoint.z);
  }
  dispose() {
    this.off.forEach((f) => f());
    this.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }
}
