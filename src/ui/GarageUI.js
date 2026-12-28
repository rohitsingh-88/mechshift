import { h } from './dom.js';
import { CHARACTERS, UPGRADES, makeSpec } from '../vehicles/VehicleConfig.js';

const STATS = [
  ['Top speed', (s) => s.topSpeed * 3.6, 180, 270, (v) => `${Math.round(v)} km/h`], ['Acceleration', (s) => s.accel, 9, 17, (v) => v.toFixed(1)],
  ['Grip', (s) => s.grip, 0.8, 1.22, (v) => v.toFixed(2)], ['Plating', (s) => s.armor, 0.4, 2.8, (v) => v.toFixed(2)], ['Strike power', (s) => s.power, 0.5, 1.8, (v) => v.toFixed(2)],
];

/** Pick, buy and upgrade machines; the showroom behind shows the real model. */
export class GarageUI {
  constructor(app) {
    this.app = app;
    this.el = h('section.garage', { hidden: true, ariaLabel: 'Garage' });
  }
  open() {
    this.view = this.app.game.save.data.character;
    this.el.hidden = false;
    this.render();
  }
  close() {
    this.el.hidden = true;
    this.app.view.showroom.show(this.app.game.save.data.character);
  }
  render() {
    const { app, view } = this, { save } = app.game, { data } = save, c = CHARACTERS[view];
    const { showroom } = app.view, owned = data.owned.includes(view), levels = (data.upgrades[view] ??= {}), spec = makeSpec(view, levels);
    showroom.show(view);
    const spend = (cost, then) => {
      if (data.credits < cost) return app.toast(`You need ${cost - data.credits} more credits`);
      data.credits -= cost;
      then();
      save.save();
      app.audio.ui('ok');
      this.render();
    };
    const pick = owned
      ? h('button.go', { type: 'button', disabled: data.character === view, onclick: () => { data.character = view; save.save(); this.render(); } }, data.character === view ? 'Selected' : `Select ${c.name}`)
      : h('button.go', { type: 'button', onclick: () => spend(c.cost, () => { data.owned.push(view); data.character = view; }) }, `Unlock for ${c.cost.toLocaleString()} credits`);
    this.el.replaceChildren(
      h('header.sub', h('button.back', { type: 'button', onclick: () => app.closeGarage() }, 'Back'), h('h2', c.name), h('p', `${c.role}. ${c.bio}`)),
      h('div.roster', { role: 'group', ariaLabel: 'Machines' }, Object.entries(CHARACTERS).map(([id, x]) =>
        h('button', { type: 'button', ariaPressed: String(id === view), style: `--paint:#${x.colors.paint.toString(16).padStart(6, '0')}`, onclick: () => { this.view = id; app.audio.ui(); this.render(); } },
          x.name, !data.owned.includes(id) && h('small', 'Locked')))),
      h('dl.stats', STATS.flatMap(([label, get, lo, hi, text]) => [h('dt', label), h('dd', h('i', { style: `--v:${(get(spec) - lo) / (hi - lo)}` }), h('span', text(get(spec))))])),
      h('div.row', h('button', { type: 'button', onclick: (e) => { e.target.textContent = showroom.toggle() === 'robot' ? 'Show vehicle form' : 'Show robot form'; } }, showroom.transformer.target ? 'Show vehicle form' : 'Show robot form'), pick),
      owned ? h('div.upgrades', h('h3', 'Upgrades'), h('p.wallet', `${data.credits.toLocaleString()} credits`), Object.entries(UPGRADES).map(([id, u]) => {
        const level = levels[id] ?? 0, cost = u.costs[level];
        return h('div.upgrade', h('div', h('b', u.name), h('span', u.effect)), h('span.pips', { ariaLabel: `Level ${level} of 3` }, [0, 1, 2].map((i) => h(i < level ? 'i.on' : 'i'))),
          h('button', { type: 'button', disabled: cost === undefined, onclick: () => spend(cost, () => { levels[id] = level + 1; }) }, cost === undefined ? 'Complete' : String(cost)));
      })) : '');
  }
}
