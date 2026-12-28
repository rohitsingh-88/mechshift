import { emptyInput } from '../vehicles/Shiftcore.js';

/** Fixed bindings, also shown on the settings screen. */
export const CONTROLS = [
  ['W / S', 'Accelerate, brake and reverse; walk'], ['A / D', 'Steer'], ['Space', 'Handbrake; jump; climb in flight'],
  ['Shift', 'Nitro; sprint'], ['T', 'Transform vehicle and robot'], ['F', 'Take off and land (robot)'],
  ['C', 'Descend in flight; walk slowly'], ['J or left click', 'Strike (robot)'], ['Q', 'Dodge (robot)'],
  ['Mouse', 'Look around (click the game first)'], ['V', 'Change camera'], ['B', 'Look back'], ['R', 'Return to the road'],
  ['Tab', 'AI Director console'], ['P', 'Performance readout'], ['Esc', 'Pause'],
];

/** Keyboard, mouse and gamepad. Actions go out as calls, held controls are polled each step. */
export class InputManager {
  constructor(canvas, { camera, onAction, isPlaying }) {
    this.keys = new Set();
    this.camera = camera;
    this.click = false;
    this.pad = {};
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const actions = { KeyT: 'transform', KeyF: 'flight', KeyV: 'camera', KeyR: 'reset', Escape: 'pause', Tab: 'console', KeyP: 'perf' };
    this.onAction = onAction;
    addEventListener('keydown', (e) => {
      if (typing(e)) {
        if (e.code === 'Escape' || e.code === 'Tab') { e.preventDefault(); onAction(actions[e.code]); }
        return;
      }
      if (e.code === 'Escape' || isPlaying()) {
        if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
        if (!e.repeat && actions[e.code]) onAction(actions[e.code]);
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('mousedown', (e) => {
      if (!isPlaying() || e.button !== 0) return;
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock()?.catch?.(() => {}); // the browser may refuse; look still works by keys
      else this.click = true;
    });
    addEventListener('mouseup', () => { this.click = false; });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) camera.turn(e.movementX * 0.0024, e.movementY * 0.0018);
    });
  }
  releasePointer() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  #gamepad() {
    const g = navigator.getGamepads?.().find((p) => p?.connected);
    if (!g) return null;
    const b = (i) => g.buttons[i]?.value ?? 0, dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
    const edge = (i, action) => { if (b(i) > 0.5 && !this.pad[i]) this.onAction(action); this.pad[i] = b(i) > 0.5; };
    edge(3, 'transform'); edge(9, 'pause'); edge(8, 'camera'); edge(12, 'reset'); edge(13, 'flight');
    this.camera.turn(dead(g.axes[2] ?? 0) * 0.045, dead(g.axes[3] ?? 0) * 0.03 || 0);
    if (!dead(g.axes[2] ?? 0) && !dead(g.axes[3] ?? 0)) this.camera.lookIdle = Math.max(this.camera.lookIdle, 1);
    return { throttle: Math.max(b(7), 0), brake: b(6), steer: dead(g.axes[0]), stickY: dead(g.axes[1]), a: b(0) > 0.5, x: b(2) > 0.5, y: b(5) > 0.5, d: b(1) > 0.5, down: b(4) > 0.5 };
  }

  /** Fill a Shiftcore's input. Called once per simulation step. */
  read(input, core) {
    const k = (...codes) => codes.some((c) => this.keys.has(c));
    Object.assign(input, emptyInput());
    const vehicle = core.mode === 'vehicle';
    input.throttle = k('KeyW', 'ArrowUp') ? 1 : 0;
    input.brake = k('KeyS', 'ArrowDown') ? 1 : 0;
    input.steer = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
    input.nitro = k('ShiftLeft', 'ShiftRight');
    input.handbrake = vehicle && k('Space');
    input.jump = !vehicle && k('Space');
    input.descend = input.walk = k('KeyC');
    input.dodge = k('KeyQ');
    input.attack = k('KeyJ') || this.click;
    input.heading = this.camera.yaw;
    this.camera.lookBack = k('KeyB');
    const g = this.#gamepad();
    if (!g) return;
    input.steer ||= g.steer;
    if (vehicle) {
      input.throttle ||= g.throttle;
      input.brake ||= g.brake;
      input.handbrake ||= g.a;
    } else {
      input.throttle ||= Math.max(0, -g.stickY);
      input.brake ||= Math.max(0, g.stickY);
      input.jump ||= g.a;
    }
    input.nitro ||= g.x;
    input.attack ||= g.y;
    input.dodge ||= g.d;
    input.descend ||= g.down;
  }
}
