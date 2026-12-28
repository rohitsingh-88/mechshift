import { h, choice } from './dom.js';
import { ENVIRONMENT_NAMES } from '../environments/EnvironmentManager.js';
import { RACE_INFO } from '../racing/RaceManager.js';
import { MISSION_TYPES } from '../missions/MissionGenerator.js';
import { CHARACTERS } from '../vehicles/VehicleConfig.js';
import { formatTime } from '../utils/MathUtils.js';

const WORLD_TEXT = {
  nexus_city: 'Neon streets, live traffic and an elevated expressway.',
  titan_highway: 'Three kilometres of mountain road, tunnels and a canyon bridge.',
  verdant_wild: 'Dirt trails, mud, a river ford and the ruins of an older machine age.',
  ember_dunes: 'Open desert, mesas, a rock tunnel and sudden sandstorms.',
  ironworks_nine: 'A steelworks at dusk: furnaces, cranes, steam and a broken overpass.',
};
const ENVS = Object.entries(ENVIRONMENT_NAMES);

/** The menu column. Screens replace each other inside one container over the showroom. */
export class MainMenu {
  constructor(app) {
    this.app = app;
    this.setup = { environment: 'titan_highway', type: 'circuit', opponents: 3, difficulty: 'normal' };
    this.body = h('div.menu-body');
    this.el = h('main.menu', this.body);
  }

  show(screen = 'root') {
    this.el.hidden = false;
    this.screen = screen;
    this.body.replaceChildren(...[this[`_${screen}`]()].flat());
    this.body.querySelector('button')?.focus({ preventScroll: true });
  }
  hide() {
    this.el.hidden = true;
  }
  back() {
    if (this.screen !== 'root') this.show();
  }

  #head(title, text) {
    return h('header.sub', h('button.back', { type: 'button', onclick: () => this.show() }, 'Back'), h('h2', title), text && h('p', text));
  }
  #world(onChange = () => {}) {
    const note = h('p.note', WORLD_TEXT[this.setup.environment]);
    return h('div', choice('World', ENVS, this.setup.environment, (id) => { this.setup.environment = id; note.textContent = WORLD_TEXT[id]; onChange(); }), note);
  }

  _root() {
    const { data } = this.app.game.save, item = (label, text, onclick, primary) => h(`button.item${primary ? '.primary' : ''}`, { type: 'button', onclick }, h('b', label), h('span', text));
    return [
      h('header.title', h('h1', 'MECHSHIFT'), h('p', 'Worlds in Motion')),
      h('nav', { ariaLabel: 'Main menu' },
        item('Play', 'Titan Highway, three rivals', () => this.app.play(() => this.app.game.startRace({ environment: 'titan_highway', type: 'circuit', laps: 1 })), true),
        item('Free Roam', 'Explore any world', () => this.show('roam')),
        item('Racing', 'Five kinds of race', () => this.show('racing')),
        item('Missions', 'Jobs for both forms', () => this.show('missions')),
        item('Garage', `${CHARACTERS[data.character].name} selected`, () => this.app.openGarage()),
        item('AI Director', 'Tell the game what to do', () => this.app.console.toggle(true)),
        item('Settings', 'Graphics, sound, controls', () => this.show('settings'))),
      h('p.wallet', `${data.credits.toLocaleString()} credits`),
    ];
  }

  _roam() {
    return [
      this.#head('Free Roam', 'No clock. Traffic is light and the Director may send company.'),
      this.#world(),
      h('button.go', { type: 'button', onclick: () => this.app.play(() => this.app.game.startFreeRoam(this.setup.environment)) }, 'Enter world'),
    ];
  }

  _racing() {
    const s = this.setup, { best } = this.app.game.save.data;
    const about = h('p.note'), record = h('p.note'), rivals = h('div');
    const refresh = () => {
      const info = RACE_INFO[s.type];
      about.textContent = info.text;
      record.textContent = `Best time here: ${formatTime(best[`${s.environment}/${s.type}/${info.laps}`])}`;
      rivals.hidden = s.type === 'time_trial';
    };
    rivals.append(
      choice('Rivals', [1, 2, 3, 4].map((n) => [n, String(n)]), s.opponents, (n) => { s.opponents = n; }),
      choice('Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], s.difficulty, (d) => { s.difficulty = d; }));
    const out = [
      this.#head('Racing'),
      choice('Race type', Object.entries(RACE_INFO).map(([id, i]) => [id, i.name]), s.type, (id) => { s.type = id; refresh(); }), about,
      this.#world(refresh), rivals, record,
      h('button.go', { type: 'button', onclick: () => this.app.play(() => this.app.game.startRace({ ...s })) }, 'Start race'),
    ];
    refresh();
    return out;
  }

  _missions() {
    const hints = {
      collect: 'Cores sit on the road. Any form will do.', smash: 'Pylons stand off the road. Robot form, then strike.',
      courier: 'A place name and a clock. Drive hard.', activate: 'Find the relay and stand by it as a robot.', survey: 'Take off and follow the rings.',
    };
    return [
      this.#head('Missions'), this.#world(),
      h('nav', { ariaLabel: 'Missions' }, Object.entries(MISSION_TYPES).map(([type, name]) =>
        h('button.item', { type: 'button', onclick: () => this.app.play(() => this.app.game.startMission(type, this.setup.environment)) }, h('b', name), h('span', hints[type])))),
    ];
  }

  _settings() {
    return [this.#head('Settings'), this.app.settings.render()];
  }
}
