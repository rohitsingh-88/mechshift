import { BoxGeometry, Color, CylinderGeometry, DirectionalLight, Fog, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SpotLight, TorusGeometry } from 'three';
import { VehicleModel } from '../vehicles/VehicleModel.js';
import { makeSpec } from '../vehicles/VehicleConfig.js';
import { Transformer } from '../transformation/Transformer.js';
import { rideHeight, stageAt } from '../transformation/TransformationSequence.js';

/** The garage bay behind the menus. Uses the same model and transformation code as the game. */
export class Showroom {
  constructor(renderer, assets) {
    this.assets = assets;
    this.scene = new Scene();
    this.scene.background = new Color(0x0b0d11);
    this.scene.fog = new Fog(0x0b0d11, 14, 40);
    this.camera = new PerspectiveCamera(34, 1, 0.1, 100);
    this.transformer = new Transformer(1.8);
    this.turn = 0.6;
    this.spinHold = 0;

    // Studio light: long softboxes, seen only in reflections
    const studio = new Scene();
    studio.background = new Color(0x0c0e12);
    const soft = (w, h, d, x, y, z, k, hex = 0xffffff) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(k) })); m.position.set(x, y, z); studio.add(m); };
    soft(3, 0.1, 14, -3, 8, 0, 5);
    soft(1.4, 0.1, 14, 4, 8, 0, 4);
    soft(0.1, 5, 9, 11, 2, -2, 1.6, 0x9fd8ff);
    soft(9, 4, 0.1, -2, 2, -11, 1.3, 0xffb27a);
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(studio, 0.02).texture;
    pmrem.dispose();

    const std = (o) => new MeshStandardMaterial(o);
    const dark = std({ color: 0x2a2e36, roughness: 0.42, metalness: 0.5 });
    const floor = new Mesh(new CylinderGeometry(40, 40, 0.2, 48), dark);
    floor.position.y = -0.3;
    const plate = new Mesh(new CylinderGeometry(4.1, 4.3, 0.2, 64), std({ color: 0x24282f, roughness: 0.32, metalness: 0.8 }));
    plate.position.y = -0.1;
    const rim = new Mesh(new TorusGeometry(4.18, 0.025, 8, 96).rotateX(Math.PI / 2), std({ color: 0, emissive: 0xff7a1f, emissiveIntensity: 1.1 }));
    plate.receiveShadow = floor.receiveShadow = true;
    this.scene.add(floor, plate, rim);
    // Back wall of the bay: ribs, a service gantry and strip lights
    const rib = std({ color: 0x20242b, roughness: 0.6, metalness: 0.6 }), strip = std({ color: 0, emissive: 0xbfe6f0, emissiveIntensity: 0.6 });
    for (let i = -5; i <= 5; i++) {
      const a = i * 0.24, r = 15, g = new Group();
      const post = new Mesh(new BoxGeometry(0.9, 9, 0.7), rib);
      post.position.y = 4.3;
      g.add(post);
      if (i % 2) { const s = new Mesh(new BoxGeometry(0.07, 5.4, 0.05), strip); s.position.set(1.7, 3.6, 0.2); g.add(s); }
      const wall = new Mesh(new BoxGeometry(3.8, 9, 0.3), dark);
      wall.position.set(1.8, 4.3, -0.5);
      g.add(wall);
      g.position.set(Math.sin(a) * r, 0, -Math.cos(a) * r);
      g.rotation.y = -a;
      this.scene.add(g);
    }
    const key = new SpotLight(0xffffff, 260, 40, 0.6, 0.7);
    key.position.set(5, 10, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0005;
    const fill = new DirectionalLight(0x9fd0ff, 1.3);
    fill.position.set(-7, 4, 3);
    this.scene.add(key, key.target, fill);
    this.table = new Group();
    this.scene.add(this.table);
  }
  show(id) {
    if (this.id === id) return;
    this.id = id;
    if (this.model) {
      this.table.remove(this.model);
      this.model.dispose();
    }
    this.model = new VehicleModel(makeSpec(id));
    this.assets.upgrade(this.model);
    this.table.add(this.model);
  }
  toggle() {
    this.transformer.request(this.transformer.target ? 'vehicle' : 'robot');
    return this.transformer.target ? 'robot' : 'vehicle';
  }
  drag(dx) {
    this.turn += dx;
    this.spinHold = 2.5;
  }
  update(dt, aspect) {
    const stages = this.transformer.step(dt);
    if (stages.length) this.onStage?.(stages);
    const p = this.transformer.progress;
    this.spinHold -= dt;
    if (this.spinHold < 0) this.turn += dt * 0.16;
    this.table.rotation.y = this.turn;
    this.model.setProgress(p);
    this.model.position.y = rideHeight(p);
    const t = stageAt('chassis', p), wide = Math.max(1, 1.5 / aspect);
    // Keep the machine clear of the menu, which sits on the left (or below on tall screens)
    const side = aspect > 1.1 ? 2.0 : 0, low = aspect > 1.1 ? 0 : 1.6;
    this.camera.position.set(-side * 0.35, 1.9 + t * 1.1, (12.2 + t * 2.4) * wide);
    this.camera.lookAt(-side, 0.95 + t * 1.35 - low, 0);
  }
}
