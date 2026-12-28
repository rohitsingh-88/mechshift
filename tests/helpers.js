import { expect } from 'vitest';
import { Game } from '../src/Game.js';
import { formatReport } from '../src/ai/ScenarioRunner.js';
import { FIXED_DT } from '../src/utils/Constants.js';

export const newGame = async () => {
  const game = await Game.create({ storage: null });
  game.manual = true;
  return game;
};
export const run = (game, seconds) => { for (let i = 0; i < seconds * 60; i++) game.step(FIXED_DT); };
export const place = (game, s, lat = 0) => {
  const { track, traffic } = game.env, p = track.pointAt(s, lat);
  traffic.enabled = false;
  game.player.teleport(p.x, p.y, p.z, track.yawAt(s));
};
export async function scenario(name) {
  const report = await (await newGame()).scenarios.run(name);
  if (!report.pass) throw new Error(formatReport(report));
  return report;
}

/** Autopilot and three rivals race to the end; the results must be complete and ordered. */
export async function expectEveryoneFinishes(environment, type) {
  const game = await newGame();
  await game.startRace({ environment, type, difficulty: 'normal' });
  game.setAutopilot(true);
  const { race } = game;
  for (let t = 0; t < 330 && !race.racers.every((r) => r.finished); t++) run(game, 1);
  expect(race.racers.filter((r) => !r.finished).map((r) => r.core.spec.id)).toEqual([]);
  expect(race.results.rows.map((r) => r.position)).toEqual(race.results.rows.map((_, i) => i + 1));
  expect(race.results.rows[0].time).toBeGreaterThan(40);
}
