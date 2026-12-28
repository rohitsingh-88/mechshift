/**
 * Development-only transport. Connects the page to the local relay when the URL
 * carries a token: http://127.0.0.1:5190/#agent=TOKEN
 * main.js imports this file only in development builds, so production has no remote control.
 */
const RELAY = 'ws://127.0.0.1:5192';

export function connectAgentLink(game) {
  const token = new URLSearchParams(location.hash.slice(1)).get('agent');
  if (!token) return;
  history.replaceState(null, '', location.pathname + location.search); // keep the token out of the address bar
  const open = () => {
    const ws = new WebSocket(RELAY);
    ws.onopen = () => ws.send(JSON.stringify({ role: 'game', token }));
    ws.onmessage = async (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'authorised') {
        game.bridge.external = true;
        game.director.note('Outside agent connected');
      } else if (msg.type === 'command') {
        ws.send(JSON.stringify({ type: 'response', ref: msg.ref, response: await game.bridge.execute(msg.command, 'agent') }));
      }
    };
    ws.onclose = (e) => {
      game.bridge.external = false;
      if (e.code !== 4001) setTimeout(open, 3000); // 4001: the relay refused the token
    };
  };
  open();
}
