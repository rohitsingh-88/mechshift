const r2 = (v) => Math.round(v * 100) / 100;
const vec = (v) => ({ x: r2(v.x), y: r2(v.y), z: r2(v.z) });

/** Plain, JSON-safe snapshots of the game for agents and tests. */
export const describeCore = (core) => ({
  character: core.spec.id,
  mode: core.mode,
  transforming: core.transformer.active,
  transformProgress: r2(core.transformer.progress),
  position: vec(core.position),
  heading: r2(core.yaw),
  speed: r2(core.speed),
  speedKmh: Math.round(core.speed * 3.6),
  grounded: core.grounded,
  surface: core.surface,
  health: Math.round(core.health),
  nitro: Math.round(core.nitro),
  drifting: core.mode === 'vehicle' && core.vehicle.drifting,
  road: { distance: r2(core.road.s), offset: r2(core.road.lat), onRoad: Math.abs(core.road.lat) <= core.game.env.track.half },
});

export const describePhysics = (core) => ({
  mode: core.mode, grounded: core.grounded, surface: core.surface, velocity: vec(core.velocity), upright: r2(core.vehicle.upright), airTime: r2(core.vehicle.airTime),
  slipAngle: r2(core.vehicle.slipAngle), drifting: core.vehicle.drifting, bodies: core.game.physics.bodyCount,
  wheels: core.vehicle.wheels.map((w) => ({ front: w.front, contact: w.contact, suspension: r2(w.length), slip: r2(w.slip), surface: w.surface })),
});
/** Things that should never be true: broken numbers, machines off the map, stopped races, slow frames. */
export const findProblems = (game) => {
  const out = [], { env } = game;
  for (const c of game.cores) {
    const p = c.position, name = c.isPlayer ? 'player' : c.spec.id;
    if (![p.x, p.y, p.z, c.speed].every(Number.isFinite)) { out.push(`${name}: position is not a number`); continue; }
    if (p.y < env.groundAt(p.x, p.z) - 1) out.push(`${name}: under the ground`);
    if (p.y > env.groundAt(p.x, p.z) + 400) out.push(`${name}: far above the world`);
    if (c.speed > 160) out.push(`${name}: moving at ${Math.round(c.speed)} m/s`);
    if (c.mode === 'vehicle' && !c.transformer.active && c.vehicle.upright < 0.2 && c.speed < 2) out.push(`${name}: overturned`);
  }
  for (const o of game.opponents) if (o.ai.recoveries > 6) out.push(`${o.core.spec.id}: needed ${o.ai.recoveries} recoveries`);
  const fps = game.performanceStats?.().fps;
  if (fps < 25) out.push(`only ${fps} frames per second`);
  return out;
};

export const describeRace = (race) => {
  if (race.state === 'idle') return { state: 'idle' };
  return {
    state: race.state, type: race.type, difficulty: race.difficulty, time: r2(race.time), laps: race.laps, gatesPerLap: race.perLap,
    racers: race.racers.map((r) => ({
      character: r.core.spec.id, isPlayer: r.core.isPlayer, position: r.position, lap: race.lapOf(r),
      gatesPassed: r.passed, progress: Math.round(r.progress), finished: r.finished, time: r.time && r2(r.time), nextGate: race.nextGate(r)?.mode ?? 'any',
    })),
    results: race.results,
  };
};

export const describeMission = (missions) => {
  const m = missions.current;
  return m && {
    type: m.type, title: m.title, objective: m.text, timeLeft: r2(m.timeLeft),
    targets: m.targets.map((t) => ({ kind: t.kind, done: t.done, ...vec(t) })),
  };
};

export const describeGame = (game) => ({
  phase: game.phase,
  paused: game.paused,
  time: r2(game.time),
  seed: game.seed,
  environment: game.env?.id ?? null,
  difficulty: game.difficulty,
  autopilot: !!game.autopilot,
  player: game.player && describeCore(game.player),
  opponents: game.opponents.length,
  race: describeRace(game.race),
  mission: describeMission(game.missions),
  scenario: game.scenarios.current,
});
