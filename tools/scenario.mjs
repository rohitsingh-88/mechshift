// Run gameplay scenarios without a browser: node tools/scenario.mjs [name ...]
import { Game } from '../src/Game.js';
import { SCENARIOS, formatReport } from '../src/ai/ScenarioRunner.js';

const names = process.argv.slice(2);
let failed = 0;
for (const name of names.length ? names : Object.keys(SCENARIOS)) {
  const game = await Game.create({ storage: null });
  const report = await game.scenarios.run(name);
  console.log(formatReport(report));
  if (!report.pass) failed++;
}
process.exit(failed ? 1 : 0);
