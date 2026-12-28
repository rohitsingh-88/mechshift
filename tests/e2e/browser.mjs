// Browser test: starts the relay, Chrome and (unless it is running) the dev server, plays with real keys and
// through the agent link, then writes reports/browser.md. Needs Google Chrome installed
// and port 5190, the only page address the relay accepts.
import { execFile, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
mkdirSync('reports', { recursive: true });
const checks = [], errors = [];
const check = (label, pass, detail = '') => { checks.push({ label, pass: !!pass, detail }); console.log(`${pass ? 'ok ' : 'BAD'} ${label}${detail ? ` - ${detail}` : ''}`); };

// Use "npm run dev" if it is already running, otherwise start a server for the test
const base = 'http://127.0.0.1:5190/';
const running = await fetch(base).then((r) => r.text()).then((t) => t.includes('MECHSHIFT'), () => false);
const server = running ? null : await createServer({ root, logLevel: 'error', server: { port: 5190, strictPort: true } });
await server?.listen();
const relay = spawn(process.execPath, ['tools/agent-relay.mjs'], { cwd: root });
const token = await new Promise((resolve, reject) => {
  let out = '';
  relay.stdout.on('data', (d) => { out += d; const m = out.match(/agent=(\w+)/); if (m) resolve(m[1]); });
  relay.on('exit', () => reject(new Error('the relay did not start: is another one running?')));
});
const agent = (...args) => new Promise((resolve) => execFile(process.execPath, ['tools/agent-send.mjs', ...args], { cwd: root }, (e, out) => resolve(out ? JSON.parse(out) : { ok: false, error: String(e) })));

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()));
  const wait = (ms) => page.waitForTimeout(ms);
  const player = () => page.evaluate(() => { const p = mechshift.game.player; return { speed: p.speed, mode: p.mode, shifting: p.transformer.active, y: p.position.y }; });
  const shot = (name) => page.screenshot({ path: `reports/${name}.png` });

  await page.goto(`${base}#agent=${token}`);
  await page.waitForFunction('window.mechshift');
  check('menu appears', await page.locator('h1', { hasText: 'MECHSHIFT' }).isVisible());
  check('token is removed from the address', !page.url().includes(token));

  // A person with a keyboard
  await page.getByRole('button', { name: 'Free Roam' }).click();
  await page.getByRole('button', { name: 'Enter world' }).click();
  await page.waitForFunction('mechshift.game.phase === "free"');
  await wait(500);
  await page.keyboard.down('KeyW');
  await wait(2200);
  const driving = await player();
  check('W drives', driving.speed > 12, `${driving.speed.toFixed(1)} m/s`);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyT');
  await wait(650);
  check('T starts the transformation', (await player()).shifting);
  await shot('transforming');
  await wait(1300);
  check('it ends as a robot', (await player()).mode === 'robot');
  const ground = (await player()).y;
  await page.keyboard.press('Space', { delay: 80 });
  await wait(350);
  check('Space jumps', (await player()).y > ground + 1);
  await wait(1500);
  await page.keyboard.press('KeyF');
  await wait(900);
  check('F takes off', (await player()).mode === 'flight');
  await page.keyboard.press('Escape');
  await wait(150);
  check('Esc pauses', await page.getByRole('heading', { name: 'Paused' }).isVisible());
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Start a difficult jungle race');
  await page.keyboard.press('Enter');
  await page.waitForFunction('mechshift.game.race.type === "offroad"', null, { timeout: 15000 });
  check('the Director starts a race from a sentence', await page.evaluate(() => mechshift.game.env.id === 'verdant_wild' && mechshift.game.difficulty === 'hard'));

  // An outside agent through the relay
  const status = await agent('get_status');
  check('agent reads the game', status.ok && status.result.environment === 'verdant_wild');
  const race = await agent('start_race', 'environment=nexus_city', 'opponents=3', 'laps=1');
  check('agent starts a race', race.ok && race.result.racers.length === 4);
  await agent('set_autopilot', 'enabled=true');
  await wait(9000);
  await shot('race');
  const perf = await agent('get_performance');
  check('frame rate is playable', perf.result?.fps >= 30, `${perf.result?.fps} fps, ${perf.result?.drawCalls} draw calls`);
  check('agent cannot run code', !(await agent('{"action":"eval","parameters":{"code":"1"}}')).ok);
  const report = await agent('run_scenario', 'name=transformation');
  check('agent runs a scenario', report.result?.pass, report.result?.checks.filter((c) => !c.pass).map((c) => c.label).join(', '));
  for (const world of ['titan_highway', 'ember_dunes', 'ironworks_nine']) {
    await agent('set_environment', `environment=${world}`);
    await wait(2500);
    await shot(world);
  }
  await agent('set_environment', 'environment=verdant_wild');
  const memory = (await agent('get_performance')).result;
  check('old worlds are released', memory.geometries < 700, `${memory.geometries} geometries, ${memory.textures} textures`);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  relay.kill();
  rmSync('.agent-token', { force: true });
  await server?.close();
}
const failed = checks.filter((c) => !c.pass).length;
writeFileSync('reports/browser.md', `# Browser test\n\n${checks.length - failed} of ${checks.length} passed.\n\n${checks.map((c) => `- ${c.pass ? 'PASS' : '**FAIL**'} ${c.label}${c.detail ? `: ${c.detail}` : ''}`).join('\n')}\n`);
process.exit(failed ? 1 : 0);
