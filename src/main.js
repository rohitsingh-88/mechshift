import '@fontsource/saira-condensed/500.css';
import '@fontsource/saira-condensed/700.css';
import '@fontsource/saira/400.css';
import '@fontsource/saira/600.css';
import './ui/style.css';
import { Game } from './Game.js';
import { AssetManager } from './core/AssetManager.js';
import { Engine } from './core/Engine.js';
import { InputManager } from './core/InputManager.js';
import { PerformanceMonitor } from './core/PerformanceMonitor.js';
import { Renderer } from './core/Renderer.js';
import { View } from './core/View.js';
import { AudioManager } from './audio/AudioManager.js';
import { MainMenu } from './ui/MainMenu.js';
import { GameHUD } from './ui/GameHUD.js';
import { GarageUI } from './ui/GarageUI.js';
import { AIConsole } from './ui/AIConsole.js';
import { SettingsUI } from './ui/SettingsUI.js';
import { Overlays } from './ui/Overlays.js';
import { h } from './ui/dom.js';

/** Wires the simulation, view, audio and interface together. */
class App {
  async start() {
    await document.fonts.load('700 40px "Saira Condensed"'); // signs are painted with it
    const game = (this.game = await Game.create({ seed: (Math.random() * 1e9) | 0 }));
    this.renderer = new Renderer(document.getElementById('stage'));
    this.renderer.configure(game.save.data.settings);
    this.assets = new AssetManager();
    this.view = new View(game, this.renderer, this.assets);
    this.view.camera.mode = game.save.data.settings.camera;
    this.audio = new AudioManager(game);
    this.view.showroom.onStage = (stages) => stages.forEach((s) => this.audio.stage(s, 0.7));
    this.perf = new PerformanceMonitor(game, this.renderer, this.assets);
    this.perf.visible = game.save.data.settings.overlay;
    game.performanceStats = () => this.perf.stats();
    const report = (text) => { game.errors.push(String(text).slice(0, 300)); game.errors.splice(0, game.errors.length - 20); };
    addEventListener('error', (e) => report(e.message));
    addEventListener('unhandledrejection', (e) => report(e.reason?.message ?? e.reason));
    this.renderer.gl.debug.onShaderError = (gl, program) => { report(`shader: ${gl.getProgramInfoLog(program)}`); console.error('A material failed to compile', gl.getProgramInfoLog(program)); };
    this.input = new InputManager(this.renderer.canvas, {
      camera: this.view.camera, onAction: (a) => this.#action(a),
      isPlaying: () => game.phase !== 'menu' && !game.paused && game.race.state !== 'finished',
    });
    game.readInput = (input, core) => this.input.read(input, core);

    this.settings = new SettingsUI(this);
    this.console = new AIConsole(this);
    this.menu = new MainMenu(this);
    this.garage = new GarageUI(this);
    this.hud = new GameHUD(this);
    this.overlays = new Overlays(this);
    this.toastEl = h('div.toast', { role: 'status' });
    this.loading = h('div.loading', { hidden: true }, h('p', 'Building the world'));
    document.getElementById('ui').append(this.hud.el, this.menu.el, this.garage.el, this.overlays.pause, this.overlays.results, this.console.el, this.loading, this.toastEl);
    document.addEventListener('pointerover', (e) => { if (e.target.closest?.('button') && !e.target.closest('button').contains(e.relatedTarget)) this.audio.ui(); });
    game.events.on('phase', (p) => {
      this.garage.el.hidden = true;
      if (p === 'menu') this.menu.show();
      else this.menu.hide();
    });
    game.events.on('paused', (on) => { if (game.phase !== 'menu') this.overlays.setPaused(on); });
    game.events.on('directorEvent', () => this.toast(game.director.log[0].text));
    this.#dragShowroom();
    this.menu.show();

    new Engine(game, this.view, (dt) => {
      this.perf.frame(dt);
      if (game.phase !== 'menu' && !game.paused && !game.manual) this.renderer.adapt(dt);
      this.hud.update();
      this.console.update(dt);
      this.audio.update(dt);
    }).start();
    document.getElementById('boot').remove();

    // The outside-control door exists only in development builds.
    if (import.meta.env.DEV) {
      window.mechshift = { execute: (c) => game.bridge.execute(c), say: (t) => game.bridge.say(t), game, app: this };
      (await import('./ai/AgentLink.js')).connectAgentLink(game);
    }
  }

  /** Run something that may load a world, with the loading screen up while it does. */
  async play(action) {
    const { game } = this, before = game.env;
    this.loading.hidden = false;
    this.view.preparing = true;
    await new Promise((r) => setTimeout(r, 40)); // let the loading screen paint
    try {
      const result = await action();
      if (game.env !== before) await this.view.prepare();
      return result;
    } catch (e) {
      console.error(e);
      this.toast('That did not start. Details are in the browser console.');
      return { ok: false, error: e.message };
    } finally {
      this.view.preparing = false;
      this.loading.hidden = true;
      if (game.env !== before) this.renderer.canvas.focus?.();
      if (this.console.el.hidden) document.activeElement?.blur();
    }
  }
  setPaused(on) {
    this.game.setPaused(on);
  }
  toMenu() {
    this.overlays.hideResults();
    this.overlays.setPaused(false);
    this.console.toggle(false);
    this.game.toMenu();
  }
  openGarage() {
    this.menu.hide();
    this.garage.open();
  }
  closeGarage() {
    this.garage.close();
    this.menu.show();
  }
  applySettings(graphics) {
    const { settings } = this.game.save.data;
    this.perf.visible = settings.overlay;
    if (!graphics) return;
    this.renderer.configure(settings);
    this.view.rebuild();
  }
  toast(text) {
    this.toastEl.textContent = text;
    this.toastEl.className = 'toast show';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { this.toastEl.className = 'toast'; }, 2600);
  }

  #action(name) {
    const { game } = this;
    if (name === 'pause') {
      if (!this.console.el.hidden) return this.console.toggle(false);
      if (game.phase === 'menu') return this.garage.el.hidden ? this.menu.back() : this.closeGarage();
      if (game.race.state === 'finished') return;
      this.input.releasePointer();
      return this.setPaused(!game.paused);
    }
    if (name === 'console') return this.console.toggle();
    if (game.phase === 'menu' || game.paused || !game.player) return;
    const { player } = game, shift = (mode) => { const why = player.requestMode(mode); if (why) this.toast(why[0].toUpperCase() + why.slice(1)); };
    if (name === 'transform') shift(player.mode === 'vehicle' ? 'robot' : 'vehicle');
    else if (name === 'flight') shift(player.mode === 'flight' ? 'robot' : 'flight');
    else if (name === 'reset') game.resetCore(player);
    else if (name === 'perf') this.perf.visible = !this.perf.visible;
    else if (name === 'camera') {
      game.save.data.settings.camera = this.view.camera.cycle();
      game.save.save();
    }
  }
  #dragShowroom() {
    let last = null;
    const { canvas } = this.renderer;
    canvas.addEventListener('pointerdown', (e) => { if (this.game.phase === 'menu') last = e.clientX; });
    addEventListener('pointermove', (e) => { if (last !== null) { this.view.showroom.drag((e.clientX - last) * 0.008); last = e.clientX; } });
    addEventListener('pointerup', () => { last = null; });
  }
}

new App().start().catch((e) => {
  console.error(e);
  const boot = document.getElementById('boot');
  if (boot) boot.lastElementChild.textContent = 'The game could not start. This browser needs WebGL 2 and WebAssembly.';
});
