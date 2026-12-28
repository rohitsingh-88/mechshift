const KEY = 'mechshift.save.v1';
const DEFAULTS = {
  credits: 500, character: 'axiom', owned: ['axiom', 'vortex'], upgrades: {}, best: {},
  settings: {
    quality: 'medium', scale: 1, autoScale: true, shadows: 'medium', motionBlur: true, overlay: false, camera: 'chase',
    volume: { master: 0.7, engine: 0.7, effects: 0.8, ambience: 0.6, music: 0.4, ui: 0.6 },
  },
};

/** Progress and settings in localStorage. Works in memory when storage is unavailable. */
export class SaveManager {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.data = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
      if (saved) {
        const { settings } = this.data;
        Object.assign(this.data, saved);
        this.data.settings = { ...settings, ...saved.settings, volume: { ...settings.volume, ...saved.settings?.volume } };
      }
    } catch (e) {
      console.warn('Save data was unreadable, starting fresh', e);
    }
  }
  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch (e) {
      console.warn('Could not save progress', e);
    }
  }
  /** Records a lap or race time; returns true for a new best. */
  recordBest(key, time) {
    if (this.data.best[key] <= time) return false;
    this.data.best[key] = time;
    this.save();
    return true;
  }
}
