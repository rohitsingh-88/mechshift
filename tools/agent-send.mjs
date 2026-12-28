// Send one command to the running game and print the reply.
//   npm run agent:send -- get_status
//   npm run agent:send -- start_race environment=titan_highway opponents=3
//   node tools/agent-send.mjs '{"action":"transform","parameters":{"mode":"robot"}}'
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { PORT, TOKEN_FILE } from './agent-relay.mjs';

const [first, ...rest] = process.argv.slice(2);
if (!first) {
  console.error('Usage: agent-send <action> [name=value ...]  or a JSON command');
  process.exit(2);
}
const value = (v) => (v === 'true' ? true : v === 'false' ? false : v !== '' && !isNaN(v) ? Number(v) : v);
let command, token;
try {
  command = first.startsWith('{') ? JSON.parse(first)
    : { action: first, parameters: Object.fromEntries(rest.map((a) => { const i = a.indexOf('='); return [a.slice(0, i), value(a.slice(i + 1))]; })) };
  token = readFileSync(TOKEN_FILE, 'utf8');
} catch (e) {
  console.error(e.code === 'ENOENT' ? 'The relay is not running: start it with "npm run agent"' : e.message);
  process.exit(2);
}
const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
ws.on('open', () => ws.send(JSON.stringify({ role: 'agent', token })));
ws.on('message', (raw) => {
  const msg = JSON.parse(raw);
  if (msg.type === 'authorised') return ws.send(JSON.stringify(command));
  console.log(JSON.stringify(msg, null, 2));
  ws.close();
  process.exitCode = msg.ok ? 0 : 1;
});
ws.on('close', (code) => { if (code === 4001) { console.error('The relay refused the token'); process.exitCode = 1; } });
ws.on('error', (e) => { console.error(e.message || 'Cannot reach the relay'); process.exitCode = 1; });
