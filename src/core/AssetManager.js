import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = 'assets/models/';

/**
 * Optional modelled parts. The game is complete without any files; entries in
 * public/assets/models/manifest.json ({ "axiom": "axiom.glb" }) upgrade a character.
 */
export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.cache = new Map();
    this.loaded = 0;
    this.manifest = fetch(`${BASE}manifest.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  }
  async upgrade(model) {
    const { id } = model.spec;
    const file = (await this.manifest)[id];
    if (!file) return;
    try {
      if (!this.cache.has(file)) this.cache.set(file, this.loader.loadAsync(BASE + file));
      const gltf = await this.cache.get(file);
      this.loaded = this.cache.size;
      model.replaceParts(gltf.scene.clone(true));
    } catch (e) {
      console.warn(`Model ${file} could not be loaded; keeping the built-in one`, e);
    }
  }
}
