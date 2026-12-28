import { h, choice } from './dom.js';
import { CONTROLS } from '../core/InputManager.js';

const VOLUMES = [['master', 'Master'], ['engine', 'Engine'], ['effects', 'Effects'], ['ambience', 'Ambience'], ['music', 'Music'], ['ui', 'Interface']];

export class SettingsUI {
  constructor(app) {
    this.app = app;
  }
  render() {
    const { app } = this, { save } = app.game, s = save.data.settings;
    const set = (key, graphics = true) => (v) => { s[key] = v; save.save(); app.applySettings(graphics); };
    return h('div.settings',
      h('section', h('h3', 'Graphics'),
        choice('Quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.quality, set('quality')),
        choice('Render resolution', [[0.6, '60%'], [0.8, '80%'], [1, '100%']], s.scale, set('scale')),
        choice('Lower resolution when frames are slow', [[true, 'On'], [false, 'Off']], s.autoScale, set('autoScale')),
        choice('Shadows', [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.shadows, set('shadows')),
        choice('Motion blur', [[true, 'On'], [false, 'Off']], s.motionBlur, set('motionBlur')),
        choice('Performance readout', [[false, 'Hidden'], [true, 'Shown']], s.overlay, set('overlay', false))),
      h('section', h('h3', 'Sound'), VOLUMES.map(([id, label]) =>
        h('label.slider', h('span', label), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.volume[id], oninput: (e) => { s.volume[id] = +e.target.value; app.audio.applyVolume(); save.save(); } })))),
      h('section', h('h3', 'Controls'), h('dl.keys', CONTROLS.flatMap(([k, t]) => [h('dt', k), h('dd', t)])), h('p.note', 'Gamepads work too: triggers drive, Y transforms, X is nitro, A is handbrake or jump.')));
  }
}
