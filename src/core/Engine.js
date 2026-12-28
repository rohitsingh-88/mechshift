import { FIXED_DT } from '../utils/Constants.js';

const MAX_STEPS = 5; // after a long stall, drop time instead of spiralling

/** Fixed-step simulation with rendering in between. */
export class Engine {
  constructor(game, view, onFrame) {
    this.game = game;
    this.view = view;
    this.onFrame = onFrame;
    this.last = 0;
    this.accumulator = 0;
  }
  start() {
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (dt <= 0 || this.view.preparing) return;
      const { game } = this;
      if (game.manual) this.accumulator = 0;
      else {
        this.accumulator += dt;
        let n = 0;
        while (this.accumulator >= FIXED_DT) {
          this.accumulator -= FIXED_DT;
          if (n++ < MAX_STEPS) game.step(FIXED_DT);
        }
      }
      const running = !game.paused && !game.manual;
      this.onFrame(dt);
      this.view.render(dt, running ? this.accumulator / FIXED_DT : 1);
    };
    requestAnimationFrame((t) => { this.last = t; requestAnimationFrame(frame); });
  }
}
