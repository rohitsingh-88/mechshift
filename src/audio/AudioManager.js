import { clamp } from '../utils/MathUtils.js';

/**
 * Every sound is synthesised with Web Audio, so there are no files to license or load.
 * Categories feed their own gain nodes; volumes come from settings.
 */
export class AudioManager {
  constructor(game) {
    this.game = game;
    this.volume = game.save.data.settings.volume;
    this.step = 0;
    this.beat = 0;
    addEventListener('pointerdown', () => this.#start(), { once: true });
    addEventListener('keydown', () => this.#start(), { once: true });
    this.#listen();
  }

  #start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createDynamicsCompressor();
    this.masterGain = ctx.createGain();
    this.master.connect(this.masterGain).connect(ctx.destination);
    this.bus = {};
    for (const name of ['engine', 'effects', 'ambience', 'music', 'ui']) {
      this.bus[name] = ctx.createGain();
      this.bus[name].connect(this.master);
    }
    this.applyVolume();
    const noise = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate));
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Engine: two detuned saws and a sub, through a filter that opens with load
    this.engine = { gain: this.#gain(0, 'engine'), filter: ctx.createBiquadFilter(), osc: [] };
    this.engine.filter.connect(this.engine.gain);
    for (const [type, ratio, level] of [['sawtooth', 1, 0.3], ['sawtooth', 1.505, 0.16], ['sine', 0.5, 0.5], ['triangle', 6.02, 0.05]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      g.gain.value = level;
      o.connect(g).connect(this.engine.filter);
      o.start();
      this.engine.osc.push([o, ratio]);
    }
    this.loops = {
      skid: this.#loop('effects', 'bandpass', 1500, 3), wind: this.#loop('engine', 'lowpass', 500, 0.5), nitro: this.#loop('effects', 'bandpass', 700, 0.6),
      jet: this.#loop('effects', 'lowpass', 420, 1), ground: this.#loop('effects', 'lowpass', 240, 1), ambience: this.#loop('ambience', 'lowpass', 400, 0.4),
    };
  }
  #gain(v, bus) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(this.bus[bus]);
    return g;
  }
  #loop(bus, type, frequency, Q) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.#gain(0, bus);
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = Q;
    s.connect(f).connect(g);
    s.start(0, Math.random());
    return { gain: g.gain, freq: f.frequency };
  }
  applyVolume() {
    if (!this.ctx) return;
    this.masterGain.gain.value = this.volume.master;
    for (const k in this.bus) this.bus[k].gain.value = this.volume[k];
  }

  /** One pitched blip. */
  tone(bus, type, from, to, time, level, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.#gain(0, bus);
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + time);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    o.connect(g);
    o.start(t);
    o.stop(t + time + 0.02);
  }
  /** One filtered noise burst. */
  hit(bus, frequency, time, level, type = 'lowpass', delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.#gain(0, bus);
    s.buffer = this.noise;
    f.type = type;
    f.frequency.value = frequency;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    s.connect(f).connect(g);
    s.start(t, Math.random() * 1.5, time + 0.05);
  }
  ui(kind = 'move') {
    if (kind === 'move') this.tone('ui', 'sine', 880, 990, 0.05, 0.12);
    else if (kind === 'ok') { this.tone('ui', 'triangle', 520, 780, 0.09, 0.22); this.tone('ui', 'triangle', 780, 1170, 0.12, 0.18, 0.06); }
    else this.tone('ui', 'square', 190, 140, 0.16, 0.1);
  }
  stage(stage, near = 1) {
    const heavy = stage === 'chassis' || stage === 'lock';
    this.tone('effects', 'sawtooth', 160 + Math.random() * 120, 420 + Math.random() * 300, 0.2, 0.05 * near); // servo
    this.hit('effects', heavy ? 700 : 2600, heavy ? 0.22 : 0.07, (heavy ? 0.55 : 0.25) * near, heavy ? 'lowpass' : 'bandpass');
    this.tone('effects', 'square', heavy ? 95 : 340, heavy ? 45 : 210, heavy ? 0.22 : 0.06, 0.12 * near);
  }

  #listen() {
    const { events } = this.game;
    const near = (p) => {
      const me = this.game.player?.position;
      return me ? clamp(1 - Math.hypot(p.x - me.x, p.z - me.z) / 60, 0, 1) : 0;
    };
    events.on('impact', ({ position, strength }) => {
      const k = near(position) * clamp(strength / 12, 0.15, 1);
      this.hit('effects', 420, 0.35, 0.9 * k);
      this.tone('effects', 'square', 130, 40, 0.18, 0.25 * k);
      this.hit('effects', 3600, 0.16, 0.25 * k, 'bandpass', 0.02);
    });
    events.on('shattered', ({ position, loose }) => {
      const k = near(position) * (loose.kind === 'cone' ? 0.3 : 1);
      this.hit('effects', 1500, 0.3, 0.8 * k, 'bandpass');
      for (let i = 0; i < 5; i++) this.hit('effects', 900 + Math.random() * 2600, 0.07, 0.35 * k, 'bandpass', 0.05 + Math.random() * 0.4);
    });
    events.on('directorEvent', (e) => ({ rockfall: () => this.hit('effects', 130, 2.2, 0.8), sandstorm: () => this.hit('effects', 700, 3, 0.35, 'bandpass'), steam_burst: () => this.hit('effects', 5200, 1.6, 0.3, 'highpass') })[e]?.());
    events.on('landed', ({ core, speed }) => { const k = near(core.position) * clamp(speed / 12, 0.2, 1); this.hit('effects', 220, 0.3, 0.9 * k); this.tone('effects', 'sine', 90, 34, 0.25, 0.5 * k); });
    events.on('transformStage', ({ core, stage }) => this.stage(stage, near(core.position)));
    events.on('footstep', (core) => { const k = near(core.position); this.hit('effects', 300, 0.12, 0.35 * k); this.tone('effects', 'sine', 80, 42, 0.12, 0.35 * k); });
    events.on('jumped', () => this.tone('effects', 'sawtooth', 110, 260, 0.2, 0.09));
    events.on('dodged', () => this.hit('effects', 1300, 0.25, 0.3, 'bandpass'));
    events.on('strike', ({ hit }) => (hit ? (this.hit('effects', 900, 0.25, 0.8), this.tone('effects', 'square', 180, 50, 0.2, 0.3)) : this.hit('effects', 1100, 0.18, 0.2, 'bandpass')));
    events.on('boost', (c) => c.isPlayer && this.tone('effects', 'sawtooth', 220, 880, 0.4, 0.12));
    events.on('takeoff', () => this.hit('effects', 500, 0.8, 0.6));
    events.on('countdownTick', () => this.tone('ui', 'square', 440, 440, 0.18, 0.18));
    events.on('raceStart', () => this.tone('ui', 'square', 880, 880, 0.5, 0.22));
    events.on('gatePassed', ({ racer }) => racer.core.isPlayer && this.tone('ui', 'sine', 990, 1320, 0.12, 0.16));
    events.on('targetDone', () => this.ui('ok'));
    events.on('gateRefused', () => this.ui('bad'));
    events.on('disabled', (c) => c.isPlayer && this.tone('effects', 'sawtooth', 300, 30, 0.9, 0.25));
    const win = () => [523, 659, 784, 1047].forEach((f, i) => this.tone('ui', 'triangle', f, f, 0.35, 0.2, i * 0.11));
    events.on('missionEnd', ({ success }) => (success ? win() : this.ui('bad')));
    events.on('raceFinished', win);
  }

  update(dt) {
    if (!this.ctx) return;
    const { game } = this, t = this.ctx.currentTime, core = game.phase === 'menu' || game.paused || game.manual ? null : game.player;
    const set = (param, v) => param.setTargetAtTime(v, t, 0.06);
    const car = core?.mode === 'vehicle' && !core.transformer.active, L = this.loops;
    if (car) {
      const v = Math.abs(core.vehicle.speed), gears = [0, 13, 25, 38, 52, 200];
      const g = gears.findIndex((lim, i) => v < gears[i + 1]), rev = clamp((v - gears[g]) / (Math.min(gears[g + 1], 78) - gears[g]), 0, 1);
      const rpm = 48 + (g ? 30 : 0) + rev * (g ? 72 : 96) + (core.nitroActive ? 16 : 0) + (core.vehicle.grounded ? 0 : 20 * core.input.throttle);
      for (const [o, k] of this.engine.osc) o.frequency.setTargetAtTime(rpm * k, t, 0.05);
      set(this.engine.filter.frequency, 260 + rpm * 5 + core.input.throttle * 1100);
      set(this.engine.gain.gain, 0.14 + core.input.throttle * 0.16);
      const slip = Math.max(...core.vehicle.wheels.map((w) => (w.contact ? w.slip : 0))), hard = ['asphalt', 'concrete', 'metal'].includes(core.surface);
      set(L.skid.gain, hard ? clamp(slip * 1.4, 0, 0.32) : 0);
      set(L.ground.gain, core.grounded ? clamp(v / 50, 0, 1) * (hard ? 0.1 : 0.5) : 0);
    } else {
      set(this.engine.gain.gain, 0);
      set(L.skid.gain, 0);
      set(L.ground.gain, 0);
    }
    const speed = core?.speed ?? 0;
    set(L.wind.gain, clamp(speed / 80, 0, 1) ** 2 * 0.5);
    set(L.wind.freq, 300 + speed * 16);
    set(L.nitro.gain, core?.nitroActive ? 0.42 : 0);
    set(L.jet.gain, core?.mode === 'flight' ? 0.5 : 0);
    const amb = game.env?.look.ambience;
    set(L.ambience.gain, core ? { city: 0.14, wind: 0.12, jungle: 0.1 }[amb] : 0.05);
    set(L.ambience.freq, { city: 180, wind: 520 + Math.sin(t * 0.4) * 240, jungle: 900 }[amb] ?? 200);
    if (core && amb === 'jungle' && Math.random() < dt * 0.7) {
      const f = 1800 + Math.random() * 1700;
      for (let i = 0; i < 3; i++) this.tone('ambience', 'sine', f, f * 1.25, 0.09, 0.05, i * 0.13);
    }
    this.#music(dt);
  }

  /** Slow generative bass and arpeggio in D minor; denser while racing. */
  #music(dt) {
    this.beat -= dt;
    if (this.beat > 0) return;
    const racing = this.game.race.state === 'running' && !this.game.paused;
    this.beat += racing ? 0.21 : 0.3;
    if (this.beat < 0) this.beat = 0.2;
    const n = this.step++, bar = Math.floor(n / 16) % 4, root = [73.4, 58.3, 87.3, 65.4][bar], scale = [1, 1.2, 1.5, 1.8, 2, 2.4, 3];
    if (n % (racing ? 2 : 8) === 0) this.tone('music', 'triangle', root, root * 0.99, racing ? 0.24 : 1.3, 0.3);
    if (racing && n % 4 === 0) this.tone('music', 'sine', 110, 40, 0.14, 0.45);
    if (racing && n % 4 === 2) this.hit('music', 6000, 0.05, 0.1, 'highpass');
    if ((n * 7) % 5 < (racing ? 3 : 2)) { const f = root * 4 * scale[(n * 3 + bar) % scale.length]; this.tone('music', 'sine', f, f, 0.35, 0.07); }
  }
}
