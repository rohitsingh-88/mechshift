import { h } from './dom.js';
import { formatTime } from '../utils/MathUtils.js';
import { RACE_INFO } from '../racing/RaceManager.js';

/** Pause and results screens. */
export class Overlays {
  constructor(app) {
    this.app = app;
    const btn = (text, onclick, cls = '') => h(`button${cls}`, { type: 'button', onclick }, text);
    const { game } = app;
    this.restart = btn('Restart race', () => app.play(() => game.restartRace()));
    this.pause = h('section.overlay', { hidden: true, ariaLabel: 'Paused' }, h('h2', 'Paused'),
      h('div.stack', btn('Resume', () => app.setPaused(false), '.go'), this.restart, btn('Return to road', () => { game.resetCore(game.player); app.setPaused(false); }),
        btn('AI Director', () => app.console.toggle(true)), btn('Main menu', () => app.toMenu())));
    this.results = h('section.overlay.results', { hidden: true, ariaLabel: 'Race results' });
    game.events.on('raceFinished', (r) => { this.pending = setTimeout(() => this.showResults(r), 1600); });
    game.events.on('phase', () => this.hideResults());
  }
  hideResults() {
    clearTimeout(this.pending);
    this.results.hidden = true;
  }
  setPaused(on) {
    this.pause.hidden = !on;
    this.restart.hidden = !this.app.game.race.type;
    if (on) this.pause.querySelector('button').focus();
  }
  showResults(r) {
    const { app } = this, solo = r.rows.length === 1;
    app.input.releasePointer();
    this.results.replaceChildren(
      h('p.kicker', `${RACE_INFO[r.type].name}, ${app.game.env?.name}`),
      h('h2', !r.completed ? 'Not finished' : solo ? formatTime(r.time) : ['', 'First place', 'Second place', 'Third place', 'Fourth place', 'Fifth place'][r.position]),
      h('p', [r.newBest && 'New best time. ', r.credits ? `${r.credits} credits earned.` : ''].filter(Boolean).join('')),
      h('table', h('thead', h('tr', ['', 'Machine', 'Time', 'Best lap'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', r.rows.map((x) => h('tr', { className: x.isPlayer ? 'me' : '' }, h('td', String(x.position)), h('td', x.name), h('td', `${formatTime(x.time)}${x.estimated ? ' est.' : ''}`), h('td', formatTime(x.bestLap)))))),
      h('div.row', h('button.go', { type: 'button', onclick: () => app.play(() => app.game.restartRace()) }, 'Race again'), h('button', { type: 'button', onclick: () => app.play(() => app.game.startFreeRoam()) }, 'Free roam here'), h('button', { type: 'button', onclick: () => app.toMenu() }, 'Main menu')));
    this.results.hidden = false;
    this.results.querySelector('button').focus();
  }
}
