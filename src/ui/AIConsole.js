import { h } from './dom.js';

const EXAMPLES = ['Start a difficult jungle race', 'Spawn two rivals', 'Switch to robot mode', 'Create a jungle exploration mission', 'Make the race more challenging', 'Start a time trial in Nexus City'];

/** The AI Director panel: type an instruction, see what the game is doing about it. */
export class AIConsole {
  constructor(app) {
    this.app = app;
    this.input = h('input', { type: 'text', placeholder: 'Start a race with three rivals', autocomplete: 'off', ariaLabel: 'Instruction for the Director', maxLength: 160 });
    this.reply = h('p.reply', { ariaLive: 'polite' });
    this.state = h('dl.state');
    this.actions = h('ol.actions');
    this.drivers = h('ul.drivers');
    this.el = h('aside.console', { hidden: true, ariaLabel: 'AI Director' },
      h('header', h('h2', 'AI Director'), h('button', { type: 'button', onclick: () => this.toggle(false) }, 'Close')),
      h('form', { onsubmit: (e) => { e.preventDefault(); this.send(this.input.value); } }, this.input, h('button.go', { type: 'submit' }, 'Send')),
      this.reply,
      h('div.examples', EXAMPLES.map((t) => h('button', { type: 'button', onclick: () => this.send(t) }, t))),
      h('h3', 'Game state'), this.state, h('h3', 'Machines'), this.drivers, h('h3', 'Recent actions'), this.actions);
    const { events } = app.game;
    for (const e of ['agentCommand', 'directorLog']) events.on(e, () => { this.dirty = true; });
    this.clock = 0;
  }
  toggle(on = this.el.hidden) {
    this.el.hidden = !on;
    if (on) {
      this.app.input.releasePointer();
      this.input.focus();
      this.dirty = true;
    } else this.input.blur();
  }
  async send(text) {
    if (!text.trim()) return;
    this.input.value = '';
    this.reply.textContent = 'Working on it';
    const r = await this.app.play(() => this.app.game.bridge.say(text), { keepMenu: true });
    this.reply.textContent = r.ok ? `Done: ${r.commands.map((c) => c.action.replaceAll('_', ' ')).join(', ')}` : `${r.error} Try one of the examples below.`;
    this.app.audio.ui(r.ok ? 'ok' : 'bad');
  }
  update(dt) {
    if (this.el.hidden) return;
    this.clock -= dt;
    if (this.clock > 0 && !this.dirty) return;
    this.clock = 0.4;
    this.dirty = false;
    const { game } = this.app, { director, race, bridge } = game;
    const rows = [
      ['Director', director.adaptive ? 'Adapting difficulty' : 'Fixed difficulty'], ['Scenario', game.phase === 'menu' ? 'Menu' : director.scenario],
      ['Difficulty', game.difficulty], ['Race', race.state], ['Outside agent', bridge.external ? 'Connected' : 'Not connected'],
    ];
    this.state.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', k), h('dd', v)]));
    this.drivers.replaceChildren(...(game.opponents.length ? game.opponents.map(({ core, ai }) => h('li', h('b', core.spec.name), h('span', ai.state.toLowerCase().replaceAll('_', ' ')), h('span', `${Math.round(core.speed * 3.6)} km/h`))) : [h('li.empty', 'No AI machines in the world')]));
    const log = [
      ...bridge.history.map((e) => ({ time: e.time, text: `${e.action.replaceAll('_', ' ')}${e.error ? `: ${e.error}` : ''}`, cls: e.status, from: e.source === 'agent' ? 'Agent' : 'You' })),
      ...director.log.map((e) => ({ ...e, from: 'Director' })),
    ].sort((a, b) => b.time - a.time).slice(0, 9);
    this.actions.replaceChildren(...(log.length ? log.map((e) => h('li', { className: e.cls ?? '' }, h('b', e.from), h('span', e.text))) : [h('li.empty', 'Nothing yet')]));
  }
}
