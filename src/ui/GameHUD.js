import { h } from './dom.js';
import { formatTime } from '../utils/MathUtils.js';

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];
const SIZE = 184, RANGE = 210;

/** In-game readouts. Text is only touched when it changes. */
export class GameHUD {
  constructor(app) {
    this.app = app;
    this.game = app.game;
    const t = (cls) => h(`span.${cls}`);
    this.f = { place: t('place'), of: t('of'), lap: t('lap'), time: t('time'), gap: t('gap'), speed: t('speed'), objective: t('objective'), sub: t('objective-sub'), gate: t('gate') };
    this.nitro = h('i');
    this.health = h('i');
    this.modes = ['vehicle', 'robot', 'flight'].map((m) => h('li', { 'data-mode': m }, { vehicle: 'Vehicle', robot: 'Robot', flight: 'Flight' }[m]));
    this.map = h('canvas', { width: SIZE * 2, height: SIZE * 2 });
    this.big = h('div.big', { ariaLive: 'assertive' });
    this.race = h('div.hud-race', h('div', this.f.place, this.f.of), h('div.times', this.f.lap, this.f.time, this.f.gap));
    this.shiftKey = h('kbd', 'T');
    this.el = h('div.hud', { hidden: true },
      this.race, h('div.hud-goal', this.f.objective, this.f.sub, this.f.gate), this.big,
      h('div.hud-map', this.map),
      h('div.hud-drive',
        h('div.dial', this.f.speed, h('span.unit', 'km/h')),
        h('div.bar.nitro', h('span', 'Nitro'), h('div', this.nitro)), h('div.bar.health', h('span', 'Frame'), h('div', this.health)),
        h('ul.modes', this.modes, h('li.key', this.shiftKey, ' shift'))));
    this.cache = {};
    this.#listen();
  }
  set(key, text) {
    if (this.cache[key] === text) return;
    this.cache[key] = text;
    this.f[key].textContent = text;
  }
  flash(text, seconds = 1.2, cls = '') {
    this.big.textContent = text;
    this.big.className = `big show ${cls}`;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.big.className = 'big'; }, seconds * 1000);
  }
  #listen() {
    const { events } = this.game, mine = (fn) => (e) => (e.core ?? e).isPlayer && fn(e);
    events.on('countdownTick', (n) => this.flash(String(n), 0.8, 'count'));
    events.on('raceStart', () => this.flash('GO', 0.9, 'count go'));
    events.on('lap', ({ racer, lap, time }) => racer.core.isPlayer && this.flash(lap === this.game.race.laps ? `Final lap  ${formatTime(time)}` : `Lap ${lap}  ${formatTime(time)}`, 2));
    events.on('gateRefused', (g) => this.flash(`This gate needs ${g.mode} form. Back up, shift, and go through again.`, 3, 'note'));
    events.on('missionStart', (m) => this.flash(m.title, 2));
    events.on('missionEnd', ({ success, credits }) => this.flash(success ? `Mission complete  +${credits}` : 'Out of time', 2.6));
    events.on('disabled', mine(() => this.flash('Systems rebooting', 2.2, 'note')));
    events.on('envLoaded', () => this.#prepareMap());
  }

  // --- map --------------------------------------------------------------------

  #prepareMap() {
    const { track, boxes } = this.game.env, p = (this.path = new Path2D());
    for (let i = 0; i <= track.count; i += 3) p.lineTo(track.px[i % track.count], track.pz[i % track.count]);
    p.closePath();
    this.routes = this.game.env.branches.map((r) => { const line = new Path2D(); for (let d = 0; d <= r.length; d += 6) { const q = r.pointAt(d); line.lineTo(q.x, q.z); } return line; });
    const b = (this.blocks = new Path2D());
    if (!this.game.env.terrain) for (const o of boxes) if (o.kind === 'hidden' && o.hx > 3) b.rect(o.x - o.hx, o.z - o.hz, o.hx * 2, o.hz * 2);
  }
  #drawMap() {
    const c = this.map.getContext('2d'), { game } = this, me = game.player, yaw = this.app.view.camera.yaw, S = SIZE * 2, k = S / 2 / RANGE;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2 - 3, 0, 7);
    c.fillStyle = 'rgba(12,15,20,0.72)';
    c.fill();
    c.clip();
    // Forward is up. World +X is to the driver's left, hence the mirrored axis.
    c.translate(S / 2, S / 2);
    c.scale(-k, -k);
    c.rotate(yaw);
    c.translate(-me.position.x, -me.position.z);
    c.fillStyle = 'rgba(150,165,185,0.16)';
    c.fill(this.blocks);
    c.lineJoin = 'round';
    c.lineWidth = game.env.track.width + 3;
    c.strokeStyle = 'rgba(190,200,214,0.75)';
    c.stroke(this.path);
    c.lineWidth = 7;
    c.strokeStyle = 'rgba(190,200,214,0.4)';
    for (const r of this.routes) c.stroke(r);
    const dot = (x, z, color, r = 7, clampEdge = false) => {
      const dx = x - me.position.x, dz = z - me.position.z, d = Math.hypot(dx, dz), m = clampEdge && d > RANGE - 14 ? (RANGE - 14) / d : 1;
      c.fillStyle = color;
      c.beginPath();
      c.arc(me.position.x + dx * m, me.position.z + dz * m, r, 0, 7);
      c.fill();
    };
    const racer = game.race.racerOf(me), gate = racer && game.race.nextGate(racer);
    if (gate) dot(gate.x, gate.z, gate.mode === 'robot' ? '#ff7a1f' : '#3fd3e6', 8, true);
    for (const t of game.missions.current?.targets ?? []) if (!t.done) dot(t.x, t.z, t === game.missions.focus ? '#ff7a1f' : '#3fd3e6', 8, true);
    if (game.waypoint) dot(game.waypoint.x, game.waypoint.z, '#ff7a1f', 8, true);
    for (const o of game.opponents) dot(o.core.position.x, o.core.position.z, '#f2f4f6', 7);
    c.restore();
    const a = me.yaw - yaw;
    c.setTransform(Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a), S / 2, S / 2);
    c.fillStyle = '#ff7a1f';
    c.beginPath();
    c.moveTo(0, -15); c.lineTo(10, 11); c.lineTo(0, 5); c.lineTo(-10, 11);
    c.fill();
  }

  // --- frame ------------------------------------------------------------------

  update() {
    const { game } = this, core = game.player, show = game.phase !== 'menu' && !!core && !game.paused && game.race.state !== 'finished';
    this.el.hidden = !show;
    if (!show) return;
    this.set('speed', String(Math.round(core.speed * 3.6)));
    this.nitro.style.transform = `scaleX(${core.nitro / 100})`;
    this.health.style.transform = `scaleX(${core.health / 100})`;
    this.health.className = core.health < 35 ? 'low' : '';
    const mode = core.transformer.active ? 'shifting' : core.mode;
    if (mode !== this.cache.mode) {
      this.cache.mode = mode;
      this.modes.forEach((li) => { li.className = li.dataset.mode === core.mode ? (mode === 'shifting' ? 'on busy' : 'on') : ''; });
      this.shiftKey.textContent = core.mode === 'flight' ? 'F' : 'T';
    }

    const { race, missions } = game, r = race.racerOf(core);
    this.race.hidden = !r;
    let goal = '', sub = '', note = '';
    if (r) {
      const solo = race.racers.length === 1;
      this.set('place', solo ? formatTime(race.time) : ORD[r.position]);
      this.set('of', solo ? '' : `of ${race.racers.length}`);
      this.set('lap', race.laps > 1 ? `Lap ${race.lapOf(r)}/${race.laps}` : `Gate ${Math.min(r.passed + 1, race.perLap)}/${race.perLap}`);
      this.set('time', solo ? '' : formatTime(race.time));
      const rival = race.order?.[r.position === 1 ? 1 : r.position - 2];
      this.set('gap', rival && race.state === 'running' ? `${rival.core.spec.name} ${r.position === 1 ? '−' : '+'}${Math.abs(Math.round(rival.progress - r.progress))} m` : '');
      const gate = race.nextGate(r);
      if (race.missedGate(r)) note = 'Missed a gate: press R';
      else if (gate?.mode && gate.mode !== core.mode && Math.hypot(gate.x - core.position.x, gate.z - core.position.z) < 150) note = `Next gate: ${gate.mode} form (T)`;
    } else if (missions.current) {
      const m = missions.current, f = missions.focus;
      goal = m.text;
      sub = `${m.targets.length - missions.remaining}/${m.targets.length} done   ${formatTime(Math.max(0, m.timeLeft))}${f ? `   ${Math.round(Math.hypot(f.x - core.position.x, f.z - core.position.z))} m` : ''}`;
    } else if (game.waypoint) {
      goal = 'Waypoint';
      sub = `${Math.round(Math.hypot(game.waypoint.x - core.position.x, game.waypoint.z - core.position.z))} m`;
    }
    if (core.mode === 'vehicle' && core.vehicle.upright < 0.25 && core.speed < 3) note = 'Overturned: press R';
    if (core.mode === 'flight') note = `Altitude ${Math.max(0, Math.round(core.flight.altitude))} m`;
    if (game.autopilot && !r?.finished) sub ||= 'Autopilot is driving';
    this.set('objective', goal);
    this.set('sub', sub);
    this.set('gate', note);
    this.#drawMap();
  }
}
