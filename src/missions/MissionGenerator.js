export const MISSION_TYPES = {
  collect: 'Collect energy cores', smash: 'Break sentinel pylons', courier: 'Reach a place in time',
  activate: 'Wake an old relay', survey: 'Fly through sky markers',
};

/** Builds a mission from the current world. Same rng state, same mission. */
export function generateMission(type, env, rng) {
  const count = rng.int(5, 7);
  if (type === 'collect') {
    const spots = env.spots(rng, count);
    return {
      type, title: 'Loose Charge', reward: 300, time: 150,
      text: `Collect ${spots.length} energy cores along the road.`,
      targets: spots.map((p) => ({ kind: 'core', x: p.x, y: p.y + 1.3, z: p.z, radius: 4.5 })),
    };
  }
  if (type === 'smash') {
    const spots = env.spots(rng, 4, true);
    return {
      type, title: 'Dead Sentinels', reward: 400, time: 210,
      text: `Break ${spots.length} sentinel pylons. Robot form: walk up and strike.`,
      targets: spots.map((p) => ({ kind: 'pylon', x: p.x, y: p.y, z: p.z, radius: 0, health: 3 })),
    };
  }
  if (type === 'survey') {
    const spots = env.spots(rng, 5);
    return {
      type, title: 'High Survey', reward: 350, time: 180, ordered: true,
      text: 'Take off and pass through the sky markers in order.',
      targets: spots.map((p, i) => ({ kind: 'ring', x: p.x, y: p.y + 28 + i * 4, z: p.z, radius: 9 })),
    };
  }
  const place = rng.pick(env.landmarks);
  if (type === 'activate') {
    return {
      type, title: 'Cold Relay', reward: 350, time: 200,
      text: `Find ${place.name} and stand by the relay in robot form.`,
      targets: [{ kind: 'relay', x: place.x, y: place.y, z: place.z, radius: 7, mode: 'robot', hold: 2.5 }],
    };
  }
  return {
    type: 'courier', title: 'Hot Delivery', reward: 300, time: 95,
    text: `Get to ${place.name} before the clock runs out.`,
    targets: [{ kind: 'beacon', x: place.x, y: place.y, z: place.z, radius: 10 }],
  };
}
