import { validateCommand } from './AgentCommands.js';

/**
 * The only door into the game for anything that is not a player's hands.
 * Commands are looked up in a fixed table and validated; nothing is ever evaluated.
 */
export class AgentBridge {
  constructor(game) {
    this.game = game;
    this.history = [];
    this.external = false; // set only by an authorised session, see AgentLink.js
  }

  /** @param source 'player' for the in-game console, 'agent' for an outside controller */
  async execute(input, source = 'player') {
    const entry = { time: this.game.time, source, action: String(input?.action).slice(0, 40), parameters: input?.parameters ?? {}, status: 'running' };
    this.history.unshift(entry);
    this.history.length = Math.min(this.history.length, 40);
    let response;
    if (source !== 'player' && !this.external) response = { ok: false, error: 'external control is not authorised' };
    else {
      const checked = validateCommand(input);
      if (checked.error) response = { ok: false, error: checked.error };
      else {
        try {
          response = { ok: true, result: (await checked.command.run(this.game, checked.params)) ?? null };
        } catch (e) {
          response = { ok: false, error: e.message };
        }
      }
    }
    entry.status = response.ok ? 'done' : 'rejected';
    entry.error = response.error;
    this.game.events.emit('agentCommand', entry);
    return input?.id === undefined ? response : { id: input.id, ...response };
  }

  /** Plain-language entry point used by the Director console. */
  async say(text) {
    const commands = this.game.director.interpret(text);
    if (!commands.length) return { ok: false, error: 'I could not match that to an action.', commands };
    const results = [];
    for (const c of commands) results.push(await this.execute(c));
    return { ok: results.every((r) => r.ok), error: results.find((r) => !r.ok)?.error, commands, results };
  }
}
