// Local relay between the game page and an outside agent. Development use only.
//   npm run agent       starts it, prints the page address to open
//   npm run agent:send  sends a command through it
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

export const PORT = 5192;
export const TOKEN_FILE = fileURLToPath(new URL('../.agent-token', import.meta.url));
const PAGES = ['http://127.0.0.1:5190', 'http://localhost:5190'];

/** Both sides must present the token in their first message. Bound to this computer only. */
export function createRelay({ token, port = PORT }) {
  const server = new WebSocketServer({
    host: '127.0.0.1', port, maxPayload: 64 * 1024,
    // Browsers always send Origin; other web pages must not be able to reach the game
    verifyClient: ({ origin }) => !origin || PAGES.includes(origin),
  });
  const secret = Buffer.from(token);
  const good = (t) => typeof t === 'string' && Buffer.byteLength(t) === secret.length && timingSafeEqual(Buffer.from(t), secret);
  const waiting = new Map(); // ref -> agent socket
  let game = null, next = 1;

  server.on('connection', (ws) => {
    let role = null;
    const timer = setTimeout(() => role || ws.close(4001, 'no token'), 3000);
    const send = (to, data) => to.readyState === 1 && to.send(JSON.stringify(data));
    ws.on('error', () => ws.terminate());
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return ws.close(4002, 'not JSON'); }
      if (!role) {
        if (!good(msg?.token) || !['game', 'agent'].includes(msg.role)) return ws.close(4001, 'refused');
        role = msg.role;
        clearTimeout(timer);
        if (role === 'game') {
          game?.close(4000, 'replaced by a newer page');
          game = ws;
        }
        return send(ws, { type: 'authorised' });
      }
      if (role === 'agent') {
        if (!game) return send(ws, { ok: false, error: 'no game page is connected' });
        const ref = next++;
        waiting.set(ref, ws);
        send(game, { type: 'command', ref, command: msg });
      } else if (msg?.type === 'response' && waiting.has(msg.ref)) {
        send(waiting.get(msg.ref), msg.response);
        waiting.delete(msg.ref);
      }
    });
    ws.on('close', () => {
      clearTimeout(timer);
      for (const [ref, agent] of waiting) if (agent === ws) waiting.delete(ref);
      if (game !== ws) return;
      game = null;
      for (const agent of waiting.values()) send(agent, { ok: false, error: 'the game page disconnected' });
      waiting.clear();
    });
  });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const token = randomBytes(24).toString('hex');
  createRelay({ token }).on('listening', () => {
    writeFileSync(TOKEN_FILE, token, { mode: 0o600 });
    console.log(`Relay on ws://127.0.0.1:${PORT}\nOpen the game with this address (npm run dev must be running):\n\n  http://127.0.0.1:5190/#agent=${token}\n`);
  }).on('error', (e) => { console.error(e.message); process.exit(1); });
  process.on('SIGINT', () => { rmSync(TOKEN_FILE, { force: true }); process.exit(); });
}
