import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { Traffic } from './Traffic.js';

const LOADERS = {
  nexus_city: () => import('./NexusCity.js').then((m) => new m.NexusCity()),
  titan_highway: () => import('./TitanHighway.js').then((m) => new m.TitanHighway()),
  verdant_wild: () => import('./VerdantWild.js').then((m) => new m.VerdantWild()),
  ember_dunes: () => import('./EmberDunes.js').then((m) => new m.EmberDunes()),
  ironworks_nine: () => import('./IronworksNine.js').then((m) => new m.IronworksNine()),
};
export const ENVIRONMENT_NAMES = {
  nexus_city: 'Nexus City', titan_highway: 'Titan Highway', verdant_wild: 'Verdant Wild', ember_dunes: 'Ember Dunes', ironworks_nine: 'Ironworks Nine',
};

/** Keeps exactly one world in memory. */
export class EnvironmentManager {
  constructor(game) {
    this.game = game;
  }
  async load(id) {
    const env = await LOADERS[id]();
    this.unload();
    const { game } = this;
    game.physics = new PhysicsWorld();
    env.buildPhysics(game.physics);
    env.traffic = new Traffic(game.physics, env.track, id === 'nexus_city' ? 8 : 5);
    env.life = env.makeLife?.(game.physics) ?? null;
    game.physics.step(); // registers the static geometry for raycasts
    game.env = env;
    game.events.emit('envLoaded', env);
  }
  unload() {
    if (!this.game.env) return;
    this.game.events.emit('envUnloading', this.game.env);
    this.game.physics.dispose();
    this.game.env = null;
  }
}
